// Create or edit a job: trigger plus an ordered list of steps.

import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ErrorBanner, Field, Icon, Modal } from '../components/ui'
import { GuidePanel } from '../guides/Guide'
import { getGuide } from '../guides/guides'
import { ACTION_GROUPS } from '../lib/actions'
import { api } from '../lib/api'
import { useApi } from '../lib/hooks'
import type { BacklogSource, Environment, Host, Integration, Job, PolicyDecision, StepKind } from '../lib/types'
import { useOrg } from '../shell/OrgContext'
import { IntegrationActionFields, IntegrationNotice, ItemsOutputHint } from './IntegrationActionFields'
import { integrationTemplate } from './integrationTemplates'
import {
  ALERT_HOST,
  PLAN_BUILD_SHIP_TEMPLATE,
  POOL_HOST,
  earlierFactorySteps,
  emptyJob,
  emptyReturnField,
  emptyStep,
  fromJob,
  planBuildShipTemplate,
  poolMatch,
  poolTags,
  runOnOptions,
  toPayload,
  type JobForm,
  type ReturnFieldForm,
  type StepForm,
} from './jobForm'

/** The form a new job starts with: a template's (`?template=`), or a blank one. */
function startingForm(template: string | null): JobForm {
  return template === PLAN_BUILD_SHIP_TEMPLATE ? planBuildShipTemplate() : integrationTemplate(template) ?? emptyJob()
}

