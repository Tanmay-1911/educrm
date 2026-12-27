import { useCallback, useEffect, useState, type ReactNode, useRef } from 'react'
import { api } from './api.ts'

export const STAGES = ['new', 'contacted', 'counselled', 'applied', 'admitted', 'lost'] as const
export const COURSES = ['BBA', 'MBA', 'B.Tech CSE', 'BCA', 'B.Com', 'BA Design', 'Not decided']
export const CH: Record<string, string> = {
  call: 'Call', whatsapp: 'WhatsApp', sms: 'SMS', email: 'Email', webchat: 'Web chat', video: 'Video', walkin: 'Walk-in', website: 'Website form', note: 'Note', system: 'EduCRM',
}
const PATHS: Record<string, string> = {
  call: 'M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2Z',
  whatsapp: 'M4 20l1.4-4A8 8 0 1 1 8.5 19L4 20ZM9 9c0 3.5 2.5 6 6 6',
  sms: 'M4 5h16v11H9l-5 4V5Zm4 5.5h.01M12 10.5h.01M16 10.5h.01',
  email: 'M3 6h18v12H3V6Zm0 1 9 6 9-6',
  webchat: 'M3 5h18v12H3V5Zm6 16h6M12 17v4',
  website: 'M5 3h14v18H5V3Zm3 5h8M8 12h8M8 16h5',
  video: 'M3 7h12v10H3V7Zm12 4 6-3v8l-6-3',
  walkin: 'M12 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm0 0v7m0-5-4 3m4-3 4 3m-4 2-3 7m3-7 3 7',
  note: 'M5 4h14v11l-5 5H5V4Zm9 16v-5h5',
  webcall: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4',
  today: 'M4 6h16v14H4V6Zm0 4h16M8 3v4m8-4v4m-7 7 2 2 4-4',
  pipeline: 'M4 4h4v16H4V4Zm6 0h4v11h-4V4Zm6 0h4v7h-4V4Z',
  students: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6.5 9a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4m2 3.4a6.5 6.5 0 0 1 3.5 5.9',
  report: 'M4 20h16M7 20v-7m5 7V5m5 15v-10',
  security: 'M12 3l8 3v6c0 4.5-3.3 7.5-8 9-4.7-1.5-8-4.5-8-9V6l8-3Zm-3.5 9 2.5 2.5 4.5-4.5',
  plus: 'M12 5v14M5 12h14',
  down: 'm6 9 6 6 6-6',
  out: 'M14 4H5v16h9M10 12h11m-4-4 4 4-4 4',
  next: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
  key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm3-7 8-8m-3 3 3 3',
  computer: 'M3 4h18v12H3V4Zm5 16h8m-4-4v4',
  office: 'M4 21V8l8-5 8 5v13M9 21v-6h6v6',
  college: 'm2 9 10-5 10 5-10 5L2 9Zm4 2.5V16c3 3 9 3 12 0v-4.5',
  system: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v9H5v-9Z',
}
export const Icon = ({ name }: { name: string }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name] ?? PATHS.note} /></svg>
)
/** The frame of the pages before the app: what this place is on the left, the form on the right. */
export function Front({ brand, title, lead, points, foot, go, children }: { brand: ReactNode; title: string; lead?: string; points: { mark: ReactNode; text: string; more: string }[]; foot?: string; go?: { href: string; icon: string; text: string }; children: ReactNode }) {
  return (
    <div className="front">
      <aside>
        <div className="brand">{brand}</div>
        <div className="front-story">
          <p className="front-title">{title}</p>
          {lead && <p>{lead}</p>}
          <ul>{points.map((p) => <li key={p.text}><span className="front-mark">{p.mark}</span><span><b>{p.text}</b><small>{p.more}</small></span></li>)}</ul>
        </div>
        {foot && <p className="front-foot">{foot}</p>}
      </aside>
      <main>{children}</main>
      {go && <a className="front-go" href={go.href}><Icon name={go.icon} />{go.text}<Icon name="next" /></a>}
    </div>
  )
}
export const Stage = ({ s }: { s: string }) => <span className={'stage s-' + s}>{cap(s)}</span>
export const Avatar = ({ name }: { name: string }) => <span className="avatar" aria-hidden="true">{name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export function ago(t: number) {
  const m = Math.round((Date.now() - t) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min`
  if (m < 48 * 60) return `${Math.round(m / 60)} h`
  return `${Math.round(m / 1440)} days`
}
export const when = (t: number) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const day = (t: number) => new Date(t).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

/** Loads data, and optionally refreshes it quietly while the tab is visible. */
let lastInput = Date.now()
for (const e of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(e, () => { lastInput = Date.now() }, { passive: true })

/**
 * Loads a page and keeps it fresh. Every ten seconds it asks for a small counter, and loads again only when that has changed.
 * It rests while the tab is hidden or nobody has touched the computer for five minutes. This is what keeps EduCRM inside the free plan.
 * watch: '' for this person's list, or a student's id. gap: the shortest time between reloads, so that very long lists reload less often.
 */
export function useApi<T = any>(path: string | null, watch?: string, gap: (d: T) => number = () => 0) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const last = useRef<{ pulse?: string; at: number; gap: number }>({ at: 0, gap: 0 })
  const load = useCallback(async (quiet = false) => {
    if (!path) return
    try {
      const d = await api<T & { pulse?: string }>(quiet ? path + (path.includes('?') ? '&' : '?') + 'refresh=1' : path)
      last.current = { pulse: d.pulse, at: Date.now(), gap: gap(d) }
      setData(d)
      setError('')
    } catch (e) {
      if (!quiet) setError((e as Error).message)
    }
  }, [path])
  useEffect(() => { setData(null); void load() }, [load])
  useEffect(() => {
    if (watch === undefined || !path) return
    const check = async () => {
      const l = last.current
      if (document.hidden || Date.now() - lastInput > 300_000 || !l.at || Date.now() - l.at < l.gap) return
      try {
        const { pulse, list } = await api<{ pulse: string; list?: string }>('/crm/pulse' + (watch && '?lead=' + watch))
        if (list !== undefined) dispatchEvent(new CustomEvent('educrm-list', { detail: list }))
        if (pulse !== last.current.pulse) await load(true)
      } catch { /* the next check will try again */ }
    }
    const t = setInterval(check, 10_000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check) }
  }, [watch, load])
  return { data, error, reload: () => load(true) }
}
/** A full first page barely changes when more students join the queue behind it, so it reloads at most once a minute. */
export const whenFull = (shown: number) => (shown >= 20 ? 60_000 : 0)
export const byLength = (total: number) => total * 100

export const State = ({ error, children }: { error: string; children?: ReactNode }) =>
  error ? <p className="error" role="alert">{error}</p> : <p className="muted pad">{children ?? 'Loading…'}</p>

export interface Lead {
  id: string; name: string; phone: string | null; email: string | null; course: string; city: string; source: string; stage: string
  owner_id: string; owner: string; next_action: string | null; next_action_at: number | null; waiting_since: number | null
  created_at: number; consent_at: number | null; consent_by: string | null; why?: string
}
export interface User { id: string; name: string; role: 'counsellor' | 'lead' | 'manager' }

/** One line that says what this student needs next. */
/** Shown as "4 h" or more, which rounds from three and a half. */
export const LATE_MS = 3.5 * 3600_000
export function Need({ l, short }: { l: Lead; short?: boolean }) {
  if (l.waiting_since) return <span className={'need reply' + (Date.now() - l.waiting_since >= LATE_MS ? ' late' : '')}>Waiting {ago(l.waiting_since)}{!short && ' for a reply'}</span>
  if (l.next_action_at && !['admitted', 'lost'].includes(l.stage)) {
    const late = l.next_action_at < Date.now()
    return <span className={'need ' + (late ? 'late' : '')}>{l.next_action} · {late ? `${ago(l.next_action_at)} late` : day(l.next_action_at)}</span>
  }
  return l.stage === 'new' ? <span className="need fresh">{short ? 'Say hello' : 'New, not contacted yet'}</span> : <span className="need quiet">Nothing due</span>
}
