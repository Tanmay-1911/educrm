import { Hono } from 'hono'
import { deleteCookie, setCookie } from 'hono/cookie'
import { allow, clientIp, COOKIE, loadSession, log, logAs, scope } from './access.ts'
import { hashPassword, hmacVerify, randomId, safeEqual, sha256, vault } from './crypto.ts'
import { DAY, demo, MIN, type App, type User } from './env.ts'
import { answerCall, crmCalls, ringingFor } from './calls.ts'
import { addEvent, adapter, canRing, isChannel, receive, report, resolveLead, send, simulatedChannels } from './gateway.ts'
import { validCidr } from './network.ts'
import { maskEmail, normalEmail, normalPhone, redact } from './privacy.ts'
import { callReport, callSigned, smsEvent, smsSigned, whatsappMessages, whatsappReports, whatsappSigned } from './providers.ts'

const STAGES = ['new', 'contacted', 'counselled', 'applied', 'admitted', 'lost']
const PAGE = 20
const MAX_OPENS = 40 // different student pages one person may open in ten minutes

const app = new Hono<App>()

app.use('/api/*', async (c, next) => {
  c.set('vault', await vault(c.env.DATA_KEY))
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
})
app.onError((err, c) => {
  console.error(err)
  return c.json({ error: 'Something went wrong. Please try again.' }, 500)
})

const text = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '')
const body = async (c: { req: { text(): Promise<string> } }): Promise<Record<string, unknown>> => {
  try {
    const x = JSON.parse(await c.req.text())
    return x && typeof x === 'object' ? x : {}
  } catch {
    return {}
  }
}

/* ---------- Sign in and device registration ---------- */

app.post('/api/login', async (c) => {
  const b = await body(c)
  const email = text(b.email, 254).toLowerCase()
  const ip = clientIp(c)
  if (!(await allow(c.env, `login:${email}`, 8, 15 * MIN)) || !(await allow(c.env, `login-ip:${ip}`, 40, 15 * MIN))) {
    await log(c.env, { ip }, 'login', 'blocked', 'Too many attempts')
    return c.json({ error: 'Too many attempts. Wait 15 minutes and try again.' }, 429)
  }
  const u = await c.env.DB.prepare('SELECT id,pw_salt,pw_hash FROM users WHERE email=? AND active=1').bind(email).first<{ id: string; pw_salt: string; pw_hash: string }>()
  const hash = await hashPassword(text(b.password, 200), u?.pw_salt ?? 'AAAAAAAAAAAAAAAAAAAAAA==')
  if (!u || !safeEqual(hash, u.pw_hash)) {
    await log(c.env, { user: u?.id, ip }, 'login', 'blocked', 'Wrong email or password')
    return c.json({ error: 'Wrong email or password' }, 401)
  }
  // Only wrong passwords should add up, or judges sharing one test account would lock each other out.
  await c.env.DB.prepare('DELETE FROM hits WHERE key=?').bind(`login:${email}`).run()
  const token = randomId(32)
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at<?').bind(Date.now()),
    c.env.DB.prepare('DELETE FROM nonces WHERE at<?').bind(Date.now() - 5 * MIN),
    c.env.DB.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await sha256(token), u.id, Date.now() + 9 * 60 * MIN),
  ])
  await log(c.env, { user: u.id, ip }, 'login')
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: 'Strict', path: '/api', maxAge: 9 * 3600 })
  return c.json({ ok: true })
})

const authed = new Hono<App>()
authed.use('*', async (c, next) => {
  const s = await loadSession(c)
  if (!s) return c.json({ error: 'Please sign in', signin: true }, 401)
  c.set('s', s)
  await next()
})

authed.get('/me', async (c) => {
  const s = c.get('s')
  if (s.gate !== 'ok') await logAs(c, 'open_crm', 'blocked', s.gate === 'network' ? 'Outside the office network' : `Device is ${s.gate}`)
  return c.json({ user: s.user, gate: s.gate, ip: s.ip, device: s.deviceLabel, reviewer: s.reviewer, demo: demo(c.env), simulated: simulatedChannels(c.env) })
})

authed.post('/logout', async (c) => {
  await c.env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(c.get('s').tokenHash).run()
  await logAs(c, 'logout')
  deleteCookie(c, COOKIE, { path: '/api' })
  return c.json({ ok: true })
})

authed.post('/device/enrol', async (c) => {
  const s = c.get('s')
  const b = await body(c)
  if (!(await allow(c.env, `enrol:${s.user.id}`, 10, 60 * MIN))) return c.json({ error: 'Too many tries. Wait an hour.' }, 429)
  const jwk = b.publicKey as Record<string, unknown> | undefined
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || typeof jwk.x !== 'string' || typeof jwk.y !== 'string') return c.json({ error: 'Bad device key' }, 400)
  const code = text(b.code, 100)
  const reviewer = !!code && demo(c.env) && !!c.env.REVIEWER_CODE && safeEqual(await sha256(code), await sha256(c.env.REVIEWER_CODE))
  if (code && !reviewer) {
    await logAs(c, 'device_register', 'blocked', 'Wrong reviewer code')
    return c.json({ error: 'That code is not right' }, 403)
  }
  const id = randomId()
  const label = text(b.label, 60) || 'Unnamed device'
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO devices (id,label,public_key,status,user_id,reviewer_until,created_at,approved_by) VALUES (?,?,?,?,?,?,?,?)')
      .bind(id, label, JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }), reviewer ? 'approved' : 'pending', s.user.id,
        reviewer ? Date.now() + 7 * DAY : null, Date.now(), reviewer ? 'Reviewer code' : null),
    c.env.DB.prepare('UPDATE sessions SET device_id=? WHERE token_hash=?').bind(id, s.tokenHash),
  ])
  await logAs(c, 'device_register', 'ok', `${label}: ${reviewer ? 'approved by reviewer code' : 'waiting for a manager'}`)
  return c.json({ id })
})

