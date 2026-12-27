import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api, enrol, onLocked, outside } from './api.ts'
import { Board, Report, Students, Today, WalkIn } from './pages.tsx'
import { Queue } from './queue.tsx'
import { Security } from './security.tsx'
import { Student } from './student.tsx'
import { Avatar, CH, Front, Icon, STAGES, type User } from './ui.tsx'

interface Me { user: User; gate: string; ip: string; device: string | null; reviewer: boolean; demo: boolean; simulated: string[] }
const ROLE = { counsellor: 'Counsellor', lead: 'Team lead', manager: 'Manager' }

export function Staff() {
  const [me, setMe] = useState<Me | null | undefined>(undefined)
  const refresh = useCallback(() => api<Me>('/me').then(setMe, (e) => setMe(e.status === 401 ? null : (m) => m ?? null)), [])
  useEffect(() => { onLocked.run = () => void refresh(); void refresh() }, [refresh])
  if (me === undefined) return null
  if (!me) return <Login done={refresh} />
  if (me.gate !== 'ok') return <Locked me={me} refresh={refresh} />
  return <Shell me={me} refresh={refresh} />
}

/** Stays in place from sign-in to device check, so the three steps are always in view. */
const Door = ({ student, children }: { student?: boolean; children: ReactNode }) => (
  <Front brand={<><img src="/icon.svg" alt="" width="32" />EduCRM</>} title="Every student conversation, safe in one place" lead="Three checks before anyone sees a student’s details:"
    points={[
      { mark: <Icon name="key" />, text: 'Your password', more: 'Checked first' },
      { mark: <Icon name="computer" />, text: 'A registered office computer', more: 'A stolen password alone does not work' },
      { mark: <Icon name="office" />, text: 'The office network', more: 'Student details stay in the office' },
    ]}
    go={student ? { href: '/apply', icon: 'college', text: 'I’m a student' } : undefined}>{children}</Front>
)

function Login({ done }: { done: () => Promise<void> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    try { await api('/login', 'POST', { email: f.get('email'), password: f.get('password') }); await done() }
    catch (x) { setError((x as Error).message) }
    setBusy(false)
  }
  return (
    <Door student>
      <form className="front-form" onSubmit={submit}>
        <div><h1>Welcome back</h1><p className="muted">Sign in with your work account.</p></div>
        <label>Work email<input name="email" type="email" autoComplete="username" required autoFocus /></label>
        <label htmlFor="pw">Password</label>
        <div className="reveal"><input id="pw" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="off" spellCheck={false} required /><button type="button" aria-pressed={show} aria-controls="pw" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}<span className="sr"> password</span></button></div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </Door>
  )
}

function Locked({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function register(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true)
    try { await enrol(String(f.get('label')), String(f.get('code') ?? '')); await refresh() }
    catch (x) { setError((x as Error).message) }
    setBusy(false)
  }
  const deviceOk = me.gate === 'network'
  const title = { unregistered: 'This device is not registered', pending: 'Waiting for a manager to approve this device', revoked: 'This device has been blocked', network: 'You are outside the office network' }[me.gate]
  return (
    <Door>
      <div className="front-form wide">
        <button className="back" onClick={() => void api('/logout', 'POST').finally(refresh)}><Icon name="back" />Back to sign in</button>
        <h1>{title}</h1>
        <p>Your password is right, but student data opens only on an office device, on the office network. This attempt was logged.</p>
        <ul className="checks">
          <li className="yes">Signed in as {me.user.name}</li>
          <li className={deviceOk ? 'yes' : 'no'}>{deviceOk ? `Registered device: ${me.device}` : 'Registered office device'}</li>
          <li className={deviceOk ? 'no' : 'wait'}>{deviceOk ? 'Office network' : 'Office network is checked next'}</li>
        </ul>
        {me.gate === 'unregistered' && (
          <form onSubmit={register}>
            <label>Name this device<input name="label" required maxLength={60} placeholder="Front desk laptop 3" /></label>
            {me.demo && <label><span>Reviewer code <span className="muted">(judges only, leave empty otherwise)</span></span><input name="code" autoComplete="off" /></label>}
            {error && <p className="error" role="alert">{error}</p>}
            <button className="primary" disabled={busy}>Register this device</button>
          </form>
        )}
        {me.gate === 'pending' && <button className="primary" onClick={() => void refresh()}>Check again</button>}
        {me.gate === 'network' && outside.get() && <button className="primary" onClick={() => { outside.set(false); void refresh() }}>Go back inside the office</button>}
        {me.gate === 'network' && !outside.get() && <p className="muted">Your address is {me.ip}. A manager can add it under Security.</p>}
      </div>
    </Door>
  )
}

