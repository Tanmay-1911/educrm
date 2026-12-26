import { useEffect, useRef, useState, type FormEvent } from 'react'
import { COURSES, Icon } from './ui.tsx'

async function call(path: string, method: string, data?: unknown, token?: string) {
  const r = await fetch('/api/public' + path, { method, headers: { ...(data ? { 'content-type': 'application/json' } : {}), ...(token ? { 'x-chat-token': token } : {}) }, body: data ? JSON.stringify(data) : undefined })
  const j: any = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? 'Something went wrong. Please try again.')
  return j
}

export function Apply() {
  const [token, setToken] = useState(sessionStorage.getItem('chat') ?? '')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [adult, setAdult] = useState(true)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const chat = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'chat'
    const f = Object.fromEntries(new FormData(e.currentTarget))
    const data = { ...f, consent: f.consent === 'on', adult }
    try {
      if (chat) { const r = await call('/chat/start', 'POST', data); sessionStorage.setItem('chat', r.token); setToken(r.token) }
      else { await call('/enquiry', 'POST', data); setSent(true) }
      setError('')
    } catch (x) { setError((x as Error).message) }
  }
  return (
    <main className="apply">
      <div className="apply-intro">
        <a className="back" href="/"><Icon name="back" />Back to staff sign in</a>
        <img src="/icon.svg" alt="" width="44" />
        <h1>Find the right course with a real counsellor</h1>
        <p>Tell us what you want to study. You can chat now or ask for a call.</p>
        <p className="muted small">This is a demo college. Please use a made-up name and number.</p>
      </div>
      {token ? <Chat token={token} end={() => { sessionStorage.removeItem('chat'); setToken('') }} /> : sent ? (
        <div className="door-card wide"><h2>Thank you</h2><p>A counsellor will contact you soon.</p><button onClick={() => setSent(false)}>Ask another question</button></div>
      ) : (
        <form className="door-card wide" onSubmit={submit}>
          <div className="two">
            <label>Your name<input name="name" required maxLength={80} autoComplete="name" /></label>
            <label>Phone<input name="phone" required inputMode="tel" autoComplete="tel" placeholder="10 digits" /></label>
            <label>Email <span className="muted">(optional)</span><input name="email" type="email" autoComplete="email" /></label>
            <label>City<input name="city" maxLength={60} /></label>
          </div>
          <label>Course<select name="course" required defaultValue=""><option value="" disabled>Choose a course</option>{COURSES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Your question<textarea name="message" rows={3} maxLength={1000} /></label>
          <label className="tick"><input type="checkbox" checked={!adult} onChange={(e) => setAdult(!e.target.checked)} />I am under 18</label>
          {!adult && <label>Parent or guardian who agrees to this<input name="guardian" required maxLength={80} /></label>}
          <label className="tick"><input type="checkbox" name="consent" />You may contact me about admission. My details are used only for this.</label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions"><button value="call">Ask for a call</button><button value="chat" className="primary">Start chat</button></div>
        </form>
      )}
    </main>
  )
}

function Chat({ token, end }: { token: string; end: () => void }) {
  const [list, setList] = useState<{ id: string; mine: boolean; body: string }[]>([])
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const bottom = useRef<HTMLDivElement>(null)
  const load = () => call('/chat/messages', 'GET', undefined, token).then((r) => setList(r.messages), (e) => setError(e.message))
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load() }, 4000); return () => clearInterval(t) }, [token])
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }) }, [list.length])
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!msg.trim()) return
    try { await call('/chat/send', 'POST', { body: msg }, token); setMsg(''); setError(''); await load() } catch (x) { setError((x as Error).message) }
  }
  return (
    <div className="door-card wide">
      <div className="head"><h2>Chat with a counsellor</h2><button className="link" onClick={end}>End chat</button></div>
      <div className="bubbles">{!list.length && <p className="muted">Ask your first question below.</p>}{list.map((m) => <p key={m.id} className={m.mine ? 'mine' : ''}>{m.body}</p>)}<div ref={bottom} /></div>
      {error && <p className="error" role="alert">{error}</p>}
      <form className="inline" onSubmit={submit}><input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Type your question" aria-label="Your message" maxLength={1000} /><button className="primary">Send</button></form>
    </div>
  )
}