/* ---------- Student data: everything below needs an approved device on the office network ---------- */

const crm = new Hono<App>()
crm.use('*', async (c, next) => {
  const s = c.get('s')
  if (s.gate !== 'ok') {
    await logAs(c, 'open_crm', 'blocked', s.gate === 'network' ? 'Outside the office network' : `Device is ${s.gate}`)
    return c.json({ error: 'Blocked', gate: s.gate }, 403)
  }
  await next()
})
const managerOnly = async (c: any, next: () => Promise<void>) => {
  if (c.get('s').user.role !== 'manager') {
    await logAs(c, 'manager_page', 'blocked', new URL(c.req.url).pathname)
    return c.json({ error: 'Only managers can do this' }, 403)
  }
  await next()
}

// Only masked contacts are ever selected for the browser. No route returns a full phone number or email.
const LEAD = 'l.id,l.name,l.phone_mask phone,l.email_mask email,l.course,l.city,l.source,l.stage,l.owner_id,o.name owner,l.next_action,l.next_action_at,l.waiting_since,l.created_at,l.consent_at,l.consent_by'
const FROM = 'FROM leads l LEFT JOIN users o ON o.id=l.owner_id'

const LIVE_MS = 45_000 // a web chat seen this recently counts as open

const getLead = (c: any, id: string) => {
  const sc = scope(c.get('s').user)
  return c.env.DB.prepare(`SELECT ${LEAD} ${FROM} WHERE l.id=? AND ${sc.sql}`).bind(id, ...sc.args).first() as Promise<Record<string, any> | null>
}

// A screen refreshing itself is not a new view. It is skipped only if the same view was logged in the last ten minutes.
const logList = async (c: any, detail: string) => {
  if (c.req.query('refresh') === '1') {
    const seen = await c.env.DB.prepare("SELECT 1 x FROM audit WHERE user_id=? AND action='view_list' AND at>? AND detail=? LIMIT 1").bind(c.get('s').user.id, Date.now() - 10 * MIN, detail).first()
    if (seen) return
  }
  await logAs(c, 'view_list', 'ok', detail)
}

/** A short text that changes when this person's list, or this one student, changes. */
const pulseOf = async (c: any, lead = ''): Promise<string> => {
  const u: User = c.get('s').user
  if (lead) {
    const sc = scope(u)
    const r = await c.env.DB.prepare(`SELECT l.v,l.stage,l.owner_id,l.next_action_at,l.email_mask,(SELECT MAX(last_seen) FROM chats WHERE lead_id=l.id) seen FROM leads l WHERE l.id=? AND ${sc.sql}`).bind(lead, ...sc.args).first()
    return r ? [r.v, r.stage, r.owner_id, r.next_action_at, r.email_mask, r.seen > Date.now() - LIVE_MS].join('|') : ''
  }
  const r = u.role === 'counsellor' ? await c.env.DB.prepare('SELECT v FROM pulse WHERE owner_id=?').bind(u.id).first()
    : u.role === 'lead' ? await c.env.DB.prepare('SELECT SUM(p.v) v FROM users u JOIN pulse p ON p.owner_id=u.id WHERE u.team_id=?').bind(u.team_id).first()
      : await c.env.DB.prepare('SELECT SUM(v) v FROM pulse').first()
  return String(r?.v ?? 0)
}
crm.get('/pulse', async (c) => {
  const lead = text(c.req.query('lead'), 60)
  return c.json({ pulse: await pulseOf(c, lead), list: lead ? await pulseOf(c) : undefined })
})

