import { hmacSign, hmacVerify, randomId } from './crypto.ts'
import type { Env } from './env.ts'

const enc = new TextEncoder()

/* ---------- Email: a small Google Apps Script in a Gmail account sends and receives (integrations/gmail.gs) ---------- */

export const emailReady = (env: Env) => !!env.EMAIL_SCRIPT_URL && !!env.EMAIL_SCRIPT_SECRET

export async function sendEmail(env: Env, to: string, body: string) {
  const ts = String(Date.now())
  const sig = await hmacSign(env.EMAIL_SCRIPT_SECRET!, `${ts}\n${to}\n${body}`)
  const r = await fetch(env.EMAIL_SCRIPT_URL!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ts, to, body, sig }) })
  const j = (await r.json().catch(() => null)) as { ok?: boolean } | null
  if (!r.ok || !j?.ok) throw new Error(`Gmail script answered ${r.status}`)
  return { status: 'sent' }
}

/* ---------- WhatsApp: Meta's Cloud API ---------- */

export const whatsappReady = (env: Env) => !!env.WHATSAPP_TOKEN && !!env.WHATSAPP_PHONE_ID && !!env.WHATSAPP_APP_SECRET

export async function sendWhatsApp(env: Env, to: string, body: string) {
  const r = await fetch(`${env.WHATSAPP_API ?? 'https://graph.facebook.com/v25.0'}/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace('+', ''), type: 'text', text: { body } }),
  })
  const j = (await r.json().catch(() => null)) as { messages?: { id: string }[]; error?: { code?: number } } | null
  if (!r.ok || !j?.messages?.[0]) throw new Error(`WhatsApp answered ${r.status}, code ${j?.error?.code ?? 'none'}`)
  return { status: 'sent', externalId: sentId(j.messages[0].id) }
}
const sentId = (id: string) => `whatsapp-out:${id}`

/** Meta signs each webhook with the app secret, in hex. */
export const whatsappSigned = (secret: string, raw: string, header: string) => hexSigned(secret, raw, /^sha256=(.*)$/.exec(header)?.[1] ?? '')
async function hexSigned(secret: string, raw: string, hex: string) {
  if (!/^[0-9a-f]{64}$/.test(hex)) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16)), enc.encode(raw))
}

/** Meta also reports what happened to each message we sent: sent, delivered, read or failed. */
const STEPS = ['sent', 'delivered', 'read', 'failed']
export function whatsappReports(payload: any) {
  const out: { externalId: string; status: string; step: number; code: number | null }[] = []
  for (const entry of payload?.entry ?? []) for (const change of entry?.changes ?? []) for (const s of change?.value?.statuses ?? []) {
    const step = STEPS.indexOf(s?.status)
    // "sent" is what we already saved. A message that was read is never shown as less than that.
    if (typeof s?.id === 'string' && step > 0) out.push({ externalId: sentId(s.id), status: s.status, step, code: Number(s.errors?.[0]?.code) || null })
  }
  return out
}

export function whatsappMessages(payload: any) {
  const out: { id: string; phone: string; name: string; body: string }[] = []
  for (const entry of payload?.entry ?? []) for (const change of entry?.changes ?? []) {
    const v = change?.value
    for (const m of v?.messages ?? []) {
      if (typeof m?.id !== 'string' || !/^\d{8,15}$/.test(m?.from ?? '')) continue
      const name = v.contacts?.find((c: any) => c?.wa_id === m.from)?.profile?.name
      out.push({ id: m.id, phone: '+' + m.from, name: typeof name === 'string' ? name : '', body: typeof m.text?.body === 'string' ? m.text.body : `Sent a ${String(m.type ?? 'message').slice(0, 20)}. Open WhatsApp to see it.` })
    }
  }
  return out
}

/* ---------- SMS: the open source SMS Gateway app on an Android phone sends and receives with its own SIM ---------- */

export const smsReady = (env: Env) => !!env.SMS_USER && !!env.SMS_PASSWORD && !!env.SMS_SIGNING_KEY
const smsId = (id: string) => `sms-out:${id}`

export async function sendSms(env: Env, to: string, body: string) {
  const r = await fetch((env.SMS_API ?? 'https://api.sms-gate.app') + '/3rdparty/v1/messages', {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(`${env.SMS_USER}:${env.SMS_PASSWORD}`), 'content-type': 'application/json' },
    // After an hour a waiting message is dropped, so a phone that was off does not send old news.
    body: JSON.stringify({ textMessage: { text: body }, phoneNumbers: [to], ttl: 3600, withDeliveryReport: true, simNumber: Number(env.SMS_SIM) || undefined }),
  })
  const j = (await r.json().catch(() => null)) as { id?: string } | null
  if (!r.ok || !j?.id) throw new Error(`The SMS gateway answered ${r.status}`)
  return { status: 'sent', externalId: smsId(j.id) }
}

/** The phone signs each report with a key that only it and we know. The time stops an old one being sent again. */
export const smsSigned = async (key: string, raw: string, time: string, sig: string) =>
  /^\d{10}$/.test(time) && Math.abs(Date.now() / 1000 - Number(time)) < 300 && hexSigned(key, raw + time, sig)

export function smsEvent(b: any): { in: { id: string; phone: string; body: string } } | { report: { externalId: string; status: string; step: number; code: null; reason?: string } } | null {
  const p = b?.payload
  if (b?.event === 'sms:received' && typeof b.id === 'string' && typeof p?.message === 'string') return { in: { id: b.id, phone: String(p.sender ?? p.phoneNumber ?? ''), body: p.message } }
  const status = b?.event === 'sms:delivered' ? 'delivered' : b?.event === 'sms:failed' ? 'failed' : null
  return status && typeof p?.messageId === 'string' ? { report: { externalId: smsId(p.messageId), status, step: STEPS.indexOf(status), code: null, reason: typeof p.reason === 'string' ? (/\(([^)]+)\)/.exec(p.reason)?.[1] ?? p.reason).slice(0, 120) : undefined } } : null
}

/* ---------- Phone calls: Exotel rings the counsellor, then the student, and joins them. Both see only Exotel's number ---------- */

export const callReady = (env: Env) => !!env.EXOTEL_SID && !!env.EXOTEL_KEY && !!env.EXOTEL_TOKEN && !!env.EXOTEL_NUMBER && !!env.COUNSELLOR_PHONE && !!env.APP_URL
const callId = (ref: string) => `call-out:${ref}`

export async function startCall(env: Env, to: string) {
  // Exotel does not sign its reports, so each call gets its own address that nobody else can guess.
  const ref = randomId()
  const report = `${env.APP_URL}/api/hooks/call?ref=${encodeURIComponent(ref)}&sig=${encodeURIComponent(await hmacSign(env.GATEWAY_SECRET, 'call\n' + ref))}`
  const r = await fetch(`${env.EXOTEL_API ?? 'https://api.in.exotel.com'}/v1/Accounts/${env.EXOTEL_SID}/Calls/connect.json`, {
    method: 'POST',
    headers: { authorization: 'Basic ' + btoa(`${env.EXOTEL_KEY}:${env.EXOTEL_TOKEN}`) },
    body: new URLSearchParams({
      From: env.COUNSELLOR_PHONE!, To: to, CallerId: env.EXOTEL_NUMBER!, TimeLimit: '600', TimeOut: '30', Record: 'false',
      StatusCallback: report, 'StatusCallbackEvents[0]': 'terminal', StatusCallbackContentType: 'application/json',
    }),
  })
  const j = (await r.json().catch(() => null)) as { Call?: { Sid?: string } } | null
  if (!r.ok || !j?.Call?.Sid) throw new Error(`Exotel answered ${r.status}`)
  return { status: 'ringing', externalId: callId(ref) }
}

export const callSigned = (env: Env, ref: string, sig: string) => hmacVerify(env.GATEWAY_SECRET, 'call\n' + ref, sig)

/** "completed" can also mean that only the counsellor picked up, so the time they talked decides. */
export function callReport(ref: string, b: any) {
  const status = String(b?.Status ?? '').toLowerCase()
  if (!['completed', 'failed', 'busy', 'no-answer', 'canceled'].includes(status)) return null
  const talked = Number(b.ConversationDuration ?? b.Legs?.[1]?.OnCallDuration ?? b.Duration) || 0
  const ok = status === 'completed' && talked > 0
  return { externalId: callId(ref), status: ok ? 'connected' : 'failed', step: STEPS.length, code: null, reason: ok ? undefined : status === 'completed' ? 'no-answer' : status, minutes: ok ? Math.max(1, Math.round(talked / 60)) : undefined }
}
