import { hmacSign } from './crypto.ts'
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
  return { status: 'sent' }
}

/** Meta signs each webhook with the app secret, in hex. */
export async function whatsappSigned(secret: string, raw: string, header: string) {
  const hex = /^sha256=([0-9a-f]{64})$/.exec(header)?.[1]
  if (!hex) return false
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify('HMAC', key, Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16)), enc.encode(raw))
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