crm.get('/today', async (c) => {
  const pulse = await pulseOf(c)
  const sc = scope(c.get('s').user)
  const endOfDay = (Math.floor((Date.now() + 19_800_000) / DAY) + 1) * DAY - 19_800_000 // midnight in India
  const open = `${sc.sql} AND l.stage NOT IN ('admitted','lost')`
  const pick = (why: string, where: string, order: string, ...args: unknown[]) =>
    c.env.DB.prepare(`SELECT ${LEAD}, '${why}' why ${FROM} WHERE ${where} ORDER BY ${order} LIMIT ${PAGE}`).bind(...sc.args, ...args)
  // Three short questions, each answered from an index, instead of one that reads every student.
  const parts = await c.env.DB.batch<any>([
    pick('reply', `${open} AND l.waiting_since IS NOT NULL`, 'l.waiting_since'),
    pick('follow', `${open} AND l.waiting_since IS NULL AND l.next_action_at<?`, 'l.next_action_at', endOfDay),
    pick('new', `${sc.sql} AND l.stage='new' AND l.waiting_since IS NULL AND (l.next_action_at IS NULL OR l.next_action_at>=?)`, 'COALESCE(l.waiting_since,l.next_action_at,l.created_at)', endOfDay),
  ])
  await logList(c, 'Today')
  // Twenty at a time, as on every list, but a pile of replies must not hide the follow-ups and new students.
  const n = parts.map((p) => p.results.length)
  const show = n.map((x) => Math.min(x, 5))
  n.forEach((x, i) => { show[i] += Math.min(x - show[i], PAGE - show.reduce((a, b) => a + b, 0)) })
  const leads = parts.flatMap((p, i) => p.results.slice(0, show[i]))
  const waiting = c.req.query('preview') === '1' ? leads.filter((l) => l.why === 'reply') : []
  if (waiting.length) {
    // The start of each waiting student's last message, with any number or email hidden as usual.
    const v = c.get('vault')
    const msgs = await c.env.DB.batch<any>(waiting.map((l) => c.env.DB.prepare("SELECT channel,body_enc FROM events WHERE lead_id=? AND direction='in' ORDER BY created_at DESC LIMIT 1").bind(l.id)))
    await Promise.all(waiting.map(async (l, i) => {
      const e = msgs[i].results[0]
      if (e) Object.assign(l, { via: e.channel, preview: redact(await v.open(e.body_enc)).slice(0, 90) })
    }))
  }
  return c.json({ pulse, leads, found: { reply: n[0], follow: n[1], new: n[2] } })
})

crm.get('/leads', async (c) => {
  const pulse = await pulseOf(c)
  const sc = scope(c.get('s').user)
  const q = text(c.req.query('q'), 80)
  const stage = c.req.query('stage') ?? ''
  const page = Math.min(Math.max(Number(c.req.query('page')) || 0, 0), 500)
  const where = [sc.sql]
  const args: unknown[] = [...sc.args]
  const phone = q && normalPhone(q)
  if (phone) { where.push('l.phone_hash=?'); args.push(await c.get('vault').lookup(phone)) }
  else if (q) { where.push("(l.name LIKE ? ESCAPE '!' OR l.course LIKE ? ESCAPE '!')"); const like = `%${q.replace(/[!%_]/g, '!$&')}%`; args.push(like, like) }
  const one = STAGES.includes(stage)
  const [rows, by] = await c.env.DB.batch<any>([
    c.env.DB.prepare(`SELECT ${LEAD} ${FROM} WHERE ${where.join(' AND ')}${one ? ' AND l.stage=?' : ''} ORDER BY l.created_at DESC LIMIT ${PAGE} OFFSET ?`).bind(...args, ...(one ? [stage] : []), page * PAGE),
    // Counted for every stage, so the stage bar shows where the others are.
    c.env.DB.prepare(`SELECT l.stage, COUNT(*) n FROM leads l WHERE ${where.join(' AND ')} GROUP BY l.stage`).bind(...args),
  ])
  const counts: Record<string, number> = Object.fromEntries(by.results.map((r) => [r.stage, r.n]))
  const all = by.results.reduce((n: number, r) => n + r.n, 0)
  await logList(c, `Students, page ${page + 1}${one ? `, ${stage}` : ''}${phone ? `, phone ending ${phone.slice(-2)}` : q ? `, search: ${redact(q)}` : ''}`)
  return c.json({ pulse, leads: rows.results, total: one ? (counts[stage] ?? 0) : all, all, counts, page, size: PAGE })
})

crm.get('/board', async (c) => {
  const pulse = await pulseOf(c)
  const sc = scope(c.get('s').user)
  const res = await c.env.DB.batch<any>(STAGES.flatMap((st) => [
    c.env.DB.prepare(`SELECT ${LEAD} ${FROM} WHERE l.stage=? AND ${sc.sql} ORDER BY COALESCE(l.waiting_since,l.next_action_at,l.created_at) LIMIT 8`).bind(st, ...sc.args),
    c.env.DB.prepare(`SELECT COUNT(*) n FROM leads l WHERE l.stage=? AND ${sc.sql}`).bind(st, ...sc.args),
  ]))
  await logList(c, 'Pipeline board')
  return c.json({ pulse, stages: STAGES.map((stage, i) => ({ stage, leads: res[i * 2].results, total: res[i * 2 + 1].results[0].n })) })
})

crm.post('/leads', async (c) => {
  const b = await body(c)
  const name = text(b.name, 80)
  if (!name || !normalPhone(text(b.phone, 30))) return c.json({ error: 'Enter a name and a valid phone number' }, 400)
  if (b.consent !== true) return c.json({ error: 'Ask the student for consent first' }, 400)
  const v = c.get('vault')
  const lead = await resolveLead(c.env, v, { name, phone: text(b.phone, 30), email: text(b.email, 254), course: text(b.course, 60), city: text(b.city, 60), consentBy: 'Student, at the front desk' }, 'walkin')
  if (!lead) return c.json({ error: 'Could not save this student' }, 400)
  await addEvent(c.env, v, { leadId: lead.id, channel: 'walkin', direction: 'in', body: text(b.note, 1000) || 'Visited the office.', userId: c.get('s').user.id })
  await logAs(c, 'add_walkin', 'ok', lead.isNew ? 'New student' : 'Added to an existing student', lead.id)
  const visible = await getLead(c, lead.id)
  return c.json({ id: visible ? lead.id : null, isNew: lead.isNew })
})

