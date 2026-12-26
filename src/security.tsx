import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api.ts'
import { State, useApi, when } from './ui.tsx'

interface Row { id: number; at: number; action: string; outcome: string; detail: string; ip: string; user: string | null; device: string | null; student: string | null }
const ACTION: Record<string, string> = {
  login: 'Signed in', logout: 'Signed out', open_crm: 'Opened EduCRM', device_register: 'Registered a device', device_change: 'Changed a device', network_add: 'Added a network', network_remove: 'Removed a network',
  view_student: 'Opened a student', view_list: 'Viewed a list', change_stage: 'Changed stage', set_follow_up: 'Set a next step', move_student: 'Moved a student', add_walkin: 'Added a walk-in', add_email: 'Added an email', add_note: 'Wrote a note',
  share_contact: 'Shared a contact in a message', try_copy: 'Tried to copy', try_print: 'Tried to print', manager_page: 'Opened a manager page', simulate_message: 'Demo message', gateway: 'Provider message',
  send_call: 'Called', send_whatsapp: 'Sent WhatsApp', send_sms: 'Sent SMS', send_email: 'Sent email', send_webchat: 'Replied on web chat', start_video: 'Started a video call', start_voice: 'Started a voice call',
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
      <div className="split">
        <section className="panel">
          <h2>Devices</h2>
          {data.devices.length === 0 && <p className="muted">No device yet.</p>}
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
          <h2>Office networks</h2>
          <ul className="plain">{data.networks.map((n: any) => <li key={n.id}><span><b>{n.label}</b><small className="mono">{n.cidr}</small></span><button onClick={() => void run(() => api('/crm/admin/networks/' + n.id, 'DELETE'))}>Remove</button></li>)}</ul>
          <form onSubmit={add} className="inline"><input name="label" placeholder="Branch name" aria-label="Branch name" required /><input name="cidr" placeholder="203.0.113.7" aria-label="Network address" required /><button>Add</button></form>
          <p className="muted small">You are on <span className="mono">{data.ip}</span></p>
        </section>
      </div>
      <Log />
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
    <section>
      <div className="head"><h2>Access log</h2><div className="chips"><button aria-pressed={!blocked} onClick={() => setBlocked(false)}>Everything</button><button aria-pressed={blocked} onClick={() => setBlocked(true)}>Blocked only</button><button onClick={() => void load()}>Refresh</button></div></div>
      <p className="muted sub">The database refuses to change or delete these entries.</p>
      {!rows ? <State error={error} /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>When</th><th>Who</th><th>What</th><th>Student</th><th>Device</th><th>Address</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} className={r.outcome}><td>{when(r.at)}</td><td>{r.user ?? 'Unknown'}</td><td>{r.outcome === 'blocked' && <span className="tag revoked">Blocked</span>} {ACTION[r.action] ?? r.action}{r.detail && <small>{r.detail}</small>}</td><td>{r.student}</td><td>{r.device ?? 'Not registered'}</td><td className="mono">{r.ip}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {more && <button onClick={() => void load(rows![rows!.length - 1].id)}>Show older</button>}
    </section>
  )
}
