import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api.ts'
import { Icon, State, useApi, when } from './ui.tsx'

interface Row { id: number; at: number; action: string; outcome: string; detail: string; ip: string; user: string | null; device: string | null; student: string | null }
const ACTION: Record<string, string> = {
  login: 'Signed in', logout: 'Signed out', open_crm: 'Opened EduCRM', device_register: 'Registered a device', device_change: 'Changed a device', network_add: 'Added a network', network_remove: 'Removed a network',
  view_student: 'Opened a student', view_list: 'Viewed a list', change_stage: 'Changed stage', set_follow_up: 'Set a next step', move_student: 'Moved a student', add_walkin: 'Added a walk-in', add_email: 'Added an email', add_note: 'Wrote a note',
  share_contact: 'Shared a contact in a message', try_copy: 'Tried to copy', try_print: 'Tried to print', manager_page: 'Opened a manager page', simulate_message: 'Demo message', gateway: 'Provider message',
  send_call: 'Called', send_whatsapp: 'Sent WhatsApp', send_sms: 'Sent SMS', send_email: 'Sent email', send_webchat: 'Replied on web chat', start_video: 'Started a video call', start_voice: 'Started a voice call',
}

const TRIED: Record<string, string> = {
  login: 'could not sign in', open_crm: 'tried to open EduCRM', view_student: 'tried to open a student', manager_page: 'tried to open a manager page',
  device_register: 'could not register a device', add_email: 'could not add an email', share_contact: 'tried to share a contact in a message',
  send_call: 'could not call', send_whatsapp: 'could not send WhatsApp', send_sms: 'could not send SMS', send_email: 'could not send email', send_webchat: 'could not reply on web chat',
}
/** Reads as a sentence after the person's name, or on its own when nobody was signed in. */
const says = (r: Row) => {
  const t = (r.outcome === 'blocked' && TRIED[r.action]) || ACTION[r.action] || r.action
  return (r.user ? t[0].toLowerCase() : t[0].toUpperCase()) + t.slice(1)
}

export function Security() {
  const { data, error, reload } = useApi<any>('/crm/admin/security')
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void reload() }, 60_000); return () => clearInterval(t) }, [])
  const [fail, setFail] = useState('')
  if (!data) return <State error={error} />
  const run = async (f: () => Promise<unknown>) => { try { await f(); setFail('') } catch (e) { setFail((e as Error).message) } await reload() }
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    void run(async () => { await api('/crm/admin/networks', 'POST', Object.fromEntries(new FormData(form))); form.reset() })
  }
  return (
    <>
      <h1>Security</h1>
      <p className="muted sub">{data.blocked} blocked {data.blocked === 1 ? 'attempt' : 'attempts'} in the last 24 hours. Nobody can export student data, managers included.</p>
      {fail && <p className="error" role="alert">{fail}</p>}
      <div className="guard">
        <Log />
        <div className="side">
          <section className="panel scroll">
            <h2>Devices <span className="count">{data.devices.length}</span></h2>
            <ul className="plain">{data.devices.map((d: any) => (
              <li key={d.id}>
                <span><b>{d.label}</b><small>{d.user} · {d.status === 'pending' ? 'asked' : 'added'} {when(d.created_at)}{d.approved_by && ` · ${d.approved_by}`}</small></span>
                <span className={'tag ' + d.status}>{d.id === data.mine ? 'This device' : d.status === 'pending' ? 'Waiting' : d.status === 'approved' ? 'Allowed' : 'Blocked'}</span>
                {d.id !== data.mine && d.status !== 'approved' && <button onClick={() => void run(() => api('/crm/admin/devices/' + d.id, 'POST', { status: 'approved' }))}>Allow</button>}
                {d.id !== data.mine && d.status !== 'revoked' && <button onClick={() => void run(() => api('/crm/admin/devices/' + d.id, 'POST', { status: 'revoked' }))}>Block</button>}
              </li>
            ))}</ul>
          </section>
          <section className="panel">
            <h2>Office networks <span className="count">{data.networks.length}</span></h2>
            <ul className="plain">{data.networks.map((n: any) => <li key={n.id}><span><b>{n.label}</b><small className="mono">{n.cidr}</small></span><button onClick={() => void run(() => api('/crm/admin/networks/' + n.id, 'DELETE'))}>Remove</button></li>)}</ul>
            <details>
              <summary><Icon name="plus" />Add an office</summary>
              <form onSubmit={add} className="inline"><input name="label" placeholder="Branch name" aria-label="Branch name" required /><input name="cidr" placeholder="203.0.113.7" aria-label="Network address" required /><button>Add</button></form>
              <p className="muted small">You are on <span className="mono">{data.ip}</span></p>
            </details>
          </section>
        </div>
      </div>
    </>
  )
}

function Log() {
  const [blocked, setBlocked] = useState(false)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const load = async (before?: number) => {
    try {
      const r = await api<{ rows: Row[] }>(`/crm/admin/log?blocked=${blocked ? 1 : 0}${before ? `&before=${before}` : ''}`)
      setRows((old) => (before && old ? [...old, ...r.rows] : r.rows))
      setMore(r.rows.length === 40)
      setError('')
    } catch (e) { setError((e as Error).message) }
  }
  useEffect(() => { void load() }, [blocked])
  return (
    <section className="panel log">
      <div className="head">
        <h2>Access log<small>Nobody can change or delete these entries.</small></h2>
        <div className="stages" role="group" aria-label="Show"><button aria-pressed={!blocked} onClick={() => setBlocked(false)}>Everything</button><button aria-pressed={blocked} onClick={() => setBlocked(true)}>Blocked only</button></div>
        <button onClick={() => void load()}>Refresh</button>
      </div>
      <div className="scroll">
        {!rows ? <State error={error} /> : rows.length === 0 ? <p className="muted">Nothing was blocked.</p> : rows.map((r) => (
          <details key={r.id}>
            <summary>
              <time>{when(r.at)}</time>
              <span>{r.user && <b>{r.user}</b>} {says(r)}<small>{[r.student, r.detail].filter(Boolean).join(' · ')}</small></span>
              {r.outcome === 'blocked' && <span className="tag revoked">Blocked</span>}<Icon name="down" />
            </summary>
            <p className="muted small">Device: {r.device ?? 'not registered'} · Address: <span className="mono">{r.ip}</span></p>
          </details>
        ))}
        {more && <button onClick={() => void load(rows![rows!.length - 1].id)}>Show older</button>}
      </div>
    </section>
  )
}