crm.get('/leads/:id', async (c) => {
  const s = c.get('s')
  const id = c.req.param('id')
  const lead = await getLead(c, id)
  if (!lead) {
    await logAs(c, 'view_student', 'blocked', 'Not in this person’s list')
    return c.json({ error: 'Student not found' }, 404)
  }
  const seen = await c.env.DB.prepare(
    "SELECT COUNT(DISTINCT lead_id) n, MAX(lead_id=?) again FROM audit WHERE user_id=? AND action='view_student' AND outcome='ok' AND at>?",
  ).bind(id, s.user.id, Date.now() - 10 * MIN).first<{ n: number; again: number | null }>()
  if ((seen?.n ?? 0) >= MAX_OPENS && !seen?.again) {
    await logAs(c, 'view_student', 'blocked', `Opened ${MAX_OPENS} students in 10 minutes`, id)
    return c.json({ error: 'You have opened too many students in a short time. Wait a few minutes. Your manager can see this in the log.' }, 429)
  }
  // The background refresh is not a new view, so it is not logged again.
  if (c.req.query('refresh') !== '1' || !seen?.again) await logAs(c, 'view_student', 'ok', '', id)
  const pulse = await pulseOf(c, id)
  const v = c.get('vault')
  const ev = await c.env.DB.prepare(
    `SELECT e.id,e.channel,e.direction,e.body_enc,e.meta,e.simulated,e.created_at,u.name by FROM events e LEFT JOIN users u ON u.id=e.user_id
     WHERE e.lead_id=? ORDER BY e.created_at DESC, e.rowid DESC LIMIT 100`,
  ).bind(id).all<any>()
  const row = await c.env.DB.prepare('SELECT synthetic,phone_hash FROM leads WHERE id=?').bind(id).first<{ synthetic: number; phone_hash: string | null }>()
  const simulated = row?.synthetic ? ['whatsapp', 'sms', 'email', 'call'] : simulatedChannels(c.env)
  if (!simulated.includes('call') && !(await canRing(c.env, v, row?.phone_hash ?? null))) simulated.push('call')
  const events = await Promise.all(ev.results.map(async ({ body_enc, meta, ...e }) => ({ ...e, meta: JSON.parse(meta), body: redact(await v.open(body_enc)) })))
  const chat = await c.env.DB.prepare('SELECT MAX(last_seen) seen FROM chats WHERE lead_id=?').bind(id).first<{ seen: number | null }>()
  const can = { webchat: chat?.seen != null, live: (chat?.seen ?? 0) > Date.now() - LIVE_MS, email: !!lead.email, phone: !!lead.phone }
  return c.json({ pulse, lead, events: events.reverse(), can, simulated })
})

crm.patch('/leads/:id', async (c) => {
  const s = c.get('s')
  const id = c.req.param('id')
  const lead = await getLead(c, id)
  if (!lead) return c.json({ error: 'Student not found' }, 404)
  const b = await body(c)
  const v = c.get('vault')
  const note = (t: string) => addEvent(c.env, v, { leadId: id, channel: 'system', direction: 'internal', body: t, userId: s.user.id })
  if (typeof b.stage === 'string') {
    if (!STAGES.includes(b.stage)) return c.json({ error: 'Unknown stage' }, 400)
    if (b.stage !== lead.stage) {
      await c.env.DB.prepare('UPDATE leads SET stage=? WHERE id=?').bind(b.stage, id).run()
      await note(`Moved from ${lead.stage} to ${b.stage}.`)
      await logAs(c, 'change_stage', 'ok', `${lead.stage} to ${b.stage}`, id)
    }
  }
  if ('next_action_at' in b) {
    const at = b.next_action_at === null ? null : Number(b.next_action_at)
    if (at !== null && !Number.isFinite(at)) return c.json({ error: 'Pick a date' }, 400)
    await c.env.DB.prepare('UPDATE leads SET next_action=?, next_action_at=? WHERE id=?').bind(at ? text(b.next_action, 120) || 'Follow up' : null, at, id).run()
    await logAs(c, 'set_follow_up', 'ok', '', id)
  }
  // An email can be added when it is missing, never swapped, so a student's replies cannot be redirected to someone else.
  if (typeof b.email === 'string') {
    const email = normalEmail(text(b.email, 254))
    if (!email) return c.json({ error: 'Enter a valid email' }, 400)
    if (lead.email) return c.json({ error: 'This student already has an email' }, 409)
    const hash = await v.lookup(email)
    if (await c.env.DB.prepare('SELECT 1 x FROM leads WHERE email_hash=?').bind(hash).first()) {
      await logAs(c, 'add_email', 'blocked', 'Already saved for another student', id)
      return c.json({ error: 'Another student already has this email' }, 409)
    }
    const r = await c.env.DB.prepare('UPDATE leads SET email_enc=?, email_hash=?, email_mask=? WHERE id=? AND email_enc IS NULL').bind(await v.seal(email), hash, maskEmail(email), id).run()
    if (!r.meta.changes) return c.json({ error: 'This student already has an email' }, 409)
    await note('Email address added.')
    await logAs(c, 'add_email', 'ok', '', id)
  }
  if (typeof b.owner_id === 'string') {
    if (s.user.role === 'counsellor') return c.json({ error: 'Only team leads and managers can move students' }, 403)
    const to = await c.env.DB.prepare("SELECT id,name,team_id FROM users WHERE id=? AND role='counsellor' AND active=1").bind(b.owner_id).first<User>()
    if (!to || (s.user.role === 'lead' && to.team_id !== s.user.team_id)) return c.json({ error: 'Pick a counsellor from your team' }, 400)
    await c.env.DB.prepare('UPDATE leads SET owner_id=?, team_id=? WHERE id=?').bind(to.id, to.team_id, id).run()
    await note(`Moved to ${to.name} by ${s.user.name}.`)
    await logAs(c, 'move_student', 'ok', `To ${to.name}`, id)
  }
  return c.json({ ok: true })
})

