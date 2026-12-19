import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Empty, ErrorBanner, RunBadge } from '../components/ui'
import { api } from '../lib/api'
import { describeTrigger, relativeTime } from '../lib/format'
import { useApi } from '../lib/hooks'
import type { Job } from '../lib/types'
import { useOrg } from '../shell/OrgContext'
import { integrationTemplateId } from './integrationTemplates'
import { PLAN_BUILD_SHIP_TEMPLATE } from './jobForm'

const TEMPLATES = [
  { id: PLAN_BUILD_SHIP_TEMPLATE, name: 'Plan, build, ship', what: 'A read-only plan step picks who builds, then an agent builds and opens a PR.' },
  { id: integrationTemplateId('jira'), name: 'Jira bugs to Slack', what: 'Reads the issues a JQL query matches and posts them to a channel every weekday.' },
  { id: integrationTemplateId('github'), name: 'GitHub bugs to Slack', what: 'Reads a repository’s open issues and posts them to a channel every weekday.' },
  { id: integrationTemplateId('slack'), name: 'Health check with a Slack alert', what: 'Checks a URL every 15 minutes and tells a channel when it fails.' },
]

export function JobsPage() {
  const org = useOrg()
  const navigate = useNavigate()
  const jobs = useApi<{ jobs: Job[] }>(org.api('/jobs'))
  const [error, setError] = useState<string | null>(null)

  async function runNow(job: Job) {
    setError(null)
    try {
      const { run } = await api<{ run: { number: number } }>(org.api(`/jobs/${job.id}/run`), { method: 'POST' })
      navigate(org.path(`/runs/${run.number}`))
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Jobs</h1>
        {org.can('member') && (
          <div className="inline">
            <Link className="btn primary" to={org.path('/jobs/new')}>
              New job
            </Link>
            <details style={{ position: 'relative' }}>
              <summary className="btn">New from template</summary>
              <div className="card" role="menu" style={{ position: 'absolute', right: 0, marginTop: 4, zIndex: 10, width: 'min(300px, calc(100vw - 32px))', padding: 6 }}>
                {TEMPLATES.map((t) => (
                  <Link key={t.id} role="menuitem" className="btn" style={{ width: '100%', justifyContent: 'flex-start', flexDirection: 'column', alignItems: 'flex-start', height: 'auto', padding: '8px 10px', border: 0, whiteSpace: 'normal', textAlign: 'left' }} to={org.path(`/jobs/new?template=${t.id}`)}>
                    <span>{t.name}</span>
                    <span className="hint">{t.what}</span>
                  </Link>
                ))}
              </div>
            </details>
          </div>
        )}
      </div>
      <p className="lead">A job is a trigger plus steps. Steps run in order: actions (HTTP, SSH, IMAP), coding agents, and approvals that wait for a person.</p>
      <ErrorBanner error={jobs.error ?? error} />
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>JOB</th>
              <th>STEPS</th>
              <th>TRIGGER</th>
              <th>LAST RUN</th>
              <th>NEXT</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {jobs.data?.jobs.map((j) => (
              <tr key={j.id}>
                <td>
                  <Link to={org.path(`/jobs/${j.id}`)} style={{ fontWeight: 500 }}>
                    {j.name}
                  </Link>
                  {!j.enabled && <span className="badge" style={{ marginLeft: 8 }}>disabled</span>}
                </td>
                <td className="mono muted" style={{ fontSize: 12 }}>
                  {j.steps.map((s) => s.kind).join(' → ')}
                </td>
                <td className="mono" style={{ fontSize: 12 }}>
                  {describeTrigger(j.trigger)}
                </td>
                <td>
                  {j.lastRun ? (
                    <Link to={org.path(`/runs/${j.lastRun.number}`)} style={{ textDecoration: 'none' }}>
                      <RunBadge status={j.lastRun.status} /> <span className="meta">#{j.lastRun.number}</span>
                    </Link>
                  ) : (
                    <span className="muted">never</span>
                  )}
                </td>
                <td className="mono muted" style={{ fontSize: 12 }}>
                  {j.nextRunAt ? relativeTime(j.nextRunAt) : '—'}
                </td>
                <td style={{ textAlign: 'right' }}>
                  {org.can('member') && (
                    <button type="button" className="btn small" onClick={() => runNow(j)}>
                      Run now
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {jobs.data && jobs.data.jobs.length === 0 && <Empty>No jobs yet.</Empty>}
      </div>
    </>
  )
}
