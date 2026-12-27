import { randomId, type Vault } from './crypto.ts'
import { allow } from './access.ts'
import { DAY, type Env } from './env.ts'
import { callReady, emailReady, sendEmail, sendSms, sendWhatsApp, smsReady, startCall, whatsappReady } from './providers.ts'
import { maskEmail, maskPhone, normalEmail, normalPhone } from './privacy.ts'

/*
 * The one gateway. Every message on every channel enters through receive() and leaves through send().
 * A channel with no provider connected uses the simulator. To add a provider, write its call in providers.ts and pick it in adapter().
 */
export const CHANNELS = ['call', 'whatsapp', 'sms', 'email', 'webchat', 'video', 'walkin'] as const
export type Channel = (typeof CHANNELS)[number]
export const isChannel = (x: string): x is Channel => (CHANNELS as readonly string[]).includes(x)

interface Adapter {
  simulated: boolean
  /** `to` is the full contact. It exists only here, on the server, for the moment of sending. */
  deliver(to: string, body: string): Promise<{ status: string; externalId?: string; meta?: Record<string, unknown> }>
}
const simulator = (status: string): Adapter => ({ simulated: true, deliver: async () => ({ status }) })
const real = (deliver: Adapter['deliver']): Adapter => ({ simulated: false, deliver })

export function adapter(env: Env, channel: Channel): Adapter {
  switch (channel) {
    case 'webchat': return real(async () => ({ status: 'delivered' }))
    case 'walkin': return real(async () => ({ status: 'recorded' }))
    case 'video': return real(async () => ({ status: 'live in the browser' })) // see calls.ts
    case 'email': return emailReady(env) ? real((to, body) => sendEmail(env, to, body)) : simulator('sent')
    case 'whatsapp': return whatsappReady(env) ? real((to, body) => sendWhatsApp(env, to, body)) : simulator('delivered')
    case 'sms': return smsReady(env) ? real((to, body) => sendSms(env, to, body)) : simulator('delivered')
    case 'call': return callReady(env) ? real((to) => startCall(env, to)) : simulator('connected') // to a phone number. Browser calls are in calls.ts
  }
}
export const simulatedChannels = (env: Env) => CHANNELS.filter((c) => adapter(env, c).simulated)

export interface NewEvent {
  leadId: string; channel: Channel | 'note' | 'system'; direction: 'in' | 'out' | 'internal'; body: string
  meta?: Record<string, unknown>; externalId?: string; chatId?: string; userId?: string; simulated?: boolean
}
export async function addEvent(env: Env, v: Vault, e: NewEvent) {
  const now = Date.now()
  const r = await env.DB.prepare(
    'INSERT OR IGNORE INTO events (id,lead_id,channel,direction,body_enc,meta,external_id,chat_id,user_id,simulated,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  ).bind(randomId(), e.leadId, e.channel, e.direction, await v.seal(e.body), JSON.stringify(e.meta ?? {}), e.externalId ?? null,
    e.chatId ?? null, e.userId ?? null, e.simulated ? 1 : 0, now).run()
  if (!r.meta.changes) return false // the provider sent the same message twice
  // A walk-in is already face to face, so nobody is waiting for a reply.
  if (e.direction === 'in' && e.channel !== 'walkin') await env.DB.prepare('UPDATE leads SET waiting_since=COALESCE(waiting_since,?) WHERE id=?').bind(now, e.leadId).run()
  if (e.direction === 'out') {
    await env.DB.prepare("UPDATE leads SET waiting_since=NULL, stage=CASE WHEN stage='new' THEN 'contacted' ELSE stage END WHERE id=?").bind(e.leadId).run()
  }
  return true
}