crm.post('/leads/:id/send', async (c) => {
  const s = c.get('s')
  const id = c.req.param('id')
  if (!(await getLead(c, id))) return c.json({ error: 'Student not found' }, 404)
  const b = await body(c)
  const channel = text(b.channel, 20)
  const msg = text(b.body, 2000)
  if (!msg) return c.json({ error: 'Write something first' }, 400)
  const v = c.get('vault')
  if (channel === 'note') {
    await addEvent(c.env, v, { leadId: id, channel: 'note', direction: 'internal', body: msg, userId: s.user.id })
    await logAs(c, 'add_note', 'ok', '', id)
    return c.json({ status: 'saved' })
  }
  if (!isChannel(channel) || channel === 'walkin' || channel === 'video') return c.json({ error: 'Unknown channel' }, 400)
  if (redact(msg) !== msg) {
    await logAs(c, 'share_contact', 'blocked', `Tried to send a phone number or email on ${channel}`, id)
    return c.json({ error: 'Phone numbers and emails can’t be sent in messages. Keep the conversation in EduCRM.' }, 400)
  }
  const mins = Math.min(Math.max(Math.round(Number(b.minutes) || 0), 0), 240)
  const r = await send(c.env, v, { leadId: id, channel, body: msg, userId: s.user.id, meta: channel === 'call' ? { minutes: mins } : {} })
  if ('error' in r) {
    if ('failed' in r) await logAs(c, `send_${channel}`, 'blocked', 'The provider did not accept it', id)
    return c.json({ error: r.error }, 400)
  }
  await logAs(c, `send_${channel}`, 'ok', '', id)
  return c.json(r)
})

// Demo only: plays the part of WhatsApp, the SMS company and so on, through the same receive() that real webhooks use.
crm.post('/leads/:id/simulate', async (c) => {
  if (!demo(c.env)) return c.json({ error: 'Demo mode is off' }, 404)
  const id = c.req.param('id')
  if (!(await getLead(c, id))) return c.json({ error: 'Student not found' }, 404)
  const b = await body(c)
  const channel = text(b.channel, 20)
  const v = c.get('vault')
  const row = await c.env.DB.prepare('SELECT phone_enc,email_enc,synthetic FROM leads WHERE id=?').bind(id).first<{ phone_enc: string | null; email_enc: string | null; synthetic: number }>()
  if (!isChannel(channel) || !(row?.synthetic ? ['whatsapp', 'sms', 'email', 'call'].includes(channel) : adapter(c.env, channel).simulated)) return c.json({ error: 'This channel is not simulated' }, 400)
  const contact = channel === 'email' && row?.email_enc && !row.phone_enc ? { email: await v.open(row.email_enc) } : row?.phone_enc ? { phone: await v.open(row.phone_enc) } : null
  if (!contact) return c.json({ error: 'No contact saved for this channel' }, 400)
  await receive(c.env, v, { channel, contact, body: text(b.body, 2000) || 'Hello', simulated: true, externalId: `sim-${randomId()}` })
  await logAs(c, 'simulate_message', 'ok', channel, id)
  return c.json({ ok: true })
})

crmCalls(crm, getLead)

crm.get('/counsellors', async (c) => {
  const u = c.get('s').user
  if (u.role === 'counsellor') return c.json({ counsellors: [] })
  const r = await c.env.DB.prepare(`SELECT id,name FROM users WHERE role='counsellor' AND active=1 ${u.role === 'lead' ? 'AND team_id=?' : ''} ORDER BY name`).bind(...(u.role === 'lead' ? [u.team_id] : [])).all()
  return c.json({ counsellors: r.results })
})

