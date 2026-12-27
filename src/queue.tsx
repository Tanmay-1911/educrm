import { useEffect, useRef } from 'react'
import { ago, Avatar, Icon, State, useApi, whenFull, type Lead } from './ui.tsx'

export interface Item extends Lead { preview?: string; via?: string }
/** Shown as "4 h" or more, which rounds from three and a half. */
export const LATE_MS = 3.5 * 3600_000
/** How many the server found in each group. It looks for at most 20. */
export type Found = Record<string, number>
export const tally = (n = 0) => (n >= 20 ? '20+' : n)
const NAMES: Record<string, string> = { today: 'Today', pipeline: 'Pipeline' }
export const Back = ({ from, className = '' }: { from: string; className?: string }) =>
  <a className={'back ' + className} href={'#/' + from}><Icon name="back" />Back to {NAMES[from] ?? 'Students'}</a>

/** Who needs this person next. It stays beside the open student, so the next one is a click away. */
export function Queue({ active, from }: { active: string; from: string }) {
  const { data, error, reload } = useApi<{ leads: Item[]; found: Found; pulse: string }>('/crm/today?preview=1')
  const at = useRef(0)
  useEffect(() => { at.current = Date.now() }, [data])
  // The open student's own check also says when this list has changed, so the list never has to ask.
  useEffect(() => {
    const on = (e: Event) => { 
      const now = (e as CustomEvent<string>).detail
      if (data && now !== data.pulse && (now === 'now' || Date.now() - at.current >= whenFull(data.leads.length))) void reload()
    }
    addEventListener('educrm-list', on)
    return () => removeEventListener('educrm-list', on)
  }, [data])
  const groups = [['reply', 'Waiting for you'], ['follow', 'Follow up today'], ['new', 'Say hello']]
  return (
    <aside className="queue" aria-label="Students who need you">
      <Back from={from} />
      {!data ? <State error={error} /> : !data.leads.length && <p className="muted">Nobody is waiting.</p>}
      {data && groups.map(([k, title]) => {
        const list = data.leads.filter((l) => l.why === k)
        return list.length > 0 && (
          <section key={k}>
            <h2>{title} <span className="count">{tally(data.found[k])}</span></h2>
            {list.map((l) => {
              const late = !!l.waiting_since && Date.now() - l.waiting_since >= LATE_MS
              return (
                <a key={l.id} className={`qi ${late ? 'late' : ''} ${l.via ? 'c-' + l.via : ''}`} href={'#/student/' + l.id} aria-current={l.id === active ? 'page' : undefined}>
                  <Avatar name={l.name} />
                  <span className="qi-text"><b>{l.name}</b><small>{l.preview ?? (k === 'follow' ? l.next_action : l.course)}</small></span>
                  {l.waiting_since && <span className="qi-time"><span className="sr">Waiting </span>{ago(l.waiting_since)}{l.via && <i><Icon name={l.via} /></i>}</span>}
                </a>
              )
            })}
          </section>
        )
      })}
    </aside>
  )
}
