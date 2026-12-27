import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Media } from './call.tsx'
import { describe, newPeer, openMedia, stop } from './rtc.ts'
import { COURSES, Front, Icon } from './ui.tsx'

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
    <Front brand={<><Icon name="college" />Demo College</>} title="Find the right course with a real counsellor"
      points={[
        { mark: 1, text: 'Tell us your course and question', more: 'It takes about a minute' },
        { mark: 2, text: 'A counsellor picks it up', more: 'They see your question before they talk to you' },
        { mark: 3, text: 'Talk in the way you like', more: 'Chat here, by email or on a video call' },
      ]}
      foot="This is a demo college. Use a made-up name. Give a phone number or email only if it is yours or made up for this test."
      go={{ href: '/', icon: 'system', text: 'Staff sign in' }}>
      {token ? <Chat token={token} end={() => { sessionStorage.removeItem('chat'); setToken('') }} /> : sent ? (
        <div className="door-card wide"><h2>Thank you</h2><p>A counsellor will contact you soon.</p><button onClick={() => setSent(false)}>Ask another question</button></div>
      ) : (
        <form className="front-form wide" onSubmit={submit}>
          <h1>Ask a counsellor</h1>
          <div className="two">
            <label>Your name<input name="name" required maxLength={80} autoComplete="name" /></label>
            <label>Phone<input name="phone" required inputMode="tel" autoComplete="tel" placeholder="10 digits" /></label>
            <label><span>Email <span className="muted">(optional)</span></span><input name="email" type="email" autoComplete="email" /></label>
            <label>City<input name="city" maxLength={60} /></label>
          </div>
          <label>Course<select name="course" required defaultValue=""><option value="" disabled>Choose a course</option>{COURSES.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Your question<textarea name="message" rows={3} maxLength={1000} /></label>
          <label className="tick"><input type="checkbox" checked={!adult} onChange={(e) => setAdult(!e.target.checked)} />I am under 18</label>
          {!adult && <label>Parent or guardian who agrees to this<input name="guardian" required maxLength={80} /></label>}
          <label className="tick"><input type="checkbox" name="consent" />You may contact me about admission. My details are used only for this.</label>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="two"><button value="call">Ask for a call</button><button value="chat" className="primary">Start chat</button></div>
        </form>
      )}
    </Front>
  )
}

function Chat({ token, end }: { token: string; end: () => void }) {
  const [list, setList] = useState<{ id: string; mine: boolean; body: string }[]>([])
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const bottom = useRef<HTMLDivElement>(null)
  const [ring, setRing] = useState<Ring | null>(null)
  const load = () => call('/chat/messages', 'GET', undefined, token).then((r) => { setList(r.messages); setRing(r.call) }, (e) => setError(e.message))
  // Every 5 seconds, every 15 in a hidden tab so that a call can still ring, and not at all after ten minutes hidden.
  useEffect(() => {
    let at = 0, shown = Date.now()
    const tick = () => {
      const now = Date.now()
      if (!document.hidden) shown = now
      if (now - shown > 600_000 || now - at < (document.hidden ? 14_500 : 4_500)) return
      at = now
      void load()
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [token])
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }) }, [list.length])
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!msg.trim()) return
    try { await call('/chat/send', 'POST', { body: msg }, token); setMsg(''); setError(''); await load() } catch (x) { setError((x as Error).message) }
  }
  return (
    <div className="door-card wide">
      <div className="head"><h2>Chat with a counsellor</h2><button className="link" onClick={end}>End chat</button></div>
      <Incoming ring={ring} token={token} />
      <div className="bubbles">{!list.length && <p className="muted">Ask your first question below.</p>}{list.map((m) => <p key={m.id} className={m.mine ? 'mine' : ''}>{m.body}</p>)}<div ref={bottom} /></div>
      {error && <p className="error" role="alert">{error}</p>}
      <form className="inline" onSubmit={submit}><input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Type your question" aria-label="Your message" maxLength={1000} /><button className="primary">Send</button></form>
    </div>
  )
}

interface Ring { id: string; kind: 'voice' | 'video'; status: string; offer: string }

/** The student's side of a live call. */
function Incoming({ ring, token }: { ring: Ring | null; token: string }) {
  const [joined, setJoined] = useState('')
  const [local, setLocal] = useState<MediaStream | null>(null)
  const [remote, setRemote] = useState<MediaStream | null>(null)
  const [error, setError] = useState('')
  const pc = useRef<RTCPeerConnection | null>(null)
  const media = useRef<MediaStream | null>(null)
  const kind = useRef<Ring['kind']>('voice')
  const [gone, setGone] = useState('')
  const clear = () => { pc.current?.close(); pc.current = null; stop(media.current); media.current = null; setLocal(null); setRemote(null); setJoined('') }
  const tell = (id: string, data: object) => call('/chat/calls/' + id, 'POST', data, token)
  const end = (id: string) => { setGone(id); clear(); void tell(id, { end: true }).catch(() => {}) }
  useEffect(() => clear, [])
  // The counsellor hung up.
  useEffect(() => { if (joined && joined !== 'joining' && ring?.id !== joined) clear() }, [ring, joined])
  async function accept(r: Ring) {
    setError(''); setJoined('joining'); kind.current = r.kind
    try {
      media.current = await openMedia(r.kind === 'video')
      setLocal(media.current)
      pc.current = newPeer(media.current, setRemote, () => { setError('The connection was lost.'); end(r.id) })
      await pc.current.setRemoteDescription({ type: 'offer', sdp: r.offer })
      await tell(r.id, { answer: await describe(pc.current, await pc.current.createAnswer()) })
      setJoined(r.id)
    } catch (e) { clear(); setError((e as Error).message) }
  }
  if (joined) return (
    <div className="incoming">
      {kind.current === 'video' ? <div className="stagebox">{remote ? <Media stream={remote} className="them" /> : <div className="them wait">Connecting…</div>}<Media stream={local} muted className="me" /></div> : <><p><b>On a voice call with your counsellor</b></p><Media stream={remote} className="hidden-audio" /></>}
      {joined !== 'joining' && <button className="danger" onClick={() => end(joined)}>End call</button>}
    </div>
  )
  if (ring?.status === 'ringing' && ring.id !== gone) return (
    <div className="incoming" role="alert">
      <p><b>Your counsellor is calling you.</b> {ring.kind === 'video' ? 'Your camera and microphone' : 'Your microphone'} will turn on if you answer.</p>
      {error && <p className="error">{error}</p>}
      <div className="actions"><button onClick={() => end(ring.id)}>Decline</button><button className="primary" onClick={() => void accept(ring)}>Answer {ring.kind} call</button></div>
    </div>
  )
  return error ? <p className="error" role="alert">{error}</p> : null
}
