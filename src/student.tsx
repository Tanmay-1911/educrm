import { useEffect, useRef, useState } from 'react'
import { api } from './api.ts'
import { LiveCall } from './call.tsx'
import { Back } from './queue.tsx'
import { LATE_MS, ago, Avatar, cap, CH, day, Icon, STAGES, State, useApi, when, type Lead, type User } from './ui.tsx'

interface Ev { id: string; channel: string; direction: 'in' | 'out' | 'internal'; body: string; meta: { minutes?: number; status?: string; code?: number | null; reason?: string | null; form?: boolean }; simulated: number; created_at: number; by: string | null }
interface Data { lead: Lead; events: Ev[]; can: { webchat: boolean; live: boolean; email: boolean; phone: boolean }; simulated: string[] }
const WRITE = ['whatsapp', 'sms', 'email', 'webchat', 'note']

const WHY: Record<number, string> = {
  131026: 'This number can’t receive it. WhatsApp may be missing or out of date',
  131031: 'Meta must verify the college’s business before we can reply',
  131037: 'Meta has not approved our business name yet',
  131042: 'Meta wants billing details first',
  131047: 'More than 24 hours since the student wrote',
  131049: 'Meta limited messages to this person. Try again tomorrow',
  130497: 'Meta does not let our account message this country',
}
/** What the phone or WhatsApp says happened to a message we sent. */
function Delivery({ channel, status, code, reason }: { channel: string; status?: string; code?: number | null; reason?: string | null }) {
  if (channel === 'call') return status === 'failed' ? <b className="hot">{reason === 'busy' ? 'The line was busy' : reason === 'failed' ? 'The call did not go through' : 'Nobody picked up'}</b> : <>{status === 'ringing' ? 'Calling' : 'Connected'}</>
  const sms = channel === 'sms'
  if (sms && status === 'sent') return <>Given to the office phone</>
  if (status !== 'failed') return <>{cap(status ?? 'sent')}</>
  if (sms) return <b className="hot">Not delivered. The office phone could not send it. {reason || 'Check its SIM'}</b>
  return <b className="hot">Not delivered. {(code && WHY[code]) || `Meta error ${code ?? 'unknown'}`}</b>
}