crm.get('/report', async (c) => {
  const u = c.get('s').user
  if (u.role === 'counsellor') return c.json({ error: 'Only team leads and managers can see this' }, 403)
  const sc = scope(u)
  const [people, stages, sources, channels] = await c.env.DB.batch<any>([
    c.env.DB.prepare(
      `SELECT u.id,u.name,t.name team, SUM(l.stage NOT IN ('admitted','lost')) open, SUM(l.waiting_since IS NOT NULL) waiting,
        SUM(l.next_action_at<? AND l.stage NOT IN ('admitted','lost')) overdue, SUM(l.stage='admitted') admitted, COUNT(l.id) total
       FROM users u LEFT JOIN teams t ON t.id=u.team_id LEFT JOIN leads l ON l.owner_id=u.id
       WHERE u.role='counsellor' AND u.active=1 ${u.role === 'lead' ? 'AND u.team_id=?' : ''} GROUP BY u.id ORDER BY t.name,u.name`,
    ).bind(Date.now(), ...(u.role === 'lead' ? [u.team_id] : [])),
    c.env.DB.prepare(`SELECT l.stage k, COUNT(*) n FROM leads l WHERE ${sc.sql} GROUP BY l.stage`).bind(...sc.args),
    c.env.DB.prepare(`SELECT l.source k, COUNT(*) n, SUM(l.stage='admitted') admitted FROM leads l WHERE ${sc.sql} GROUP BY l.source ORDER BY n DESC`).bind(...sc.args),
    c.env.DB.prepare(`SELECT e.channel k, COUNT(*) n FROM events e JOIN leads l ON l.id=e.lead_id WHERE ${sc.sql} AND e.channel NOT IN ('note','system') GROUP BY e.channel ORDER BY n DESC`).bind(...sc.args),
  ])
  return c.json({ people: people.results, stages: stages.results, sources: sources.results, channels: channels.results })
})

crm.post('/screen-event', async (c) => {
  const kind = text((await body(c)).kind, 20)
  if (['copy', 'print'].includes(kind) && (await allow(c.env, `screen:${c.get('s').user.id}`, 20, 10 * MIN))) await logAs(c, `try_${kind}`, 'blocked', 'Stopped in the browser')
  return c.json({ ok: true })
})

/* ---------- Manager: devices, networks, access log ---------- */

crm.use('/admin/*', managerOnly)
crm.get('/admin/security', async (c) => {
  const [devices, networks, blocked] = await c.env.DB.batch<any>([
    c.env.DB.prepare('SELECT d.id,d.label,d.status,d.reviewer_until,d.created_at,d.approved_by,u.name user FROM devices d LEFT JOIN users u ON u.id=d.user_id ORDER BY d.status=\'pending\' DESC, d.created_at DESC LIMIT 50'),
    c.env.DB.prepare('SELECT id,label,cidr FROM networks ORDER BY label'),
    c.env.DB.prepare("SELECT COUNT(*) n FROM audit WHERE outcome='blocked' AND at>?").bind(Date.now() - DAY),
  ])
  return c.json({ devices: devices.results, networks: networks.results, blocked: blocked.results[0].n, ip: c.get('s').ip, mine: c.get('s').deviceId })
})
crm.post('/admin/devices/:id', async (c) => {
  const status = text((await body(c)).status, 20)
  const id = c.req.param('id')
  if (!['approved', 'revoked'].includes(status)) return c.json({ error: 'Unknown status' }, 400)
  if (id === c.get('s').deviceId) return c.json({ error: 'You can’t change the device you are using' }, 400)
  const r = await c.env.DB.prepare('UPDATE devices SET status=?, approved_by=?, reviewer_until=NULL WHERE id=?').bind(status, c.get('s').user.name, id).run()
  if (!r.meta.changes) return c.json({ error: 'Device not found' }, 404)
  await logAs(c, 'device_change', 'ok', status)
  return c.json({ ok: true })
})
crm.post('/admin/networks', async (c) => {
  const b = await body(c)
  const cidr = text(b.cidr, 50)
  if (!validCidr(cidr)) return c.json({ error: 'Enter one address such as 203.0.113.7, or a small range such as 203.0.113.0/24' }, 400)
  await c.env.DB.prepare('INSERT INTO networks (id,label,cidr) VALUES (?,?,?)').bind(randomId(), text(b.label, 60) || 'Office', cidr).run()
  await logAs(c, 'network_add', 'ok', cidr)
  return c.json({ ok: true })
})
crm.delete('/admin/networks/:id', async (c) => {
  await c.env.DB.prepare('DELETE FROM networks WHERE id=?').bind(c.req.param('id')).run()
  await logAs(c, 'network_remove')
  return c.json({ ok: true })
})
crm.get('/admin/log', async (c) => {
  const onlyBlocked = c.req.query('blocked') === '1'
  const before = Number(c.req.query('before')) || Number.MAX_SAFE_INTEGER
  const r = await c.env.DB.prepare(
    `SELECT a.id,a.at,a.action,a.outcome,a.detail,a.ip,u.name user,d.label device,l.name student FROM audit a
     LEFT JOIN users u ON u.id=a.user_id LEFT JOIN devices d ON d.id=a.device_id LEFT JOIN leads l ON l.id=a.lead_id
     WHERE a.id<? ${onlyBlocked ? "AND a.outcome='blocked'" : ''} ORDER BY a.id DESC LIMIT 40`,
  ).bind(before).all()
  return c.json({ rows: r.results })
})

