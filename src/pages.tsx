import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from './api.ts'
import { tally, type Found, type Item } from './queue.tsx'
import { LATE_MS, ago, Avatar, byLength, whenFull, cap, CH, COURSES, Icon, Need, Stage, STAGES, State, useApi, type Lead, type User } from './ui.tsx'

const Rows = ({ list, owner }: { list: Lead[]; owner: boolean }) => (
  <div className={'rows ' + (owner ? 'with-owner' : '')}>
    <div className="row row-head"><span>Student</span><span>Course</span><span>What is needed</span><span>Came from</span><span>Stage</span>{owner && <span>Counsellor</span>}</div>
    {list.map((l) => (
      <a key={l.id} className="row" href={'#/student/' + l.id}>
        <span className="row-name"><Avatar name={l.name} /><span><b>{l.name}</b>{l.city && <small>{l.city}</small>}</span></span>
        <span className="row-course">{l.course}</span>
        <Need l={l} />
        <span className={'row-src c-' + l.source}><Icon name={l.source} />{CH[l.source]}</span>
        <span className="row-stage"><Stage s={l.stage} /></span>
        {owner && <span className="row-owner">{l.owner ?? 'Nobody yet'}</span>}
      </a>
    ))}
  </div>
)

const DAY_PLAN = [['reply', 'Reply first', 'Reply', 'Nobody is waiting for a reply.'], ['follow', 'Follow up today', 'Open', 'No follow-ups due today.'], ['new', 'Say hello', 'Say hello', 'No new students to greet.']]
/** The day in three columns, most urgent on the left. Red is used for one thing only: this is late. */
export function Today({ me }: { me: User }) {
  const { data, error } = useApi<{ leads: Item[]; found: Found }>('/crm/today?preview=1', '', (d) => whenFull(d.leads.length))
  if (!data) return <State error={error} />
  const found = Object.values(data.found), n = found.reduce((a, b) => a + b, 0), more = found.some((x) => x >= 20), hour = new Date().getHours()
  return (
    <>
      <h1>Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, {me.name.split(' ')[0]}</h1>
      <p className="muted">{n ? `${more ? 'At least ' : ''}${n} ${n === 1 ? 'student needs' : 'students need'} ${me.role === 'counsellor' ? 'you' : 'a counsellor'} today.` : 'All clear for now. New messages and due follow-ups will show up here.'}</p>
      <div className="day">
        {DAY_PLAN.map(([k, title, verb, none]) => {
          const list = data.leads.filter((l) => l.why === k)
          return (
            <section key={k} className={'t-' + k} aria-label={title}>
              <h2>{title} <span className="count">{tally(data.found[k])}</span></h2>
              {!list.length && <p className="muted small">{none}</p>}
              {list.map((l, i) => {
                const late = !!l.waiting_since && Date.now() - l.waiting_since >= LATE_MS
                const via = l.via ?? (k === 'new' ? l.source : '')
                return (
                  <a key={l.id} className={`todo ${late ? 'late' : ''} ${late && !i ? 'first' : ''}`} href={'#/student/' + l.id}>
                    <span className="todo-who"><Avatar name={l.name} /><span><b>{l.name}</b><small>{l.course}{me.role !== 'counsellor' && `, with ${l.owner ?? 'nobody yet'}`}</small></span>{l.waiting_since && <span className="todo-time"><span className="sr">Waiting </span>{ago(l.waiting_since)}</span>}</span>
                    {l.preview && <span className="todo-says">{l.preview}</span>}
                    {k === 'follow' && <Need l={l} />}
                    <span className="todo-foot">{via ? <span className={'row-src c-' + via}><Icon name={via} />{CH[via]}</span> : <Stage s={l.stage} />}<span className="todo-go">{verb}<Icon name="next" /></span></span>
                  </a>
                )
              })}
              {data.found[k] > list.length && <p className="muted small">Showing the first {list.length}. The next ones appear as you work through these.</p>}
            </section>
          )
        })}
      </div>
    </>
  )
}

