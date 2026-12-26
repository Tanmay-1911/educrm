import { useEffect, useRef, useState } from 'react'
import { api } from './api.ts'
import { LiveCall } from './call.tsx'
import { ago, Avatar, cap, CH, day, Icon, STAGES, State, useApi, when, type Lead, type User } from './ui.tsx'

interface Ev { id: string; channel: string; direction: 'in' | 'out' | 'internal'; body: string; meta: { minutes?: number; status?: string; form?: boolean }; simulated: number; created_at: number; by: string | null }
interface Data { lead: Lead; events: Ev[]; can: { webchat: boolean; live: boolean; email: boolean; phone: boolean }; simulated: string[] }
const WRITE = ['whatsapp', 'sms', 'email', 'webchat', 'note']

export function Student({ id, me, demo, from }: { id: string; me: User; demo: boolean; from: string }) {
  const { data, error, reload } = useApi<Data>('/crm/leads/' + id, 8000)
  const [channel, setChannel] = useState('')
  const [msg, setMsg] = useState('')
  const [fail, setFail] = useState('')
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('')
  const [callAt, setCallAt] = useState<number | null>(null)
  const [liveCall, setLiveCall] = useState<'voice' | 'video' | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const count = data?.events.length ?? 0
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [count])
  if (!data) return <State error={error} />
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
    setBusy(false)
    return ok
  }
  const sendMsg = async () => { if (msg.trim() && (await act(() => api(`/crm/leads/${id}/send`, 'POST', { channel: ch, body: msg })))) setMsg('') }
  const patch = (x: object) => void act(() => api('/crm/leads/' + id, 'PATCH', x))
  const shown = filter ? events.filter((e) => e.channel === filter) : events
  const used = [...new Set(events.map((e) => e.channel))].filter((c) => c !== 'system')

  return (
    <>
    <a className="back" href={'#/' + from}><Icon name="back" />Back to {{ today: 'Today', pipeline: 'Pipeline' }[from] ?? 'Students'}</a>
    <div className="student-head">
      <Avatar name={l.name} />
      <div><h1>{l.name}</h1><p className="muted">{l.course}{l.city && `, ${l.city}`}</p></div>
      <ol className="steps" aria-label="Stage">
        {STAGES.map((s, i) => <li key={s} className={`s-${s} ${s === l.stage ? 'now' : l.stage !== 'lost' && i < STAGES.indexOf(l.stage as never) ? 'past' : ''}`}><button disabled={busy} aria-pressed={s === l.stage} title={`Move to ${cap(s)}`} onClick={() => s !== l.stage && patch({ stage: s })}>{cap(s)}</button></li>)}
      </ol>
    </div>
    <div className="student">
      <aside>
        <section className="call-box">
          <h2>Call</h2>
          <p className={'presence ' + (can.live ? 'on' : '')}>{can.live ? `${l.name.split(' ')[0]} is in web chat now` : 'Not in web chat now'}</p>
          <div className="two"><button className="primary" disabled={!can.live || !!liveCall || callAt !== null} onClick={() => setLiveCall('video')}><Icon name="video" />Video</button><button className="primary" disabled={!can.live || !!liveCall || callAt !== null} onClick={() => setLiveCall('voice')}><Icon name="webcall" />Voice</button></div>
          <button disabled={!can.phone || busy || !!liveCall || callAt !== null} onClick={() => setCallAt(Date.now())}><Icon name="call" />Phone call (simulated)</button>
        </section>
        <section><h2>Next step</h2><FollowUp key={l.next_action_at ?? 0} l={l} save={patch} busy={busy} /></section>
        <section><h2>Contact</h2><dl>
          <dt>Phone</dt><dd className="mono">{l.phone ?? 'Not given'}</dd>
          <dt>Email</dt><dd className="mono">{l.email ?? 'Not given'}</dd>
        </dl>
        {!l.email && <AddEmail save={patch} busy={busy} />}</section>
        <section><h2>About this enquiry</h2><dl>
          <dt>Came from</dt><dd>{CH[l.source]}, {ago(l.created_at)} ago</dd>
          <dt>Consent</dt><dd>{l.consent_at ? `${day(l.consent_at)}. ${l.consent_by}` : 'Not recorded. Ask before you continue.'}</dd>
        </dl>
        <Owner l={l} me={me} save={patch} /></section>
      </aside>
      <section className="talk">
        <div className="chips" role="group" aria-label="Show channel">
          <button aria-pressed={!filter} onClick={() => setFilter('')}>Everything</button>
          {used.map((c) => <button key={c} className={'c-' + c} aria-pressed={filter === c} onClick={() => setFilter(c)}><Icon name={c} />{CH[c]}</button>)}
        </div>
        <ol className="timeline">
          {shown.map((e) => (
            <li key={e.id} className={`${e.direction} ${e.channel} c-${e.channel}`}>
              <span className="dot"><Icon name={e.channel} /></span>
              <div>
                <small><b>{e.direction === 'in' ? l.name.split(' ')[0] : e.by ?? 'EduCRM'}</b> {e.channel !== 'system' && (e.meta.form ? 'Website form' : CH[e.channel])}{e.meta.minutes ? `, ${e.meta.minutes} min` : ''} · {when(e.created_at)}{e.simulated ? ' · simulated' : ''}</small>
                <p>{e.body}</p>
              </div>
            </li>
          ))}
          <div ref={end} />
        </ol>
        {fail && <p className="error" role="alert">{fail}</p>}
        {liveCall ? <LiveCall leadId={id} name={l.name.split(' ')[0]} kind={liveCall} close={() => { setLiveCall(null); void reload() }} /> : callAt !== null ? <CallPanel name={l.name} start={callAt} done={async (body, minutes) => { if (await act(() => api(`/crm/leads/${id}/send`, 'POST', { channel: 'call', body, minutes }))) setCallAt(null) }} cancel={() => setCallAt(null)} busy={busy} /> : (
          <div className="composer">
            <div className="chips" role="group" aria-label="Send by">
              {WRITE.map((c) => <button key={c} aria-pressed={ch === c} disabled={!usable(c)} title={usable(c) ? undefined : c === 'webchat' ? 'The student has not opened web chat' : 'No contact saved'} onClick={() => setChannel(c)}><Icon name={c} />{CH[c]}</button>)}
            </div>
            <textarea value={msg} rows={3} maxLength={2000} onChange={(e) => setMsg(e.target.value)} aria-label="Message"
              placeholder={ch === 'note' ? 'Only your team sees this note' : `Write to ${l.name.split(' ')[0]}`}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void sendMsg() }} />
            <div className="actions">
              {demo && simulated.includes(ch) && <button disabled={busy || !msg.trim()} title="Demo: adds your text as if the student sent it" onClick={async () => { if (await act(() => api(`/crm/leads/${id}/simulate`, 'POST', { channel: ch, body: msg }))) setMsg('') }}>Demo: send as the student</button>}
              <button className="primary" disabled={busy || !msg.trim() || !usable(ch)} onClick={() => void sendMsg()}>{ch === 'note' ? 'Save note' : `Send ${CH[ch]}`}</button>
            </div>
          </div>
        )}
      </section>
    </div>
    </>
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
  return <label>Counsellor<select value={l.owner_id ?? ''} onChange={(e) => save({ owner_id: e.target.value })}>{!l.owner_id && <option value="">Nobody yet</option>}{data?.counsellors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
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