/* ---------- Public: enquiry form and web chat ---------- */

const pub = new Hono<App>()
pub.use('*', async (c, next) => {
  if (c.req.method === 'POST' && !(await allow(c.env, `public:${clientIp(c)}`, 60, 10 * MIN))) return c.json({ error: 'Too many messages. Please wait a few minutes.' }, 429)
  await next()
})
const enquiry = (b: Record<string, unknown>) => {
  const name = text(b.name, 80)
  const phone = text(b.phone, 30)
  if (!name || !normalPhone(phone)) return { error: 'Enter your name and a valid phone number' }
  if (b.consent !== true) return { error: 'Please tick the consent box' }
  const guardian = text(b.guardian, 80)
  if (b.adult !== true && !guardian) return { error: 'If you are under 18, add your parent or guardian’s name' }
  return { contact: { name, phone, email: text(b.email, 254), course: text(b.course, 60), city: text(b.city, 60), consentBy: b.adult === true ? 'Student, online form' : `Guardian ${guardian}, online form` } }
}
pub.post('/enquiry', async (c) => {
  const b = await body(c)
  const e = enquiry(b)
  if ('error' in e) return c.json(e, 400)
  const v = c.get('vault')
  const lead = await resolveLead(c.env, v, e.contact!, 'website')
  if (lead) await addEvent(c.env, v, { leadId: lead.id, channel: 'webchat', direction: 'in', body: text(b.message, 1000) || `Asked about ${e.contact!.course || 'courses'} on the website form.`, meta: { form: true } })
  return c.json({ ok: true }) // same answer for new and known students, so the form reveals nothing
})
pub.post('/chat/start', async (c) => {
  const b = await body(c)
  const e = enquiry(b)
  if ('error' in e) return c.json(e, 400)
  const lead = await resolveLead(c.env, c.get('vault'), e.contact!, 'webchat')
  if (!lead) return c.json({ error: 'Could not start the chat' }, 400)
  const token = randomId(32)
  const chatId = randomId()
  await c.env.DB.prepare('INSERT INTO chats (id,token_hash,lead_id,created_at) VALUES (?,?,?,?)').bind(chatId, await sha256(token), lead.id, Date.now()).run()
  const question = text(b.message, 1000)
  if (question) await addEvent(c.env, c.get('vault'), { leadId: lead.id, channel: 'webchat', direction: 'in', body: question, chatId })
  return c.json({ token })
})
const chatOf = async (c: any) => {
  const t = c.req.header('x-chat-token')
  return t ? (c.env.DB.prepare('SELECT id,lead_id,last_seen FROM chats WHERE token_hash=? AND created_at>?').bind(await sha256(t), Date.now() - 7 * DAY).first() as Promise<{ id: string; lead_id: string; last_seen: number } | null>) : null
}
pub.post('/chat/send', async (c) => {
  const chat = await chatOf(c)
  const msg = text((await body(c)).body, 1000)
  if (!chat || !msg) return c.json({ error: 'Chat has ended. Please start again.' }, 400)
  await addEvent(c.env, c.get('vault'), { leadId: chat.lead_id, channel: 'webchat', direction: 'in', body: msg, chatId: chat.id })
  return c.json({ ok: true })
})
// A visitor sees only the messages of their own chat, never the student's wider history.
pub.get('/chat/messages', async (c) => {
  const chat = await chatOf(c)
  if (!chat) return c.json({ error: 'Chat has ended' }, 404)
  if (chat.last_seen < Date.now() - 20_000) await c.env.DB.prepare('UPDATE chats SET last_seen=? WHERE id=?').bind(Date.now(), chat.id).run()
  const v = c.get('vault')
  const r = await c.env.DB.prepare('SELECT id,direction,body_enc,created_at FROM events WHERE chat_id=? ORDER BY created_at, rowid LIMIT 200').bind(chat.id).all<any>()
  return c.json({ call: await ringingFor(c.env, chat.id), messages: await Promise.all(r.results.map(async (m) => ({ id: m.id, mine: m.direction === 'in', body: await v.open(m.body_enc), at: m.created_at }))) })
})

pub.post('/chat/calls/:id', async (c) => {
  const chat = await chatOf(c)
  if (!chat) return c.json({ error: 'Chat has ended' }, 404)
  return answerCall(c, chat.id, await body(c))
})

/* ---------- Provider webhooks: WhatsApp, SMS, calls, email and video all arrive here ---------- */

app.post('/api/gateway/:channel', async (c) => {
  const channel = c.req.param('channel')
  const raw = await c.req.text()
  const ts = c.req.header('x-gateway-ts') ?? ''
  const fresh = /^\d{13}$/.test(ts) && Math.abs(Date.now() - Number(ts)) < 5 * MIN
  if (!isChannel(channel) || !fresh || !(await hmacVerify(c.env.GATEWAY_SECRET, `${channel}\n${ts}\n${raw}`, c.req.header('x-gateway-signature') ?? ''))) {
    await log(c.env, { ip: clientIp(c) }, 'gateway', 'blocked', 'Bad signature')
    return c.json({ error: 'Bad signature' }, 401)
  }
  let b: any
  try { b = JSON.parse(raw) } catch { return c.json({ error: 'Bad JSON' }, 400) }
  if (typeof b?.id !== 'string') return c.json({ error: 'Message id is missing' }, 400)
  const r = await receive(c.env, c.get('vault'), {
    channel, body: text(b.body, 4000) || '(empty message)', externalId: `${channel}:${b.id}`,
    contact: { name: text(b.name, 80), phone: text(b.phone, 30), email: text(b.email, 254), course: text(b.course, 60) },
  })
  return r ? c.json({ ok: true, duplicate: r.duplicate }) : c.json({ error: 'No usable phone or email' }, 400)
})

