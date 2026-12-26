import type { Context, Hono } from 'hono'
import { logAs } from './access.ts'
import { randomId } from './crypto.ts'
import type { App, Env } from './env.ts'
import { addEvent } from './gateway.ts'

/*
 * Live voice and video calls between the counsellor's browser and the student's web chat.
 * Sound and picture go straight between the two browsers, encrypted. The server only introduces them, and nothing is recorded.
 */
const RING_MS = 50_000
const MAX_SDP = 60_000
interface Call { id: string; lead_id: string; chat_id: string; user_id: string; kind: 'voice' | 'video'; status: string; answer: string | null; created_at: number; answered_at: number | null }

const sdp = (x: unknown) => (typeof x === 'string' && x.startsWith('v=0') && x.length < MAX_SDP ? x : null)

/** Ends a call once, whoever hangs up first, and writes it on the timeline. */
async function finish(c: Context<App>, call: Call, status: 'ended' | 'declined' | 'missed') {
  const done = await c.env.DB.prepare("UPDATE calls SET status=?, offer=NULL, answer=NULL WHERE id=? AND status IN ('ringing','active')").bind(status, call.id).run()
  if (done.meta.changes !== 1) return
  const talked = call.status === 'active' && call.answered_at
  const name = call.kind === 'video' ? 'Video call' : 'Voice call'
  await addEvent(c.env, c.get('vault'), {
    leadId: call.lead_id, channel: call.kind === 'video' ? 'video' : 'call', direction: talked ? 'out' : 'internal', userId: call.user_id,
    body: talked ? `${name} in the browser.` : status === 'declined' ? `${name}. The student declined.` : `${name}. The student did not answer.`,
    meta: talked ? { minutes: Math.max(1, Math.round((Date.now() - call.answered_at!) / 60_000)), status } : { status },
  })
}

export const ringingFor = (env: Env, chatId: string) =>
  env.DB.prepare("SELECT id,kind,status,offer FROM calls WHERE chat_id=? AND (status='active' OR (status='ringing' AND created_at>?)) ORDER BY created_at DESC LIMIT 1").bind(chatId, Date.now() - RING_MS).first()

/** The student answers, declines or hangs up. */
export async function answerCall(c: Context<App>, chatId: string, b: Record<string, unknown>) {
  const call = await c.env.DB.prepare('SELECT * FROM calls WHERE id=? AND chat_id=?').bind(c.req.param('id'), chatId).first<Call>()
  if (!call) return c.json({ error: 'This call has ended' }, 404)
  if (b.end === true) {
    await finish(c, call, call.status === 'ringing' ? 'declined' : 'ended')
    return c.json({ ok: true })
  }
  const answer = sdp(b.answer)
  if (!answer) return c.json({ error: 'Could not join the call' }, 400)
  const r = await c.env.DB.prepare("UPDATE calls SET answer=?, status='active', answered_at=? WHERE id=? AND status='ringing'").bind(answer, Date.now(), call.id).run()
  return r.meta.changes === 1 ? c.json({ ok: true }) : c.json({ error: 'This call has ended' }, 409)
}

export function crmCalls(crm: Hono<App>, getLead: (c: any, id: string) => Promise<unknown>) {
  crm.post('/leads/:id/calls', async (c) => {
    const leadId = c.req.param('id')
    if (!(await getLead(c, leadId))) return c.json({ error: 'Student not found' }, 404)
    const b = JSON.parse((await c.req.text()) || '{}')
    const offer = sdp(b.offer)
    if (!offer || !['voice', 'video'].includes(b.kind)) return c.json({ error: 'Could not start the call' }, 400)
    const chat = await c.env.DB.prepare('SELECT id FROM chats WHERE lead_id=? AND last_seen>? ORDER BY last_seen DESC LIMIT 1').bind(leadId, Date.now() - 45_000).first<{ id: string }>()
    if (!chat) return c.json({ error: 'The student has closed the web chat' }, 409)
    const old = await c.env.DB.prepare("SELECT * FROM calls WHERE chat_id=? AND status IN ('ringing','active')").bind(chat.id).all<Call>()
    for (const x of old.results) await finish(c, x, x.status === 'active' ? 'ended' : 'missed')
    const id = randomId()
    await c.env.DB.prepare("INSERT INTO calls (id,lead_id,chat_id,user_id,kind,status,offer,created_at) VALUES (?,?,?,?,?,'ringing',?,?)").bind(id, leadId, chat.id, c.get('s').user.id, b.kind, offer, Date.now()).run()
    await logAs(c, b.kind === 'video' ? 'start_video' : 'start_voice', 'ok', '', leadId)
    return c.json({ id })
  })
  const mine = (c: Context<App>) => c.env.DB.prepare('SELECT * FROM calls WHERE id=? AND user_id=?').bind(c.req.param('id'), c.get('s').user.id).first<Call>()
  crm.get('/calls/:id', async (c) => {
    const call = await mine(c)
    if (!call) return c.json({ error: 'Call not found' }, 404)
    if (call.status === 'ringing' && call.created_at < Date.now() - RING_MS) {
      await finish(c, call, 'missed')
      return c.json({ status: 'missed', answer: null })
    }
    return c.json({ status: call.status, answer: call.answer })
  })
  crm.post('/calls/:id/end', async (c) => {
    const call = await mine(c)
    if (!call) return c.json({ error: 'Call not found' }, 404)
    await finish(c, call, call.status === 'active' ? 'ended' : 'missed')
    return c.json({ ok: true })
  })
}