export function JobEditorPage() {
  const org = useOrg()
  const navigate = useNavigate()
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const isNew = !id || id === 'new'
  const existing = useApi<{ job: Job }>(isNew ? null : org.api(`/jobs/${id}`))
  const hosts = useApi<{ hosts: Host[] }>(org.api('/hosts'))
  const environments = useApi<{ environments: Environment[] }>(org.api('/environments'))
  const backlogSources = useApi<{ sources: BacklogSource[] }>(org.api('/backlog/sources'))
  const [form, setForm] = useState<JobForm>(() => startingForm(isNew ? searchParams.get('template') : null))
  const integrations = useApi<{ integrations: Integration[] }>(org.api('/integrations'))
  const [guideId, setGuideId] = useState<string | null>(null)
  const guide = guideId ? getGuide(guideId) : undefined
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [secret, setSecret] = useState<{ secret: string; url: string; jobId: string } | null>(null)
  const readOnly = !org.can('member')
  const decisions = usePolicyPreview(org.api('/policy/evaluate'), form)

  useEffect(() => {
    if (existing.data) setForm(fromJob(existing.data.job))
  }, [existing.data])

  // "Connect Jira" opens a new tab; see what changed when the person comes back.
  const reloadIntegrations = integrations.reload
  useEffect(() => {
    const recheck = () => void reloadIntegrations()
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [reloadIntegrations])

  const set = (patch: Partial<JobForm>) => setForm((f) => ({ ...f, ...patch }))
  const setStep = (key: string, patch: Partial<StepForm>) => setForm((f) => ({ ...f, steps: f.steps.map((s) => (s.key === key ? { ...s, ...patch } : s)) }))
  const move = (i: number, by: -1 | 1) =>
    setForm((f) => {
      const steps = [...f.steps]
      const j = i + by
      if (j < 0 || j >= steps.length) return f
      ;[steps[i], steps[j]] = [steps[j]!, steps[i]!]
      return { ...f, steps }
    })

  async function save(e: FormEvent) {
    e.preventDefault()
    const result = toPayload(form)
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    setSaving(true)
    setErrors([])
    try {
      const res = isNew
        ? await api<{ job: Job; webhookSecret?: string }>(org.api('/jobs'), { body: result.payload })
        : await api<{ job: Job; webhookSecret?: string }>(org.api(`/jobs/${id}`), { method: 'PUT', body: result.payload })
      if (res.webhookSecret) setSecret({ secret: res.webhookSecret, url: res.job.webhookUrl ?? '', jobId: res.job.id })
      else navigate(org.path(`/jobs/${res.job.id}`), { replace: true })
      if (!isNew) await existing.reload()
    } catch (err) {
      setErrors([(err as Error).message])
    } finally {
      setSaving(false)
    }
  }

  async function runNow() {
    const { run } = await api<{ run: { number: number } }>(org.api(`/jobs/${id}/run`), { method: 'POST' })
    navigate(org.path(`/runs/${run.number}`))
  }
  async function archive() {
    if (!window.confirm('Archive this job? Its run history stays until it expires.')) return
    await api(org.api(`/jobs/${id}`), { method: 'DELETE' })
    navigate(org.path('/jobs'))
  }
  async function rotate() {
    const res = await api<{ job: Job; webhookSecret?: string }>(org.api(`/jobs/${id}`), { method: 'PUT', body: { rotateWebhookSecret: true } })
    if (res.webhookSecret) setSecret({ secret: res.webhookSecret, url: res.job.webhookUrl ?? '', jobId: res.job.id })
  }

  if (existing.error) return <ErrorBanner error={existing.error} />
  const job = existing.data?.job
  return (
    <form className="stack" style={{ gap: 20 }} onSubmit={save}>
      <div className="meta">
        <Link to={org.path('/jobs')}>Jobs</Link> / {isNew ? 'new' : job?.name ?? '…'}
      </div>
      <div className="page-head">
        <h1 className="page-title">{isNew ? 'New job' : job?.name ?? 'Job'}</h1>
        {!isNew && (
          <div className="inline">
            <Link className="btn" to={org.path(`/runs?jobId=${id}`)}>
              Runs
            </Link>
            {!readOnly && (
              <>
                <button type="button" className="btn" onClick={runNow}>
                  <Icon name="play" size={14} /> Run now
                </button>
                <button type="button" className="btn danger" onClick={archive}>
                  Archive
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
        <div className="card">
          <div className="row">
            <Field label="Name">{(fid) => <input id={fid} className="input" value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={120} required />}</Field>
            <Field label="Enabled" hint="Disabled jobs only run when started by hand.">
              {(fid) => (
                <select id={fid} className="select" value={form.enabled ? 'yes' : 'no'} onChange={(e) => set({ enabled: e.target.value === 'yes' })}>
                  <option value="yes">Enabled</option>
                  <option value="no">Disabled</option>
                </select>
              )}
            </Field>
          </div>
          <Field label="Description">{(fid) => <textarea id={fid} className="textarea" rows={2} value={form.description} onChange={(e) => set({ description: e.target.value })} />}</Field>
        </div>

        <div className="card">
          <h3>Trigger</h3>
          <div className="segmented" role="group" aria-label="Trigger" style={{ alignSelf: 'flex-start' }}>
            {(['manual', 'cron', 'webhook', 'alert'] as const).map((k) => (
              <button key={k} type="button" aria-pressed={form.triggerKind === k} onClick={() => set({ triggerKind: k })}>
                {k === 'manual' ? 'Manual' : k === 'cron' ? 'Schedule' : k === 'webhook' ? 'Webhook' : 'Alert'}
              </button>
            ))}
          </div>
          {form.triggerKind === 'alert' && (
            <>
              <p className="muted" style={{ margin: 0 }}>
                Runs once when an incident opens for a matching alert (repeats of an open incident don&apos;t start new runs). Blank fields match any alert. Alerts come in through{' '}
                <Link to={org.path('/settings/alerts')}>Settings → Alerts</Link>.
              </p>
              <div className="row">
                <Field label="Alert names" hint='Comma separated; "Disk*" matches a prefix.'>
                  {(fid) => <input id={fid} className="input mono" value={form.alertNames} placeholder="DiskFull, HighLoad*" onChange={(e) => set({ alertNames: e.target.value })} />}
                </Field>
                <div className="field">
                  <span className="field-label">Severities</span>
                  <div className="inline" role="group" aria-label="Severities">
                    {['critical', 'warning', 'info'].map((sv) => (
                      <label key={sv} className="inline" style={{ gap: 6 }}>
                        <input
                          type="checkbox"
                          checked={form.alertSeverities.includes(sv)}
                          onChange={(e) => set({ alertSeverities: e.target.checked ? [...form.alertSeverities, sv] : form.alertSeverities.filter((x) => x !== sv) })}
                        />
                        {sv}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <Field label="Labels" hint="One name=value per line; values ending in * match a prefix.">
                {(fid) => <textarea id={fid} className="textarea mono" rows={2} value={form.alertLabels} placeholder="team=web" onChange={(e) => set({ alertLabels: e.target.value })} />}
              </Field>
              <span className="hint">
                In steps, use <span className="mono">{'{{alert.labels.instance}}'}</span>, <span className="mono">{'{{alert.annotations.summary}}'}</span>,{' '}
                <span className="mono">{'{{incident.number}}'}</span> or an earlier step&apos;s <span className="mono">{'{{steps.<id>.stdout}}'}</span>. In commands, values are passed safely as variables: don&apos;t put quotes around them.
              </span>
            </>
          )}
          {form.triggerKind === 'cron' && (
            <>
              <div className="row">
                <Field label="Cron expression" hint="minute hour day month weekday — e.g. 0 */6 * * * is every 6 hours">
                  {(fid) => <input id={fid} className="input mono" value={form.cronExpr} onChange={(e) => set({ cronExpr: e.target.value })} />}
                </Field>
                <Field label="Time zone">{(fid) => <input id={fid} className="input" value={form.cronTz} onChange={(e) => set({ cronTz: e.target.value })} />}</Field>
              </div>
              <label className="inline" style={{ gap: 8 }}>
                <input type="checkbox" checked={form.backlogEnabled} onChange={(e) => set({ backlogEnabled: e.target.checked })} />
                Run once per backlog item
              </label>
              {form.backlogEnabled && (
                <>
                  <p className="muted" style={{ margin: 0 }}>
                    Each time this job is due, it takes ready backlog items (up to the limit below) and starts one run per item. With no ready items, nothing runs. Blocked items wait until someone sets them ready.
                  </p>
                  <div className="row">
                    <div className="field">
                      <span className="field-label">Sources</span>
                      <select
                        multiple
                        className="select"
                        style={{ minHeight: 90 }}
                        value={form.backlogSourceIds}
                        onChange={(e) => set({ backlogSourceIds: Array.from(e.target.selectedOptions).map((o) => o.value) })}
                      >
                        {(backlogSources.data?.sources ?? []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <span className="hint">Blank matches items from any source.</span>
                    </div>
                    <Field label="Labels" hint="Comma separated; blank matches any label.">
                      {(fid) => <input id={fid} className="input" value={form.backlogLabels} onChange={(e) => set({ backlogLabels: e.target.value })} />}
                    </Field>
                    <Field label="Up to N per run">
                      {(fid) => <input id={fid} className="input" inputMode="numeric" value={form.backlogMaxPerFire} onChange={(e) => set({ backlogMaxPerFire: e.target.value })} />}
                    </Field>
                  </div>
                </>
              )}
            </>
          )}
          {form.triggerKind === 'webhook' && (
            <p className="muted" style={{ margin: 0 }}>
              {job?.webhookUrl ? (
                <>
                  POST to <span className="mono">{window.location.origin + job.webhookUrl}</span> with <span className="mono">Authorization: Bearer &lt;secret&gt;</span> or an
                  <span className="mono"> X-Routini-Signature</span> HMAC.{' '}
                  {!readOnly && (
                    <button type="button" className="btn small" onClick={rotate}>
                      Rotate secret
                    </button>
                  )}
                </>
              ) : (
                'A URL and secret are created when you save.'
              )}
            </p>
          )}
          {job?.nextRunAt && <span className="meta">next run {new Date(job.nextRunAt).toLocaleString()}</span>}
        </div>

        <div className="section">
          <h2 className="section-title">Steps</h2>
          {form.steps.map((s, i) => (
            <StepEditor
              key={s.key}
              index={i}
              step={s}
              hosts={hosts.data?.hosts ?? []}
              alertTrigger={form.triggerKind === 'alert'}
              environments={environments.data?.environments ?? []}
              earlierFactorySteps={earlierFactorySteps(form.steps, i)}
              decision={decisions.get(s.id.trim() || `step-${i + 1}`)}
              integrations={integrations.data?.integrations ?? null}
              onGuide={setGuideId}
              count={form.steps.length}
              onChange={(p) => setStep(s.key, p)}
              onMove={(by) => move(i, by)}
              onRemove={() => setForm((f) => ({ ...f, steps: f.steps.filter((x) => x.key !== s.key) }))}
            />
          ))}
          {!readOnly && (
            <div className="inline">
              {(['action', 'agent', 'approval'] as StepKind[]).map((k) => (
                <button key={k} type="button" className="btn" onClick={() => setForm((f) => ({ ...f, steps: [...f.steps, emptyStep(k, f.steps.length)] }))}>
                  <Icon name="plus" size={14} /> {k === 'action' ? 'Action' : k === 'agent' ? 'Agent' : 'Approval'}
                </button>
              ))}
            </div>
          )}
        </div>
      </fieldset>

      {errors.length > 0 && (
        <div className="banner" role="alert">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {!readOnly && (
        <div className="inline">
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Saving…' : isNew ? 'Create job' : 'Save changes'}
          </button>
          <Link className="btn" to={org.path('/jobs')}>
            Cancel
          </Link>
        </div>
      )}

      {secret && (
        <Modal
          title="Webhook secret"
          onClose={() => {
            setSecret(null)
            navigate(org.path(`/jobs/${secret.jobId}`), { replace: true })
          }}
        >
          <p className="lead">Copy this now — it will not be shown again.</p>
          <pre className="code">{secret.secret}</pre>
          <span className="muted">URL</span>
          <pre className="code">{window.location.origin + secret.url}</pre>
          <pre className="code">{`curl -X POST -H 'Authorization: Bearer ${secret.secret}' -H 'Content-Type: application/json' -d '{}' ${window.location.origin}${secret.url}`}</pre>
        </Modal>
      )}
      {guide && <GuidePanel key={guide.id} guide={guide} onClose={() => setGuideId(null)} />}
    </form>
  )
}

function StepEditor(props: {
  index: number
  step: StepForm
  hosts: Host[]
  /** The job is alert-triggered, so command and agent steps may target the alert's host. */
  alertTrigger: boolean
  environments: Environment[]
  /** Earlier factory action steps this step could pull a result from ("Starts from"). */
  earlierFactorySteps: Array<{ id: string; name: string }>
  decision?: PolicyDecision
  /** Null until loaded. */
  integrations: Integration[] | null
  /** Opens an integration's setup guide. */
  onGuide: (id: string) => void
  count: number
  onChange: (p: Partial<StepForm>) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
}) {
  const { step: s, onChange: set, index } = props
  const org = useOrg()
  const stepId = s.id.trim() || `step-${index + 1}`
  return (
    <div className="card">
      <div className="inline" style={{ justifyContent: 'space-between' }}>
        <span className="inline" style={{ gap: 8 }}>
          <span className="meta">
            {index + 1} · {s.kind.toUpperCase()}
          </span>
          <PolicyBadge decision={props.decision} />
        </span>
        <div className="inline">
          <button type="button" className="btn small" aria-label="Move step up" disabled={index === 0} onClick={() => props.onMove(-1)}>
            ↑
          </button>
          <button type="button" className="btn small" aria-label="Move step down" disabled={index === props.count - 1} onClick={() => props.onMove(1)}>
            ↓
          </button>
          <button type="button" className="btn small danger" aria-label={`Remove step ${index + 1}`} onClick={props.onRemove}>
            <Icon name="trash" size={14} />
          </button>
        </div>
      </div>
      <div className="row">
        <Field label="Step name">{(id) => <input id={id} className="input" value={s.name} onChange={(e) => set({ name: e.target.value })} />}</Field>
        <Field label="Runs when" hint="Relative to the last step that ran.">
          {(id) => (
            <select id={id} className="select" value={s.when} onChange={(e) => set({ when: e.target.value as StepForm['when'] })}>
              <option value="on_success">previous succeeded</option>
              <option value="on_failure">previous failed</option>
              <option value="always">always</option>
            </select>
          )}
        </Field>
        <Field label="Stage" hint="On a backlog run, moves the item to this state when the step starts.">
          {(id) => (
            <select id={id} className="select" value={s.stage} onChange={(e) => set({ stage: e.target.value as StepForm['stage'] })}>
              <option value="">No change</option>
              <option value="planning">Planning</option>
              <option value="building">Building</option>
              <option value="finishing">Finishing</option>
            </select>
          )}
        </Field>
      </div>

      {s.kind === 'action' && (
        <>
          <Field label="What it does">
            {(id) => (
              <select id={id} className="select" style={{ maxWidth: 320 }} value={s.actionType} onChange={(e) => set({ actionType: e.target.value as StepForm['actionType'] })}>
                {ACTION_GROUPS.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.actions.map((a) => (
                      <option key={a.type} value={a.type}>
                        {a.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}
          </Field>
          <IntegrationNotice actionType={s.actionType} integrations={props.integrations} integrationsHref={org.path('/integrations')} canConnect={org.can('admin')} onGuide={props.onGuide} />
          <IntegrationActionFields step={s} set={set} stepId={stepId} />
          {s.actionType === 'http' && (
            <>
              <div className="row">
                <Field label="URL">{(id) => <input id={id} className="input" value={s.url} placeholder="https://api.example.com/health" onChange={(e) => set({ url: e.target.value })} />}</Field>
                <Field label="Method">
                  {(id) => (
                    <select id={id} className="select" value={s.method} onChange={(e) => set({ method: e.target.value })}>
                      {['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Expected status">{(id) => <input id={id} className="input" inputMode="numeric" placeholder="200" value={s.expectStatus} onChange={(e) => set({ expectStatus: e.target.value })} />}</Field>
              </div>
              <div className="row">
                <Field label="Headers (JSON)" hint={'A stored credential: "Authorization": "Bearer {{credentials.<key>}}". It is filled in when the step runs and hidden from the timeline.'}>{(id) => <textarea id={id} className="textarea mono" rows={2} value={s.headersJson} onChange={(e) => set({ headersJson: e.target.value })} />}</Field>
                <Field label="Body">{(id) => <textarea id={id} className="textarea mono" rows={2} value={s.body} onChange={(e) => set({ body: e.target.value })} />}</Field>
              </div>
            </>
          )}
          {s.actionType === 'ssh' && (
            <div className="row">
              <Field label="Host" hint={props.hosts.length === 0 && !props.alertTrigger ? 'Add servers in Fleet.' : s.hostId === ALERT_HOST ? 'The fleet host named by the alert (instance, host or hostname label).' : undefined}>
                {(id) => (
                  <select id={id} className="select" value={s.hostId} onChange={(e) => set({ hostId: e.target.value })}>
                    <option value="">Choose a host…</option>
                    {(props.alertTrigger || s.hostId === ALERT_HOST) && <option value={ALERT_HOST}>The alert&apos;s host</option>}
                    {props.hosts.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.transport === 'runner' ? 'runner' : h.address})
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Command" hint="Runs in a shell on the host (over SSH or the runner); pipes and && work.">
                {(id) => <input id={id} className="input mono" value={s.command} placeholder="df -h / | tail -1" onChange={(e) => set({ command: e.target.value })} />}
              </Field>
            </div>
          )}
          {s.actionType === 'factory' && (
            <>
              <Field label="Operation">
                {(id) => (
                  <select id={id} className="select" style={{ maxWidth: 280 }} value={s.factoryOperation} onChange={(e) => set({ factoryOperation: e.target.value as StepForm['factoryOperation'] })}>
                    <option value="orchestrate">Orchestration</option>
                    <option value="task">Single task</option>
                    <option value="prd">PRD</option>
                    <option value="from-step">Decided by an earlier step</option>
                  </select>
                )}
              </Field>
              {s.factoryOperation === 'prd' ? (
                <Field label="PRD id" hint="Runs every task in the PRD; the step waits for the orchestration to finish.">
                  {(id) => <input id={id} className="input mono" value={s.factoryPrdId} onChange={(e) => set({ factoryPrdId: e.target.value })} />}
                </Field>
              ) : (
                <>
                  {s.factoryOperation === 'from-step' && (
                    <Field label="Earlier step" hint="The step's value must be factory-task or factory-orchestration. Never a PRD.">
                      {(id) => (
                        <input id={id} className="input mono" placeholder="steps.plan.out.builder" value={s.factoryOperationFrom} onChange={(e) => set({ factoryOperationFrom: e.target.value })} />
                      )}
                    </Field>
                  )}
                  <Field label="What should Factory build?">
                    {(id) => <textarea id={id} className="textarea" rows={3} value={s.factoryRequest} onChange={(e) => set({ factoryRequest: e.target.value })} />}
                  </Field>
                  <div className="row">
                    <Field label="Project id">{(id) => <input id={id} className="input mono" value={s.factoryProjectId} onChange={(e) => set({ factoryProjectId: e.target.value })} />}</Field>
                    <Field label="Expected repository" hint="The Factory project's origin must be this repo, or the step fails before dispatch.">
                      {(id) => <input id={id} className="input" placeholder="https://github.com/acme/app" value={s.factoryRepoUrl} onChange={(e) => set({ factoryRepoUrl: e.target.value })} />}
                    </Field>
                    {s.factoryOperation === 'task' && (
                      <Field label="Max retries">
                        {(id) => (
                          <select id={id} className="select" value={s.factoryMaxRetries || '0'} onChange={(e) => set({ factoryMaxRetries: e.target.value })}>
                            {[0, 1, 2, 3, 4, 5].map((n) => (
                              <option key={n} value={String(n)}>
                                {n}
                              </option>
                            ))}
                          </select>
                        )}
                      </Field>
                    )}
                  </div>
                  <div className="row">
                    <Field label="Runtime">
                      {(id) => (
                        <select id={id} className="select" value={s.factoryRuntime} onChange={(e) => set({ factoryRuntime: e.target.value as StepForm['factoryRuntime'] })}>
                          <option value="claude-code">Claude Code</option>
                          <option value="omnimancer">Omnimancer</option>
                        </select>
                      )}
                    </Field>
                    {s.factoryRuntime === 'omnimancer' && (
                      <>
                        <Field label="Provider">{(id) => <input id={id} className="input mono" placeholder="openrouter" value={s.factoryProvider} onChange={(e) => set({ factoryProvider: e.target.value })} />}</Field>
                        <Field label="Model">{(id) => <input id={id} className="input mono" placeholder="anthropic/claude-opus-5" value={s.factoryModel} onChange={(e) => set({ factoryModel: e.target.value })} />}</Field>
                      </>
                    )}
                  </div>
                  {s.factoryOperation === 'orchestrate' && (
                    <label className="inline" style={{ gap: 6 }}>
                      <input type="checkbox" checked={s.factoryCreatePr} onChange={(e) => set({ factoryCreatePr: e.target.checked })} />
                      Open a pull request when the orchestration finishes
                    </label>
                  )}
                </>
              )}
              <span className="hint">If Routini stops waiting (timeout or cancel), the orchestration keeps running in Factory.</span>
            </>
          )}
          {s.actionType === 'imap' && (
            <div className="row">
              <Field label="IMAP host">{(id) => <input id={id} className="input" value={s.imapHost} onChange={(e) => set({ imapHost: e.target.value })} />}</Field>
              <Field label="Username">{(id) => <input id={id} className="input" value={s.imapUser} onChange={(e) => set({ imapUser: e.target.value })} />}</Field>
              <Field label="Password credential" hint="Key from Settings → Credentials.">
                {(id) => <input id={id} className="input mono" value={s.imapCredential} onChange={(e) => set({ imapCredential: e.target.value })} />}
              </Field>
              <Field label="Search">
                {(id) => (
                  <select id={id} className="select" value={s.search || 'UNSEEN'} onChange={(e) => set({ search: e.target.value })}>
                    {['UNSEEN', 'SEEN', 'ALL', 'FLAGGED', 'UNFLAGGED'].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
          )}
          {s.actionType === 'azure-boards' && (
            <>
              <div className="row">
                <Field label="Project">{(id) => <input id={id} className="input" value={s.boardsProject} placeholder="Fabrikam" onChange={(e) => set({ boardsProject: e.target.value })} />}</Field>
                <Field label="Limit" hint="1 to 200; the default is 50.">
                  {(id) => <input id={id} className="input" inputMode="numeric" placeholder="50" value={s.boardsLimit} onChange={(e) => set({ boardsLimit: e.target.value })} />}
                </Field>
              </div>
              <Field label="WIQL query" hint="Optional. Blank reads open work items in the project, newest change first.">
                {(id) => (
                  <textarea
                    id={id}
                    className="textarea mono"
                    rows={3}
                    value={s.boardsQuery}
                    placeholder={`SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @me`}
                    onChange={(e) => set({ boardsQuery: e.target.value })}
                  />
                )}
              </Field>
              <ItemsOutputHint stepId={stepId} />
            </>
          )}
          {s.actionType === 'teams' && (
            <>
              <Field label="Title" hint="Optional.">
                {(id) => <input id={id} className="input" value={s.teamsTitle} onChange={(e) => set({ teamsTitle: e.target.value })} />}
              </Field>
              <Field label="Message">
                {(id) => (
                  <textarea id={id} className="textarea" rows={4} value={s.teamsMessage} placeholder={'Board sweep finished: {{steps.step-1.count}} open items.'} onChange={(e) => set({ teamsMessage: e.target.value })} />
                )}
              </Field>
              <span className="hint">Posts to the channel of the Microsoft Teams integration. {'{{'}...{'}}'} templates work here.</span>
            </>
          )}
        </>
      )}

      {s.kind === 'agent' && (
        <>
          <Field label="What should the agent do?">
            {(id) => (
              <textarea id={id} className="textarea" rows={4} value={s.prompt} placeholder="Update dependencies, fix anything that breaks, keep the tests green." onChange={(e) => set({ prompt: e.target.value })} />
            )}
          </Field>
          <div className="row">
            <Field label="Agent">
              {(id) => (
                <select id={id} className="select" value={s.agent} onChange={(e) => set({ agent: e.target.value as StepForm['agent'] })}>
                  <option value="claude">Claude Code</option>
                  <option value="omnimancer">Omnimancer</option>
                </select>
              )}
            </Field>
            <Field label="Model" hint="Blank uses the org default.">{(id) => <input id={id} className="input mono" value={s.model} onChange={(e) => set({ model: e.target.value })} />}</Field>
          </div>
          <div className="row">
            <Field label="Runs in" hint={s.environmentId ? 'Works in its own git worktree inside the environment; your checkout is not touched.' : 'A fresh container, removed afterwards.'}>
              {(id) => (
                // An environment and a fleet host are two different machines:
                // picking one clears the other.
                <select id={id} className="select" value={s.environmentId} onChange={(e) => set({ environmentId: e.target.value, ...(e.target.value ? { runOnHostId: '', startFromStep: '' } : {}) })}>
                  <option value="">A fresh container</option>
                  {props.environments.map((env) => (
                    <option key={env.id} value={env.id}>
                      Environment: {env.name}
                      {env.repo ? ` (${env.repo.url.replace(/^https:\/\//, '')})` : ''}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field
              label="Run on"
              hint={
                s.environmentId
                  ? (() => {
                      const host = props.environments.find((env) => env.id === s.environmentId)?.host
                      return host ? `Runs on ${host.name} (from the environment)` : 'The environment decides where this runs.'
                    })()
                  : 'A fleet host runs the agent in Docker on that server, with its own files and network.'
              }
            >
              {(id) => (
                <select
                  id={id}
                  className="select"
                  value={s.runOnHostId}
                  disabled={!!s.environmentId}
                  onChange={(e) => set({ runOnHostId: e.target.value, ...(e.target.value ? { environmentId: '' } : {}) })}
                >
                  {runOnOptions({ hosts: props.hosts, alertTrigger: props.alertTrigger, selected: s.runOnHostId }).map((o) => (
                    <option key={o.value} value={o.value} disabled={o.disabled}>
                      {o.label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          {s.runOnHostId === POOL_HOST && (
            <>
              <div className="row">
                <Field label="Group" hint="Blank matches any group.">
                  {(id) => (
                    <>
                      <input id={id} className="input" list={`${id}-groups`} value={s.runOnPoolGroup} onChange={(e) => set({ runOnPoolGroup: e.target.value })} />
                      <datalist id={`${id}-groups`}>
                        {[...new Set(props.hosts.filter((h) => h.transport === 'runner' && h.group).map((h) => h.group))].map((g) => (
                          <option key={g} value={g} />
                        ))}
                      </datalist>
                    </>
                  )}
                </Field>
                <Field label="Tags" hint="Space or comma separated.">{(id) => <input id={id} className="input" value={s.runOnPoolTags} onChange={(e) => set({ runOnPoolTags: e.target.value })} />}</Field>
              </div>
              <span className="hint">
                {(() => {
                  const { matches, canRunNow } = poolMatch(props.hosts, s.runOnPoolGroup, poolTags(s.runOnPoolTags))
                  return `${matches} runner hosts match; ${canRunNow} can run agents now`
                })()}
              </span>
            </>
          )}
          {!s.environmentId && (
            <label className="inline" style={{ gap: 6 }}>
              <input
                type="checkbox"
                checked={s.repoFromItem}
                onChange={(e) => set({ repoFromItem: e.target.checked, ...(e.target.checked ? { repoUrl: '', startFromStep: '' } : {}) })}
              />
              From the item
              <span className="hint">Use the backlog item&apos;s own repository (only valid on a backlog job&apos;s steps).</span>
            </label>
          )}
          <div className="row">
            {!s.environmentId && !s.repoFromItem && (
              <>
                <Field label="Repository (optional)" hint="https URL on GitHub, GitLab, Bitbucket or Azure DevOps.">
                  {(id) => <input id={id} className="input" value={s.repoUrl} placeholder="https://github.com/acme/app" onChange={(e) => set({ repoUrl: e.target.value })} />}
                </Field>
                <Field label="Base branch">{(id) => <input id={id} className="input mono" value={s.baseBranch} onChange={(e) => set({ baseBranch: e.target.value })} />}</Field>
                {/* Only offered after a Factory step (or kept while set, so a stale choice can be fixed). */}
                {(props.earlierFactorySteps.length > 0 || s.startFromStep) && (
                  <Field label="Starts from" hint="Falls back to the repository when that step was skipped.">
                    {(id) => (
                      <select id={id} className="select" value={s.startFromStep} onChange={(e) => set({ startFromStep: e.target.value })}>
                        <option value="">The repository</option>
                        {props.earlierFactorySteps.map((f) => (
                          <option key={f.id} value={f.id}>
                            Factory&apos;s result from step {f.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                )}
              </>
            )}
            <Field label="Result">
              {(id) => (
                <select
                  id={id}
                  className="select"
                  value={s.repoReadOnly ? 'none' : s.output}
                  disabled={(!s.repoUrl.trim() && !s.environmentId && !s.repoFromItem) || s.repoReadOnly}
                  onChange={(e) => set({ output: e.target.value as StepForm['output'] })}
                >
                  <option value="pr">Open a pull request</option>
                  <option value="branch">Push a branch</option>
                  <option value="none">Nothing (report only)</option>
                </select>
              )}
            </Field>
          </div>
          {!s.environmentId && (
            <label className="inline" style={{ gap: 8, alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                checked={s.repoReadOnly}
                onChange={(e) => set({ repoReadOnly: e.target.checked, ...(e.target.checked ? { output: 'none', startFromStep: '' } : {}) })}
                style={{ marginTop: 3 }}
              />
              <span style={{ flex: '1 1 0', minWidth: 0 }}>
                Read only
                <span className="hint" style={{ display: 'block' }}>
                  The agent gets a shallow copy and cannot push. On a self-hosted server without the credential broker this is enforced by the agent image only.
                </span>
              </span>
            </label>
          )}
          <Field label="Done check (optional)" hint="Runs after the agent; the step fails if it exits non-zero. E.g. npm test">
            {(id) => <input id={id} className="input mono" value={s.checkCommand} onChange={(e) => set({ checkCommand: e.target.value })} />}
          </Field>
          <label className="inline" style={{ gap: 8, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={s.routini} onChange={(e) => set({ routini: e.target.checked })} style={{ marginTop: 3 }} />
            <span style={{ flex: '1 1 0', minWidth: 0 }}>
              Can use Routini: run commands on fleet servers, read runs and incidents, add incident notes.
              <span className="hint" style={{ display: 'block' }}>
                Through a token that only lives for this step. Commands follow org policy, and the agent can&apos;t approve anything.
              </span>
            </span>
          </label>
          <ReturnsEditor stepId={s.id} returns={s.returns} onChange={(returns) => set({ returns })} />
        </>
      )}

      {s.kind === 'approval' && (
        <div className="row">
          <Field label="What is being approved?">{(id) => <input id={id} className="input" value={s.message} placeholder="Clear 5 GB of journal logs on prod-web-02?" onChange={(e) => set({ message: e.target.value })} />}</Field>
          <Field label="Who can approve">
            {(id) => (
              <select id={id} className="select" value={s.minRole} onChange={(e) => set({ minRole: e.target.value as StepForm['minRole'] })}>
                <option value="member">Any member</option>
                <option value="admin">Admins</option>
                <option value="owner">Owners</option>
              </select>
            )}
          </Field>
        </div>
      )}

      <details>
        <summary className="muted">Run this step only if</summary>
        <div className="row" style={{ marginTop: 10 }}>
          <Field label="Path" hint="A template path without {{ }}, e.g. steps.plan.out.builder or trigger.kind.">
            {(id) => <input id={id} className="input mono" value={s.ifPath} placeholder="steps.plan.out.builder" onChange={(e) => set({ ifPath: e.target.value })} />}
          </Field>
          <Field label="Operator">
            {(id) => (
              <select id={id} className="select" value={s.ifOp} onChange={(e) => set({ ifOp: e.target.value as StepForm['ifOp'] })}>
                <option value="">Always runs</option>
                <option value="eq">is</option>
                <option value="ne">is not</option>
                <option value="in">is one of</option>
                <option value="not_in">is not one of</option>
                <option value="exists">has a value</option>
                <option value="missing">is empty</option>
              </select>
            )}
          </Field>
          {(s.ifOp === 'eq' || s.ifOp === 'ne' || s.ifOp === 'in' || s.ifOp === 'not_in') && (
            <Field label="Value" hint={s.ifOp === 'in' || s.ifOp === 'not_in' ? 'Comma separated.' : undefined}>
              {(id) => <input id={id} className="input mono" value={s.ifValue} onChange={(e) => set({ ifValue: e.target.value })} />}
            </Field>
          )}
        </div>
      </details>

      {s.kind !== 'approval' && (
        <details>
          <summary className="muted">Retries and timeout</summary>
          <div className="row" style={{ marginTop: 10 }}>
            <Field label="Retries">
              {(id) => (
                <select id={id} className="select" value={s.retries} onChange={(e) => set({ retries: e.target.value })}>
                  {[0, 1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={String(n)}>
                      {n}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Timeout (seconds)" hint={s.kind === 'agent' ? 'Default 1800.' : undefined}>
              {(id) => <input id={id} className="input" inputMode="numeric" value={s.timeoutSec} onChange={(e) => set({ timeoutSec: e.target.value })} />}
            </Field>
          </div>
        </details>
      )}
    </div>
  )
}

/** An agent step's "Returns" list: typed fields later steps read as {{steps.<id>.out.<name>}}. */
function ReturnsEditor({ stepId, returns, onChange }: { stepId: string; returns: ReturnFieldForm[]; onChange: (returns: ReturnFieldForm[]) => void }) {
  const setField = (key: string, patch: Partial<ReturnFieldForm>) => onChange(returns.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  const removeField = (key: string) => onChange(returns.filter((r) => r.key !== key))
  return (
    <div className="field">
      <span className="field-label">Returns</span>
      <span className="hint">
        Later steps read these as <span className="mono">{`{{steps.${stepId || 'this-step'}.out.<name>}}`}</span>
      </span>
      {returns.map((r, ri) => (
        <div key={r.key} className="stack" style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 10 }}>
          <div className="inline" style={{ alignItems: 'flex-end', gap: 12 }}>
            <div style={{ flex: '2 1 160px', minWidth: 0 }}>
              <Field label="Name">{(id) => <input id={id} className="input mono" value={r.name} placeholder="builder" onChange={(e) => setField(r.key, { name: e.target.value })} />}</Field>
            </div>
            <div style={{ flex: '1 1 120px', minWidth: 0 }}>
              <Field label="Type">
                {(id) => (
                  <select id={id} className="select" value={r.type} onChange={(e) => setField(r.key, { type: e.target.value as ReturnFieldForm['type'] })}>
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="boolean">Boolean</option>
                    <option value="choice">Choice</option>
                  </select>
                )}
              </Field>
            </div>
            <label className="inline" style={{ gap: 6, minHeight: 36 }}>
              <input type="checkbox" checked={r.required} onChange={(e) => setField(r.key, { required: e.target.checked })} />
              Required
            </label>
            <button type="button" className="btn small danger" aria-label={`Remove return field ${ri + 1}`} onClick={() => removeField(r.key)}>
              <Icon name="trash" size={14} />
            </button>
          </div>
          {r.type === 'choice' && (
            <Field label="Choices" hint="Comma separated. Add :integration to offer a choice only when that integration is connected, e.g. factory-task:factory.">
              {(id) => <input id={id} className="input mono" value={r.choicesText} placeholder="routini, factory-task:factory" onChange={(e) => setField(r.key, { choicesText: e.target.value })} />}
            </Field>
          )}
          <Field label="Description (shown to the agent)">{(id) => <input id={id} className="input" value={r.description} onChange={(e) => setField(r.key, { description: e.target.value })} />}</Field>
        </div>
      ))}
      <button type="button" className="btn small" onClick={() => onChange([...returns, emptyReturnField()])}>
        <Icon name="plus" size={14} /> Return field
      </button>
    </div>
  )
}

/** Dry-runs the org policy against the steps as they are edited (debounced). */
function usePolicyPreview(path: string, form: JobForm): Map<string, PolicyDecision> {
  const [decisions, setDecisions] = useState<Map<string, PolicyDecision>>(new Map())
  const result = toPayload(form)
  const key = result.ok ? JSON.stringify(result.payload['steps']) : ''
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const t = window.setTimeout(() => {
      api<{ decisions: PolicyDecision[] }>(path, { body: { steps: JSON.parse(key) as unknown }, signal: controller.signal })
        .then((r) => setDecisions(new Map(r.decisions.map((d) => [d.stepId, d]))))
        .catch(() => {
          // preview only; the server enforces the policy at run time
        })
    }, 400)
    return () => {
      window.clearTimeout(t)
      controller.abort()
    }
  }, [path, key])
  return decisions
}

function PolicyBadge({ decision }: { decision?: PolicyDecision }) {
  if (!decision || decision.effect === 'allow') return null
  const rule = decision.rule?.name ?? 'org policy'
  if (decision.effect === 'deny') {
    return (
      <span className="badge fail" title={decision.rule?.reason ? `${rule}: ${decision.rule.reason}` : rule}>
        blocked by policy
      </span>
    )
  }
  return (
    <span className="badge warn" title={rule}>
      needs {decision.rule?.minRole ?? 'member'} approval
    </span>
  )
}