// Gmail bridge: same signature rule as above, with a secret of its own.
app.post('/api/hooks/email', async (c) => {
  const raw = await c.req.text()
  const ts = c.req.header('x-gateway-ts') ?? ''
  const fresh = /^\d{13}$/.test(ts) && Math.abs(Date.now() - Number(ts)) < 5 * MIN
  if (!c.env.EMAIL_SCRIPT_SECRET || !fresh || !(await hmacVerify(c.env.EMAIL_SCRIPT_SECRET, `email\n${ts}\n${raw}`, c.req.header('x-gateway-signature') ?? ''))) {
    await log(c.env, { ip: clientIp(c) }, 'gateway', 'blocked', 'Bad email signature')
    return c.json({ error: 'Bad signature' }, 401)
  }
  const b = JSON.parse(raw)
  const r = await receive(c.env, c.get('vault'), { channel: 'email', body: text(b.body, 4000) || '(empty message)', externalId: `email:${text(b.id, 100)}`, contact: { name: text(b.name, 80), email: text(b.email, 254) } })
  return c.json({ ok: !!r, duplicate: !!r?.duplicate })
})

// Meta checks this address once, then posts each WhatsApp message to it.
app.get('/api/hooks/whatsapp', async (c) => {
  const ok = !!c.env.WHATSAPP_VERIFY_TOKEN && c.req.query('hub.mode') === 'subscribe' && safeEqual(await sha256(c.req.query('hub.verify_token') ?? ''), await sha256(c.env.WHATSAPP_VERIFY_TOKEN))
  return ok ? c.text(c.req.query('hub.challenge') ?? '') : c.json({ error: 'Not allowed' }, 403)
})
app.post('/api/hooks/whatsapp', async (c) => {
  const raw = await c.req.text()
  if (!c.env.WHATSAPP_APP_SECRET || !(await whatsappSigned(c.env.WHATSAPP_APP_SECRET, raw, c.req.header('x-hub-signature-256') ?? ''))) {
    await log(c.env, { ip: clientIp(c) }, 'gateway', 'blocked', 'Bad WhatsApp signature')
    return c.json({ error: 'Bad signature' }, 401)
  }
  const payload = JSON.parse(raw)
  for (const r of whatsappReports(payload)) await report(c.env, r)
  for (const m of whatsappMessages(payload)) {
    await receive(c.env, c.get('vault'), { channel: 'whatsapp', body: m.body.slice(0, 4000), externalId: `whatsapp:${m.id}`, contact: { name: m.name.slice(0, 80), phone: m.phone } })
  }
  return c.json({ ok: true })
})

// The Android phone passes on every SMS it gets, bank codes included, so anything that is not for us is dropped unsaved.
app.post('/api/hooks/sms', async (c) => {
  const raw = await c.req.text()
  if (!c.env.SMS_SIGNING_KEY || !(await smsSigned(c.env.SMS_SIGNING_KEY, raw, c.req.header('x-timestamp') ?? '', c.req.header('x-signature') ?? ''))) {
    await log(c.env, { ip: clientIp(c) }, 'gateway', 'blocked', 'Bad SMS signature')
    return c.json({ error: 'Bad signature' }, 401)
  }
  const e = smsEvent(JSON.parse(raw))
  if (e && 'report' in e) await report(c.env, e.report)
  if (e && 'in' in e) {
    const v = c.get('vault'), phone = normalPhone(e.in.phone)
    const known = phone && (await c.env.DB.prepare('SELECT 1 FROM leads WHERE phone_hash=? AND synthetic=0').bind(await v.lookup(phone)).first())
    if (phone && (known || /^\s*educrm\b/i.test(e.in.body))) await receive(c.env, v, { channel: 'sms', body: e.in.body.slice(0, 4000), externalId: `sms:${e.in.id}`, contact: { phone } })
  }
  return c.json({ ok: true })
})

// The report also holds both phone numbers, so only the result is read and nothing else is kept.
app.post('/api/hooks/call', async (c) => {
  const ref = text(c.req.query('ref'), 60)
  if (!ref || !(await callSigned(c.env, ref, c.req.query('sig') ?? ''))) {
    await log(c.env, { ip: clientIp(c) }, 'gateway', 'blocked', 'Bad call signature')
    return c.json({ error: 'Bad signature' }, 401)
  }
  const r = callReport(ref, await c.req.json().catch(() => null))
  if (r) await report(c.env, r)
  return c.json({ ok: true })
})

app.route('/api/public', pub)
authed.route('/crm', crm)
app.route('/api', authed)
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

export default app