function Shell({ me, refresh }: { me: Me; refresh: () => Promise<void> }) {
  const [hash, setHash] = useState(location.hash.slice(2) || 'today')
  const [adding, setAdding] = useState(false)
  const [from, setFrom] = useState('students')
  useEffect(() => {
    const go = () => { setHash((old) => { if (!old.startsWith('student/')) setFrom(old); return location.hash.slice(2) || 'today' }); window.scrollTo(0, 0) }
    // A camera can still photograph a screen. These stop the easy routes and leave a record.
    const stop = (e: Event) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea')) return
      e.preventDefault()
      void api('/crm/screen-event', 'POST', { kind: 'copy' }).catch(() => {})
    }
    const print = () => void api('/crm/screen-event', 'POST', { kind: 'print' }).catch(() => {})
    addEventListener('hashchange', go)
    document.addEventListener('copy', stop)
    addEventListener('beforeprint', print)
    return () => { removeEventListener('hashchange', go); document.removeEventListener('copy', stop); removeEventListener('beforeprint', print) }
  }, [])
  const [page, id] = hash.split('/')
  const nav = [['today', 'Today'], ['pipeline', 'Pipeline'], ['students', 'Students'], ...(me.user.role !== 'counsellor' ? [['report', 'Team']] : []), ...(me.user.role === 'manager' ? [['security', 'Security']] : [])]
  return (
    <div className={'app' + ((page === 'student' && id) || page === 'today' || page === 'security' ? ' full' : '')}>
      <Watermark text={`${me.user.name} · ${me.device}`} />
      <header className="top">
        <a className="brand" href="#/today"><img src="/icon.svg" alt="" width="26" />EduCRM</a>
        <nav>{nav.map(([k, t]) => <a key={k} href={'#/' + k} aria-current={page === k || (page === 'student' && k === 'students') ? 'page' : undefined}><Icon name={k} />{t}</a>)}</nav>
        <button className="primary add" onClick={() => setAdding(true)}><Icon name="plus" />Add walk-in</button>
        <Profile me={me} signOut={() => void api('/logout', 'POST').finally(refresh)} />
      </header>
      {me.demo && (
        <div className="demo">
          <span><b>Demo.</b> {me.reviewer ? 'A reviewer code let this device in.' : 'You are on an allowed network.'} Simulated for now: {me.simulated.map((c) => (c === 'call' ? 'phone calls' : CH[c])).join(', ')}.</span>
          <button onClick={() => { outside.set(true); void refresh() }}>Pretend I left the office</button>
        </div>
      )}
      {page === 'student' && id ? (
        <main className="inbox">
          <Queue active={id} from={from} />
          <Student key={id} id={id} me={me.user} demo={me.demo} from={from} />
        </main>
      ) : <main className={'page' + (page === 'today' || page === 'security' ? ' still' : '')}>
        {page === 'today' && <Today me={me.user} />}
        {page === 'pipeline' && <Board />}
        {page === 'students' && <Students me={me.user} stage={(STAGES as readonly string[]).includes(id) ? id : ''} />}
        {page === 'report' && me.user.role !== 'counsellor' && <Report />}
        {page === 'security' && me.user.role === 'manager' && <Security />}
      </main>}
      {adding && <WalkIn close={() => setAdding(false)} />}
    </div>
  )
}

function Profile({ me, signOut }: { me: Me; signOut: () => void }) {
  const box = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: Event) => {
      const d = box.current
      if (!d?.open || (e instanceof KeyboardEvent ? e.key !== 'Escape' : d.contains(e.target as Node))) return
      d.open = false
      if (e instanceof KeyboardEvent) d.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close) }
  }, [])
  return (
    <details className="profile" ref={box}>
      <summary><Avatar name={me.user.name} /><span className="who"><b>{me.user.name}</b><span>{ROLE[me.user.role]}</span></span><Icon name="down" /></summary>
      <div className="menu">
        <p className="menu-name"><b>{me.user.name}</b><span className="tag">{ROLE[me.user.role]}</span></p>
        <dl>
          <dt>This device</dt><dd>{me.device}</dd>
          <dt>Access</dt><dd>{me.reviewer ? 'Allowed by reviewer code' : 'Approved, on the office network'}</dd>
        </dl>
        <button onClick={signOut}><Icon name="out" />Sign out</button>
      </div>
    </details>
  )
}

function Watermark({ text }: { text: string }) {
  const stamp = new Date().toLocaleDateString('en-IN')
  const safe = `${text} · ${stamp}`.replace(/[<>&"']/g, '')
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='520' height='250'><text x='10' y='200' transform='rotate(-18 10 200)' font-family='sans-serif' font-size='14' fill='#0d4a45'>${safe}</text></svg>`
  return <div className="watermark" aria-hidden="true" style={{ backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }} />
}