export function Board() {
  const { data, error, reload } = useApi<{ stages: { stage: string; leads: Lead[]; total: number }[] }>('/crm/board', '', (d) => byLength(d.stages.reduce((n, s) => n + s.total, 0)))
  const [over, setOver] = useState('')
  const [fail, setFail] = useState('')
  if (!data) return <State error={error} />
  const move = async (id: string, stage: string) => {
    setOver('')
    try { await api('/crm/leads/' + id, 'PATCH', { stage }); setFail('') } catch (e) { setFail((e as Error).message) }
    await reload()
  }
  return (
    <>
      <h1>Pipeline</h1>
      <p className="muted sub">Drag a student to the next step, or open them and change it there.</p>
      {fail && <p className="error" role="alert">{fail}</p>}
      <div className="board">
        {data.stages.map((c) => (
          <section key={c.stage} className={'col s-' + c.stage + (over === c.stage ? ' over' : '')}
            onDragOver={(e) => { e.preventDefault(); setOver(c.stage) }} onDragLeave={() => setOver('')}
            onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/plain'); if (id) void move(id, c.stage) }}>
            <h2>{cap(c.stage)} <span className="count">{c.total}</span></h2>
            {c.leads.map((l) => (
              <a key={l.id} className="card" href={'#/student/' + l.id} draggable onDragStart={(e) => { e.dataTransfer.clearData(); e.dataTransfer.setData('text/plain', l.id) }}>
                <b>{l.name}</b><small>{l.course}</small><Need l={l} short />
              </a>
            ))}
            {c.total > c.leads.length && <a className="more" href={'#/students/' + c.stage}>See all {c.total}<span className="sr"> {c.stage} students</span><Icon name="next" /></a>}
            {!c.total && <p className="muted small">Nobody here</p>}
          </section>
        ))}
      </div>
    </>
  )
}

export function Students({ me, stage }: { me: User; stage: string }) {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [page, setPage] = useState(0)
  useEffect(() => { const t = setTimeout(() => { setTerm(q); setPage(0) }, 350); return () => clearTimeout(t) }, [q])
  useEffect(() => setPage(0), [stage])
  const { data, error } = useApi<{ leads: Lead[]; total: number; all: number; counts: Record<string, number>; size: number }>(`/crm/leads?${new URLSearchParams({ q: term, stage, page: String(page) })}`, '', (d) => byLength(d.all))
  // The last counts stay up while the next list loads, so the bar does not flicker.
  const seen = useRef<{ all: number; counts: Record<string, number> } | null>(null)
  if (data) seen.current = data
  const tally = (s: string) => seen.current && <span className="count">{s ? (seen.current.counts[s] ?? 0) : seen.current.all}</span>
  return (
    <>
      <h1>Students</h1>
      <div className="filters">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, course or full phone number" aria-label="Search students" />
      </div>
      <div className="stages" role="group" aria-label="Stage">
        {['', ...STAGES].map((s) => <button key={s} aria-pressed={stage === s} onClick={() => { location.hash = s ? '#/students/' + s : '#/students' }}>{s ? cap(s) : 'All'}{tally(s)}</button>)}
      </div>
      {!data ? <State error={error} /> : data.leads.length === 0 ? <p className="muted pad">No student matches. Check the spelling or clear the filter.</p> : (
        <>
          <Rows list={data.leads} owner={me.role !== 'counsellor'} />
          <div className="pager">
            <button disabled={!page} onClick={() => setPage(page - 1)}>Back</button>
            <span>{page * data.size + 1} to {page * data.size + data.leads.length} of {data.total}</span>
            <button disabled={(page + 1) * data.size >= data.total} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        </>
      )}
    </>
  )
}