export function Student({ id, me, demo, from }: { id: string; me: User; demo: boolean; from: string }) {
  const { data, error, reload } = useApi<Data>('/crm/leads/' + id, id)
  const [channel, setChannel] = useState('')
  const [msg, setMsg] = useState('')
  const [fail, setFail] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('')
  const [callAt, setCallAt] = useState<number | null>(null)
  const [ringing, setRinging] = useState(false)
  const [liveCall, setLiveCall] = useState<'voice' | 'video' | null>(null)
  const end = useRef<HTMLOListElement>(null)
  const count = data?.events.length ?? 0
  useEffect(() => { if (end.current) end.current.scrollTop = end.current.scrollHeight }, [count])
  if (!data) return <section className="talk"><Back from={from} className="only-small" /><State error={error} /></section>
  const { lead: l, events, can, simulated } = data

  // Reply on the channel the student last used.
  const last = [...events].reverse().find((e) => e.direction === 'in' && WRITE.includes(e.channel) && (e.channel !== 'webchat' || can.webchat))
  const ch = channel || last?.channel || 'whatsapp'
  const usable = (c: string) => (c === 'webchat' ? can.webchat : c === 'email' ? can.email : c === 'whatsapp' || c === 'sms' ? can.phone : true)

  const act = async (run: () => Promise<unknown>) => {
    setBusy(true)
    let ok = true
    try { await run(); setFail('') } catch (e) { setFail((e as Error).message); ok = false }
    await reload()
    dispatchEvent(new CustomEvent('educrm-list', { detail: 'now' }))
    setBusy(false)
    return ok
  }
  const sendMsg = async () => { if (msg.trim() && (await act(() => api(`/crm/leads/${id}/send`, 'POST', { channel: ch, body: msg })))) setMsg('') }
  const patch = (x: object) => void act(() => api('/crm/leads/' + id, 'PATCH', x))
  const shown = filter ? events.filter((e) => e.channel === filter) : events
  const used = [...new Set(events.map((e) => e.channel))].filter((c) => c !== 'system')

  const first = l.name.split(' ')[0]
  const onCall = !!liveCall || callAt !== null || ringing
  // A real phone call rings the counsellor first. Its result comes from the phone company, not from this screen.
  const phone = async () => {
    if (simulated.includes('call')) return setCallAt(Date.now())
    if (await act(() => api(`/crm/leads/${id}/send`, 'POST', { channel: 'call', body: 'Phone call.' }))) setRinging(true)
  }
  const late = !!l.waiting_since && Date.now() - l.waiting_since >= LATE_MS

  return (
    <>
      <section className="talk">
        <Back from={from} className="only-small" />
        <header className="talk-head">
          <Avatar name={l.name} />
          <div>
            <h1>{l.name}</h1>
            <p className="muted small">{l.course}{l.city && `, ${l.city}`}{l.waiting_since && <> · <span className={'wait ' + (late ? 'late' : '')}>Waiting {ago(l.waiting_since)}</span></>}{can.live && <> · <span className="presence on">In web chat now</span></>}</p>
          </div>
          <div className="call-box">
            <button disabled={!can.live || onCall} title={can.live ? undefined : `${first} needs to have web chat open`} onClick={() => setLiveCall('video')}><Icon name="video" />Video</button>
            <button disabled={!can.live || onCall} title={can.live ? undefined : `${first} needs to have web chat open`} onClick={() => setLiveCall('voice')}><Icon name="webcall" />Voice</button>
            <button disabled={!can.phone || busy || onCall} title={simulated.includes('call') ? 'Simulated in this demo' : undefined} onClick={() => void phone()}><Icon name="call" />Phone</button>
          </div>
        </header>
        {used.length > 1 && <div className="chips" role="group" aria-label="Show channel">
          <button aria-pressed={!filter} onClick={() => setFilter('')}>Everything</button>
          {used.map((c) => <button key={c} className={'c-' + c} aria-pressed={filter === c} onClick={() => setFilter(c)}><Icon name={c} />{CH[c]}</button>)}
        </div>}
        <ol className="timeline" ref={end}>
          {shown.map((e) => (
            <li key={e.id} className={`${e.direction} ${e.channel} c-${e.channel}`}>
              <span className="dot"><Icon name={e.channel} /></span>
              <div>
                <small><b>{e.direction === 'in' ? l.name.split(' ')[0] : e.by ?? 'EduCRM'}</b> {e.channel !== 'system' && (e.meta.form ? 'Website form' : CH[e.channel])}{e.meta.minutes ? `, ${e.meta.minutes} min` : ''} · {when(e.created_at)}{e.simulated ? ' · simulated' : ''}{!e.simulated && (e.channel === 'whatsapp' || e.channel === 'sms' || (e.channel === 'call' && e.meta.status !== 'ended')) && e.direction === 'out' && <> · <Delivery channel={e.channel} {...e.meta} /></>}</small>
                <p>{e.body}</p>
              </div>
            </li>
          ))}
        </ol>
        {fail && <p className="error" role="alert">{fail}</p>}
        {liveCall ? <LiveCall leadId={id} name={l.name.split(' ')[0]} kind={liveCall} close={() => { setLiveCall(null); void reload() }} /> : ringing ? <RingPanel name={first} save={async (body) => { if (await act(() => api(`/crm/leads/${id}/send`, 'POST', { channel: 'note', body }))) setRinging(false) }} close={() => setRinging(false)} busy={busy} /> : callAt !== null ? <CallPanel name={l.name} start={callAt} done={async (body, minutes) => { if (await act(() => api(`/crm/leads/${id}/send`, 'POST', { channel: 'call', body, minutes }))) setCallAt(null) }} cancel={() => setCallAt(null)} busy={busy} /> : (
          <div className="composer">
            <div className="chips" role="group" aria-label="Send by">
              {WRITE.map((c) => <button key={c} aria-pressed={ch === c} disabled={!usable(c)} title={usable(c) ? undefined : c === 'webchat' ? 'The student has not opened web chat' : 'No contact saved'} onClick={() => setChannel(c)}><Icon name={c} />{CH[c]}</button>)}
            </div>
            <textarea value={msg} rows={3} maxLength={ch === 'sms' ? 450 : 2000} onChange={(e) => setMsg(e.target.value)} aria-label="Message"
              placeholder={ch === 'note' ? 'Only your team sees this note' : `Write to ${l.name.split(' ')[0]}`}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void sendMsg() }} />
            <div className="actions">
              {demo && simulated.includes(ch) && <button disabled={busy || !msg.trim()} title="Demo: adds your text as if the student sent it" onClick={async () => { if (await act(() => api(`/crm/leads/${id}/simulate`, 'POST', { channel: ch, body: msg }))) setMsg('') }}>Demo: send as the student</button>}
              <button className="primary" disabled={busy || !msg.trim() || !usable(ch)} onClick={() => void sendMsg()}>{ch === 'note' ? 'Save note' : `Send ${CH[ch]}`}</button>
            </div>
          </div>
        )}
      </section>
      <aside className="details" aria-label="Student details">
        <section><label>Stage<select className={'stage-pick s-' + l.stage} value={l.stage} disabled={busy} onChange={(e) => patch({ stage: e.target.value })}>{STAGES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}</select></label></section>
        <section><h2>Next step</h2><FollowUp key={l.next_action_at ?? 0} l={l} save={patch} busy={busy} /></section>
        <details>
          <summary><Icon name="call" />Contact<span className="mono">{l.phone ?? l.email ?? 'Not given'}</span><Icon name="down" /></summary>
          <dl><dt>Phone</dt><dd className="mono">{l.phone ?? 'Not given'}</dd><dt>Email</dt><dd className="mono">{l.email ?? 'Not given'}</dd></dl>
          {!l.email && <AddEmail save={patch} busy={busy} />}
        </details>
        {/* Missing consent has to be seen before anyone writes to the student. */}
        <details open={!l.consent_at || undefined}>
          <summary><Icon name="note" />About<span>{l.consent_at ? CH[l.source] : <b className="hot">No consent yet</b>}</span><Icon name="down" /></summary>
          <dl>
            <dt>Came from</dt><dd>{CH[l.source]}, {ago(l.created_at)} ago</dd>
            <dt>Consent</dt><dd>{l.consent_at ? `${day(l.consent_at)}. ${l.consent_by}` : 'Not recorded. Ask before you continue.'}</dd>
            <dt>Counsellor</dt><dd>{l.owner ?? 'Nobody yet'}</dd>
          </dl>
          <Owner l={l} me={me} save={patch} />
        </details>
      </aside>
    </>
  )
}