/** Allocation: counsellors who handle the course come first, then whoever has the fewest open students. */
export async function pickOwner(env: Env, course: string) {
  return env.DB.prepare(
    `SELECT u.id, u.name, u.team_id,
       (SELECT COUNT(*) FROM leads l WHERE l.owner_id=u.id AND l.stage NOT IN ('admitted','lost')) load,
       (instr(','||u.courses||',', ','||?||',')>0) fits
     FROM users u WHERE u.role='counsellor' AND u.active=1 ORDER BY fits DESC, load ASC, u.id LIMIT 1`,
  ).bind(course).first<{ id: string; name: string; team_id: string; fits: number }>()
}

export interface Contact { name?: string; phone?: string; email?: string; course?: string; city?: string; consentBy?: string }

/** Finds the student by phone, then email, so every channel lands on one timeline. Creates and allocates a lead if new. */
export async function resolveLead(env: Env, v: Vault, contact: Contact, source: string): Promise<{ id: string; isNew: boolean } | null> {
  const phone = contact.phone ? normalPhone(contact.phone) : null
  const email = contact.email ? normalEmail(contact.email) : null
  if (!phone && !email) return null
  const ph = phone && (await v.lookup(phone))
  const eh = email && (await v.lookup(email))
  const find = async () =>
    (ph && (await env.DB.prepare('SELECT id FROM leads WHERE phone_hash=?').bind(ph).first<{ id: string }>())) ||
    // An email alone only matches when the caller gave no phone, so a typed email cannot merge two students.
    (!ph && eh && (await env.DB.prepare('SELECT id FROM leads WHERE email_hash=? ORDER BY created_at LIMIT 1').bind(eh).first<{ id: string }>())) || null
  const old = await find()
  if (old) return { id: old.id, isNew: false }

  const id = randomId()
  const course = contact.course || 'Not decided'
  const owner = await pickOwner(env, course)
  const now = Date.now()
  const r = await env.DB.prepare(
    `INSERT OR IGNORE INTO leads (id,name,phone_enc,phone_hash,phone_mask,email_enc,email_hash,email_mask,course,city,source,owner_id,team_id,consent_at,consent_by,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(id, contact.name?.trim() || 'New enquiry', phone && (await v.seal(phone)), ph || null, phone && maskPhone(phone),
    email && (await v.seal(email)), eh || null, email && maskEmail(email), course, contact.city?.trim() ?? '', source,
    owner?.id ?? null, owner?.team_id ?? null, contact.consentBy ? now : null, contact.consentBy ?? null, now).run()
  if (!r.meta.changes) {
    const other = await find()
    return other && { id: other.id, isNew: false }
  }
  await addEvent(env, v, {
    leadId: id, channel: 'system', direction: 'internal',
    body: owner ? `Given to ${owner.name}: ${owner.fits ? `handles ${course}` : 'no specialist for this course'}, lightest load.` : 'No counsellor is available yet.',
  })
  return { id, isNew: true }
}

export async function receive(env: Env, v: Vault, m: { channel: Channel; contact: Contact; body: string; externalId?: string; simulated?: boolean; meta?: Record<string, unknown> }) {
  const lead = await resolveLead(env, v, m.contact, m.channel)
  if (!lead) return null
  const fresh = await addEvent(env, v, { ...m, leadId: lead.id, direction: 'in' })
  return { leadId: lead.id, isNew: lead.isNew, duplicate: !fresh }
}

/** Real SMS spends a real SIM's money, and reviewers share this demo, so it never texts a stranger. */
async function smsBlocked(env: Env, leadId: string, to: string, body: string) {
  if (body.length > 450) return 'Keep an SMS under 450 characters.'
  const listed = (env.SMS_NUMBERS ?? '').split(',').some((n) => normalPhone(n) === to)
  const wrote = listed || (await env.DB.prepare("SELECT 1 FROM events WHERE lead_id=? AND channel='sms' AND direction='in' AND simulated=0 LIMIT 1").bind(leadId).first())
  if (!wrote) return 'In this demo, real SMS goes only to students who texted us first.'
  return (await allow(env, 'sms', 50, DAY)) ? null : 'The demo has sent its 50 SMS for today.'
}

/** A trial phone account may ring only numbers proven to be ours. A call to anyone else is simulated, and labelled so. */
export async function canRing(env: Env, v: Vault, phoneHash: string | null) {
  if (!callReady(env) || !phoneHash) return false
  for (const n of (env.SMS_NUMBERS ?? '').split(',')) {
    const p = normalPhone(n)
    if (p && (await v.lookup(p)) === phoneHash) return true
  }
  return false
}

/** Saves a provider's delivery report on the message it is about, and tells open screens. */
export async function report(env: Env, r: { externalId: string; status: string; step: number; code: number | null; reason?: string; minutes?: number }) {
  const row = await env.DB.prepare(
    "UPDATE events SET meta=json_set(meta,'$.status',?,'$.step',?,'$.code',?,'$.reason',?,'$.minutes',?) WHERE external_id=? AND COALESCE(json_extract(meta,'$.step'),0)<? RETURNING lead_id",
  ).bind(r.status, r.step, r.code, r.reason ?? null, r.minutes ?? null, r.externalId, r.step).first<{ lead_id: string }>()
  // A reply that never arrived is no reply, so the student goes back to waiting.
  if (row) await env.DB.prepare('UPDATE leads SET v=v+1, waiting_since=CASE WHEN ? THEN COALESCE(waiting_since,?) ELSE waiting_since END WHERE id=?').bind(r.status === 'failed' ? 1 : 0, Date.now(), row.lead_id).run()
}

export async function send(env: Env, v: Vault, m: { leadId: string; channel: Channel; body: string; userId: string; meta?: Record<string, unknown> }) {
  const lead = await env.DB.prepare('SELECT phone_enc,phone_hash,email_enc,synthetic FROM leads WHERE id=?').bind(m.leadId).first<{ phone_enc: string | null; phone_hash: string | null; email_enc: string | null; synthetic: number }>()
  if (!lead) return { error: 'Student not found' }
  let to = ''
  let chatId: string | undefined
  if (m.channel === 'webchat') {
    const chat = await env.DB.prepare('SELECT id FROM chats WHERE lead_id=? ORDER BY created_at DESC LIMIT 1').bind(m.leadId).first<{ id: string }>()
    if (!chat) return { error: 'This student has not opened web chat yet' }
    chatId = chat.id
  } else {
    const sealed = m.channel === 'email' ? lead.email_enc : lead.phone_enc
    if (!sealed) return { error: m.channel === 'email' ? 'No email saved for this student' : 'No phone number saved for this student' }
    to = await v.open(sealed)
  }
  // An invented student's number could belong to a real person, so nothing real is ever sent to one.
  const pretend = (lead.synthetic && m.channel !== 'webchat') || (m.channel === 'call' && !(await canRing(env, v, lead.phone_hash)))
  const a = pretend ? simulator(m.channel === 'call' ? 'connected' : 'delivered') : adapter(env, m.channel)
  if (m.channel === 'call' && !a.simulated && !(await allow(env, 'call', 20, DAY))) return { error: 'The demo has made its 20 phone calls for today.' }
  if (m.channel === 'sms' && !a.simulated) {
    const no = await smsBlocked(env, m.leadId, to, m.body)
    if (no) return { error: no }
  }
  let res
  try {
    res = await a.deliver(to, m.body)
  } catch (e) {
    console.error(m.channel, (e as Error).message)
    return { error: m.channel === 'call' ? 'The call could not start. Please try again.' : m.channel === 'whatsapp' ? 'WhatsApp did not accept this message. The student may need to write to us first.' : 'This message was not sent. Please try again.', failed: true }
  }
  await addEvent(env, v, { ...m, direction: 'out', chatId, externalId: res.externalId, simulated: a.simulated, meta: { ...m.meta, ...res.meta, status: res.status } })
  return { status: res.status, simulated: a.simulated }
}