const Bars = ({ title, rows, name }: { title: string; rows: { k: string; n: number }[]; name: (k: string) => string }) => {
  const max = Math.max(1, ...rows.map((r) => r.n))
  return (
    <section className="panel">
      <h2>{title}</h2>
      {rows.map((r) => <div key={r.k} className="bar"><span>{name(r.k)}</span><i style={{ width: `${(r.n / max) * 100}%` }} /><b>{r.n}</b></div>)}
    </section>
  )
}
export function Report() {
  const { data, error } = useApi<any>('/crm/report')
  if (!data) return <State error={error} />
  const sum = (k: string): number => data.people.reduce((n: number, p: any) => n + (p[k] ?? 0), 0)
  const most = Math.max(1, ...data.people.map((p: any) => p.open ?? 0))
  const people: any[] = [...data.people].sort((a, b) => b.overdue - a.overdue || b.waiting - a.waiting || b.open - a.open)
  const order = (a: { k: string }, b: { k: string }) => STAGES.indexOf(a.k as never) - STAGES.indexOf(b.k as never)
  return (
    <>
      <h1>Team</h1>
      <div className="tiles">
        {[['open', 'open students'], ['waiting', 'waiting for a reply'], ['overdue', 'late follow-ups'], ['admitted', 'admitted']].map(([k, label]) => (
          <p key={k} className={k === 'overdue' && sum(k) ? 'bad' : ''}><b>{sum(k)}</b>{label}</p>
        ))}
      </div>
      <div className="head"><h2>Counsellors</h2><span className="muted small">Whoever needs help most comes first</span></div>
      <div className="people">{people.map((p) => (
        <section key={p.id} className="panel" aria-label={p.name}>
          <div className="todo-who"><Avatar name={p.name} /><span><b>{p.name}</b><small>{p.team}</small></span></div>
          <dl>
            <div><dt>Open students</dt><dd>{p.open ?? 0}</dd></div>
            <div className="load" aria-hidden="true"><i style={{ width: `${((p.open ?? 0) / most) * 100}%` }} /></div>
            <div><dt>Waiting for a reply</dt><dd>{p.waiting ?? 0}</dd></div>
            <div><dt>Late follow-ups</dt><dd className={p.overdue ? 'hot' : ''}>{p.overdue ?? 0}</dd></div>
            <div><dt>Admitted</dt><dd>{p.admitted ?? 0}</dd></div>
          </dl>
        </section>
      ))}</div>
      <div className="three">
        <Bars title="Students by stage" rows={[...data.stages].sort(order)} name={cap} />
        <Bars title="Where students come from" rows={data.sources} name={(k) => CH[k]} />
        <Bars title="Conversations by channel" rows={data.channels} name={(k) => CH[k]} />
      </div>
    </>
  )
}

export function WalkIn({ close }: { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { ref.current?.showModal() }, [])
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    try {
      const r = await api('/crm/leads', 'POST', { ...f, consent: f.consent === 'on' })
      if (r.id) { location.hash = '#/student/' + r.id; close() }
      else setDone(r.isNew ? 'Saved. This student was given to a colleague who handles the course.' : 'Saved. This student already belongs to a colleague, so the visit was added to their timeline.')
    } catch (x) { setError((x as Error).message) }
    setBusy(false)
  }
  return (
    <dialog ref={ref} onClose={close}>
      <h2>Add walk-in</h2>
      {done ? <><p>{done}</p><button className="primary" onClick={close}>Done</button></> : (
        <form onSubmit={submit}>
          <div className="two">
            <label>Name<input name="name" required maxLength={80} autoFocus /></label>
            <label>Phone<input name="phone" required inputMode="tel" placeholder="10 digits" autoComplete="off" /></label>
            <label>Course<select name="course">{COURSES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <label>City<input name="city" maxLength={60} /></label>
          </div>
          <label>What did they ask?<textarea name="note" rows={3} maxLength={1000} /></label>
          <label className="tick"><input type="checkbox" name="consent" />The student agreed that we may contact them about admission</label>
          <p className="muted small">The number is hidden as soon as you save.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={busy}>Save student</button></div>
        </form>
      )}
    </dialog>
  )
}