function RingPanel({ name, save, close, busy }: { name: string; save: (note: string) => void; close: () => void; busy: boolean }) {
  const [note, setNote] = useState('')
  return (
    <div className="composer calling">
      <p><b>Pick up your phone.</b> Then {name}’s phone rings. <span className="muted">You both see the college’s number, never each other’s.</span></p>
      <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you agree on?" aria-label="Call notes" autoFocus maxLength={2000} />
      <div className="actions"><button onClick={close}>Close without a note</button><button className="primary" disabled={busy || !note.trim()} onClick={() => save(note)}>Save note</button></div>
    </div>
  )
}

function CallPanel({ name, start, done, cancel, busy }: { name: string; start: number; done: (note: string, minutes: number) => void; cancel: () => void; busy: boolean }) {
  const [, tick] = useState(0)
  const [note, setNote] = useState('')
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t) }, [])
  const s = Math.floor((Date.now() - start) / 1000)
  return (
    <div className="composer calling">
      <p><b>On a call with {name}</b> <span className="mono">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span> <span className="muted">Simulated. The number stays hidden from you.</span></p>
      <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did you agree on?" aria-label="Call notes" autoFocus maxLength={2000} />
      <div className="actions"><button onClick={cancel}>Did not connect</button><button className="primary" disabled={busy || !note.trim()} onClick={() => done(note, Math.max(1, Math.round(s / 60)))}>End call and save</button></div>
    </div>
  )
}

function FollowUp({ l, save, busy }: { l: Lead; save: (x: object) => void; busy: boolean }) {
  const [what, setWhat] = useState(l.next_action ?? '')
  const set = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(11, 0, 0, 0); save({ next_action: what, next_action_at: d.getTime() }) }
  return (
    <fieldset disabled={busy}>
      {l.next_action_at && <p className={l.next_action_at < Date.now() ? 'hot' : ''}>{l.next_action}, {day(l.next_action_at)}</p>}
      <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Call about fees" aria-label="Next step" maxLength={120} />
      <div className="chips"><button onClick={() => set(1)}>Tomorrow</button><button onClick={() => set(3)}>In 3 days</button><button onClick={() => set(7)}>Next week</button>{l.next_action_at && <button onClick={() => save({ next_action_at: null })}>Done</button>}</div>
    </fieldset>
  )
}

function Owner({ l, me, save }: { l: Lead; me: User; save: (x: object) => void }) {
  const { data } = useApi<{ counsellors: { id: string; name: string }[] }>(me.role === 'counsellor' ? null : '/crm/counsellors')
  if (me.role === 'counsellor') return null
  return <label>Move to<select value={l.owner_id ?? ''} onChange={(e) => save({ owner_id: e.target.value })}>{!l.owner_id && <option value="">Nobody yet</option>}{data?.counsellors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
}

function AddEmail({ save, busy }: { save: (x: object) => void; busy: boolean }) {
  const [open, setOpen] = useState(false)
  if (!open) return <button onClick={() => setOpen(true)}>Add email</button>
  return (
    <form className="add-email" onSubmit={(e) => { e.preventDefault(); save({ email: new FormData(e.currentTarget).get('email') }) }}>
      <input name="email" type="email" required autoFocus maxLength={254} placeholder="Student's email" aria-label="Student's email" />
      <button className="primary" disabled={busy}>Save email</button>
    </form>
  )
}
