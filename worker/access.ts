import type { Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { demo, MIN, type App, type Env, type Gate, type Session, type User } from './env.ts'
import { sha256, signingText, verifyDevice } from './crypto.ts'
import { inCidr } from './network.ts'

type C = Context<App>
export const COOKIE = 'educrm_session'
export const clientIp = (c: C) => c.req.header('cf-connecting-ip') ?? '0.0.0.0'

export async function log(
  env: Env,
  who: { user?: string | null; device?: string | null; ip: string },
  action: string,
  outcome: 'ok' | 'blocked' = 'ok',
  detail = '',
  leadId: string | null = null,
) {
  await env.DB.prepare('INSERT INTO audit (at,user_id,device_id,ip,action,lead_id,outcome,detail) VALUES (?,?,?,?,?,?,?,?)')
    .bind(Date.now(), who.user ?? null, who.device ?? null, who.ip, action, leadId, outcome, detail.slice(0, 300))
    .run()
}
export const logAs = (c: C, action: string, outcome: 'ok' | 'blocked' = 'ok', detail = '', leadId: string | null = null) => {
  const s = c.get('s')
  return log(c.env, { user: s.user.id, device: s.deviceId, ip: s.ip }, action, outcome, detail, leadId)
}

/** Sliding-window limiter. Returns false once `max` hits are reached inside the window. */
export async function allow(env: Env, key: string, max: number, windowMs: number) {
  const now = Date.now()
  const row = await env.DB.prepare('SELECT COUNT(*) n FROM hits WHERE key=? AND at>?').bind(key, now - windowMs).first<{ n: number }>()
  if ((row?.n ?? 0) >= max) return false
  await env.DB.batch([
    env.DB.prepare('INSERT INTO hits (key,at) VALUES (?,?)').bind(key, now),
    env.DB.prepare('DELETE FROM hits WHERE key=? AND at<=?').bind(key, now - windowMs),
  ])
  return true
}

/** Checks that this exact request was signed by the device's private key in the last minute, and never seen before. */
async function signedBy(c: C, publicKey: string) {
  const ts = c.req.header('x-device-ts') ?? ''
  const nonce = c.req.header('x-device-nonce') ?? ''
  const sig = c.req.header('x-device-sig') ?? ''
  if (!/^\d{13}$/.test(ts) || Math.abs(Date.now() - Number(ts)) > MIN || !/^[\w-]{16,64}$/.test(nonce)) return false
  const url = new URL(c.req.url)
  const body = c.req.method === 'GET' ? '' : await c.req.text()
  const text = signingText(c.req.method, url.pathname + url.search, ts, nonce, await sha256(body))
  if (!(await verifyDevice(publicKey, text, sig))) return false
  // The "has anything changed?" check returns only a counter, so a repeat within its one minute gives nothing away.
  if (c.req.method === 'GET' && url.pathname === '/api/crm/pulse') return true
  const used = await c.env.DB.prepare('INSERT OR IGNORE INTO nonces (nonce,at) VALUES (?,?)').bind(nonce, Date.now()).run()
  return used.meta.changes === 1
}

/** Works out who is calling and whether this device, on this network, may open student data. */
export async function loadSession(c: C): Promise<Session | null> {
  const token = getCookie(c, COOKIE)
  if (!token) return null
  const tokenHash = await sha256(token)
  const row = await c.env.DB.prepare(
    `SELECT u.id,u.name,u.email,u.role,u.team_id,s.device_id FROM sessions s JOIN users u ON u.id=s.user_id
     WHERE s.token_hash=? AND s.expires_at>? AND u.active=1`,
  ).bind(tokenHash, Date.now()).first<User & { device_id: string | null }>()
  if (!row) return null
  const { device_id: bound, ...user } = row
  const ip = clientIp(c)
  const base = { user, tokenHash, ip, deviceId: null, deviceLabel: null, reviewer: false }

  const id = c.req.header('x-device-id')
  const device = id
    ? await c.env.DB.prepare('SELECT id,label,public_key,status,reviewer_until FROM devices WHERE id=?').bind(id)
        .first<{ id: string; label: string; public_key: string; status: Gate | 'approved'; reviewer_until: number | null }>()
    : null
  if (!device || (bound && bound !== device.id) || !(await signedBy(c, device.public_key))) return { ...base, gate: 'unregistered' }
  if (!bound) await c.env.DB.prepare('UPDATE sessions SET device_id=? WHERE token_hash=? AND device_id IS NULL').bind(device.id, tokenHash).run()

  const known = { ...base, deviceId: device.id, deviceLabel: device.label }
  if (device.status !== 'approved') return { ...known, gate: device.status as Gate }

  // The demo switch can only take access away, never add it.
  const pretendOutside = demo(c.env) && c.req.header('x-demo-outside') === '1'
  const reviewer = demo(c.env) && (device.reviewer_until ?? 0) > Date.now()
  let inside = false
  if (!pretendOutside) {
    const nets = await c.env.DB.prepare('SELECT cidr FROM networks').all<{ cidr: string }>()
    inside = reviewer || nets.results.some((n) => inCidr(ip, n.cidr))
  }
  return { ...known, reviewer, gate: inside ? 'ok' : 'network' }
}

/** Which students this person may see. Applied in SQL on every student query. */
export function scope(u: User, alias = 'l'): { sql: string; args: string[] } {
  if (u.role === 'manager') return { sql: '1=1', args: [] }
  if (u.role === 'lead') return { sql: `${alias}.team_id=?`, args: [u.team_id ?? ''] }
  return { sql: `${alias}.owner_id=?`, args: [u.id] }
}
