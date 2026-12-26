import { useEffect, useRef, useState } from 'react'
import { api } from './api.ts'
import { describe, newPeer, openMedia, stop } from './rtc.ts'
import { Icon } from './ui.tsx'

export function Media({ stream, muted, className }: { stream: MediaStream | null; muted?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream }, [stream])
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />
}

/** The counsellor's side of a live call. */
export function LiveCall({ leadId, name, kind, close }: { leadId: string; name: string; kind: 'voice' | 'video'; close: () => void }) {
  const [state, setState] = useState('Starting…')
  const [live, setLive] = useState(false)
  const [over, setOver] = useState(false)
  const [local, setLocal] = useState<MediaStream | null>(null)
  const [remote, setRemote] = useState<MediaStream | null>(null)
  const [mute, setMute] = useState(false)
  const [note, setNote] = useState('')
  const hangUp = useRef<(why?: string) => void>(() => {})

  useEffect(() => {
    let media: MediaStream | null = null, pc: RTCPeerConnection | null = null, id = '', timer = 0, done = false, answered = false
    const finish = (why = 'Call ended') => {
      if (done) return
      done = true
      clearTimeout(timer)
      pc?.close()
      stop(media)
      setLocal(null); setRemote(null); setLive(false); setOver(true); setState(why)
      if (id) void api(`/crm/calls/${id}/end`, 'POST').catch(() => {})
    }
    hangUp.current = finish
    const poll = async () => {
      if (done) return
      try {
        const r = await api<{ status: string; answer: string | null }>('/crm/calls/' + id)
        if (done) return
        if (r.status === 'active' && r.answer && !answered) {
          answered = true
          await pc!.setRemoteDescription({ type: 'answer', sdp: r.answer })
          setLive(true); setState('Connected')
        } else if (r.status === 'declined') return finish(`${name} declined the call`)
        else if (r.status === 'missed') return finish(`${name} did not answer`)
        else if (r.status === 'ended') return finish()
      } catch { /* one missed check is fine */ }
      timer = window.setTimeout(poll, answered ? 4000 : 1500)
    }
    void (async () => {
      try {
        media = await openMedia(kind === 'video')
        if (done) return stop(media)
        setLocal(media)
        pc = newPeer(media, setRemote, () => finish('The connection was lost. The network may be blocking calls.'))
        const offer = await describe(pc, await pc.createOffer())
        if (done) return
        id = (await api<{ id: string }>(`/crm/leads/${leadId}/calls`, 'POST', { kind, offer })).id
        if (done) return void api(`/crm/calls/${id}/end`, 'POST').catch(() => {})
        setState(`Ringing in ${name}’s chat…`)
        timer = window.setTimeout(poll, 1000)
      } catch (e) { finish((e as Error).message) }
    })()
    return () => finish()
  }, [])

  const leave = async () => {
    if (note.trim()) {
      try { await api(`/crm/leads/${leadId}/send`, 'POST', { channel: 'note', body: note }) } catch (e) { return setState((e as Error).message) }
    }
    close()
  }
  return (
    <div className="composer calling">
      <p role="status"><b>{kind === 'video' ? 'Video' : 'Voice'} call with {name}.</b> {state}</p>
      {!over && kind === 'video' && <div className="stagebox">{remote ? <Media stream={remote} className="them" /> : <div className="them wait">Waiting for {name}</div>}<Media stream={local} muted className="me" /></div>}
      {!over && kind === 'voice' && <Media stream={remote} className="hidden-audio" />}
      <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notes from this call. Only your team sees them." aria-label="Call notes" maxLength={2000} />
      <div className="actions">
        {live && <button aria-pressed={mute} onClick={() => { local?.getAudioTracks().forEach((t) => (t.enabled = mute)); setMute(!mute) }}>{mute ? 'Unmute' : 'Mute'}</button>}
        {over ? <button className="primary" onClick={() => void leave()}>{note.trim() ? 'Save note and close' : 'Close'}</button> : <button className="danger" onClick={() => hangUp.current()}><Icon name="call" />End call</button>}
      </div>
    </div>
  )
}
