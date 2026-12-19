// Run retention: finished runs are deleted after the plan's window, and only then.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestApp, type TestApp, type TestUser } from './helpers/testApp'
import { PRIVACY } from '../client/src/pages/public/legal'
import { describeRetention, pruneOldRuns } from '../server/src/engine/retention'
import { effectiveLimits, PLAN_LIMITS } from '../server/src/repos/identity'
import { pruneRuns, type RunStatus } from '../server/src/repos/runs'

const KEEP = { succeededDays: 7, failedDays: 90 }
const ENV = ['ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS', 'ROUTINI_KEEP_FAILED_RUNS_DAYS']

describe('run retention', () => {
  let t: TestApp
  let u: TestUser
  let number = 1000

  beforeEach(async () => {
    t = await makeTestApp()
    u = await t.signup('keeper@example.com')
  })
  afterEach(async () => {
    for (const k of ENV) delete process.env[k]
    await t.close()
  })

  async function job(owner = u, name = 'Health'): Promise<string> {
    const res = await owner.post(`/api/orgs/${owner.orgSlug}/jobs`, {
      name,
      trigger: { kind: 'manual' },
      steps: [{ id: 'ping', name: 'Ping', kind: 'action', config: { type: 'http', url: 'https://example.com/' } }],
    })
    expect(res.status).toBe(201)
    return res.body.job.id
  }

  /** A run that finished `finishedDaysAgo` days ago; created at the same moment unless told otherwise. */
  async function addRun(
    jobId: string,
    status: RunStatus,
    finishedDaysAgo: number | null,
    opts: { createdDaysAgo?: number; incidentId?: string; owner?: TestUser } = {},
  ): Promise<string> {
    const created = opts.createdDaysAgo ?? finishedDaysAgo ?? 0
    const [row] = await t.ctx.db.system((q) =>
      q.query<{ id: string }>(
        `INSERT INTO runs (org_id, job_id, number, status, trigger, job_snapshot, created_at, finished_at, incident_id)
         VALUES ($1, $2, $3, $4, '{"kind":"manual"}', '{"name":"Health","steps":[]}',
                 now() - $5::float8 * interval '1 day', now() - $6::float8 * interval '1 day', $7) RETURNING id`,
        [(opts.owner ?? u).orgId, jobId, number++, status, created, finishedDaysAgo, opts.incidentId ?? null],
      ),
    )
    return row!.id
  }

  const runIds = (orgId = u.orgId) =>
    t.ctx.db.org(orgId, async (q) => (await q.query<{ id: string }>('SELECT id FROM runs WHERE org_id = $1 ORDER BY number', [orgId])).map((r) => r.id))
  const prune = (orgId = u.orgId, batch?: number) => t.ctx.db.org(orgId, (q) => pruneRuns(q, orgId, KEEP, batch))

  it('deletes succeeded and canceled runs after 7 days', async () => {
    const j = await job()
    await addRun(j, 'succeeded', 8)
    await addRun(j, 'canceled', 8)
    const recent = [await addRun(j, 'succeeded', 6), await addRun(j, 'canceled', 6)]
    const latest = await addRun(j, 'succeeded', 0)
    expect(await prune()).toBe(2)
    expect(await runIds()).toEqual([...recent, latest])
  })

  it('keeps failed runs for 90 days', async () => {
    const j = await job()
    await addRun(j, 'failed', 91)
    const kept = await addRun(j, 'failed', 30)
    const latest = await addRun(j, 'succeeded', 0)
    expect(await prune()).toBe(1)
    expect(await runIds()).toEqual([kept, latest])
  })

  it('never deletes an unfinished run, however old', async () => {
    const j = await job()
    for (const s of ['queued', 'running', 'waiting'] as const) await addRun(j, s, null, { createdDaysAgo: 200 })
    await addRun(j, 'succeeded', 0)
    expect(await prune()).toBe(0)
    expect(await runIds()).toHaveLength(4)
  })

  it('never deletes a run created in the last day, which still counts toward usage', async () => {
    const j = await job()
    await addRun(j, 'succeeded', 8, { createdDaysAgo: 0.5 })
    await addRun(j, 'succeeded', 0)
    expect(await prune()).toBe(0)
  })

  it("keeps each job's latest run", async () => {
    const [a, b] = [await job(u, 'A'), await job(u, 'B')]
    await addRun(a, 'succeeded', 30)
    await addRun(a, 'succeeded', 30)
    const lastA = await addRun(a, 'succeeded', 30)
    const lastB = await addRun(b, 'failed', 200)
    expect(await prune()).toBe(2)
    expect(await runIds()).toEqual([lastA, lastB])
  })

  it('keeps the runs of an incident until their window has also passed since it was resolved', async () => {
    const j = await job()
    const [inc] = await t.ctx.db.system((q) =>
      q.query<{ id: string }>(`INSERT INTO incidents (org_id, number, fingerprint, title, source) VALUES ($1, 1, 'fp', 'Disk full', 'generic') RETURNING id`, [u.orgId]),
    )
    const linked = await addRun(j, 'succeeded', 30, { incidentId: inc!.id })
    const failed = await addRun(j, 'failed', 200, { incidentId: inc!.id })
    const latest = await addRun(j, 'succeeded', 0)
    const resolvedDaysAgo = (days: number) =>
      t.ctx.db.system((q) => q.query(`UPDATE incidents SET status = 'resolved', resolved_at = now() - $2::float8 * interval '1 day' WHERE id = $1`, [inc!.id, days]))

    expect(await prune()).toBe(0) // still open
    await resolvedDaysAgo(0)
    expect(await prune()).toBe(0) // people read the runs right after resolving
    await resolvedDaysAgo(6)
    expect(await prune()).toBe(0)
    await resolvedDaysAgo(8)
    expect(await prune()).toBe(1)
    expect(await runIds()).toEqual([failed, latest]) // a failed run gets the failed window
    await resolvedDaysAgo(91)
    expect(await prune()).toBe(1)
    expect(await runIds()).toEqual([latest])
  })

  it('deletes the steps and events with the run', async () => {
    const j = await job()
    const old = await addRun(j, 'succeeded', 8)
    await addRun(j, 'succeeded', 0)
    const count = () =>
      t.ctx.db.system(async (q) => {
        const [r] = await q.query<{ n: string | number }>(
          `SELECT (SELECT count(*) FROM run_steps WHERE run_id = $1) + (SELECT count(*) FROM run_events WHERE run_id = $1) AS n`,
          [old],
        )
        return Number(r!.n)
      })
    await t.ctx.db.system(async (q) => {
      await q.query(`INSERT INTO run_steps (run_id, org_id, idx, step_id, name, kind, status) VALUES ($1, $2, 0, 'ping', 'Ping', 'action', 'succeeded')`, [old, u.orgId])
      await q.query(`INSERT INTO run_events (run_id, org_id, type) VALUES ($1, $2, 'status')`, [old, u.orgId])
    })
    expect(await count()).toBe(2)
    expect(await prune()).toBe(1)
    expect(await count()).toBe(0)
  })

  it('deletes the oldest first, at most one batch per call', async () => {
    const j = await job()
    const newer = await addRun(j, 'succeeded', 10)
    await addRun(j, 'succeeded', 20)
    const latest = await addRun(j, 'succeeded', 0)
    expect(await prune(u.orgId, 1)).toBe(1)
    expect(await runIds()).toEqual([newer, latest])
  })

  it('works through more than one batch, in every org', async () => {
    const j = await job()
    await t.ctx.db.system((q) =>
      q.query(
        `INSERT INTO runs (org_id, job_id, number, status, trigger, job_snapshot, created_at, finished_at)
         SELECT $1, $2, n, 'succeeded', '{"kind":"manual"}', '{"name":"Health","steps":[]}', now() - interval '30 days', now() - interval '30 days'
         FROM generate_series(1, 2501) AS n`,
        [u.orgId, j],
      ),
    )
    const other = await t.signup('other@example.com')
    const oj = await job(other)
    await addRun(oj, 'succeeded', 8, { owner: other })
    const otherLatest = await addRun(oj, 'succeeded', 0, { owner: other })

    expect(await pruneOldRuns(t.ctx)).toBe(2501)
    expect(await runIds()).toHaveLength(1)
    expect(await runIds(other.orgId)).toEqual([otherLatest])
    expect(await pruneOldRuns(t.ctx)).toBe(0)
  })

  it("leaves another org's runs alone", async () => {
    const other = await t.signup('other@example.com')
    const oj = await job(other)
    const theirs = [await addRun(oj, 'succeeded', 30, { owner: other }), await addRun(oj, 'succeeded', 30, { owner: other })]
    expect(await prune()).toBe(0)
    expect(await runIds(other.orgId)).toEqual(theirs)
  })

  it('takes whole positive days from the environment and ignores anything else', () => {
    const days = (v: string | undefined) => {
      if (v === undefined) delete process.env['ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS']
      else process.env['ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS'] = v
      return effectiveLimits('selfhost', null).keepSucceededRunsDays
    }
    expect(days(undefined)).toBe(7)
    expect(days('30')).toBe(30)
    expect(days('1')).toBe(1)
    expect(days('99999999999')).toBe(36500)
    // 0 reads as "off", so it must not mean "delete after a day".
    for (const bad of ['', '0', '00', 'abc', '-5', '1.5', '7d']) expect(days(bad)).toBe(7)
    process.env['ROUTINI_KEEP_FAILED_RUNS_DAYS'] = '365'
    expect(effectiveLimits('free', null).keepFailedRunsDays).toBe(365)
  })

  it('says at startup what is kept, and names a setting it ignores', () => {
    expect(describeRetention()).toEqual({ info: 'succeeded and canceled runs 7 days, failed runs 90 days', warnings: [] })
    process.env['ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS'] = '0'
    process.env['ROUTINI_KEEP_FAILED_RUNS_DAYS'] = '365d'
    const bad = describeRetention()
    expect(bad.info).toBe('succeeded and canceled runs 7 days, failed runs 90 days')
    expect(bad.warnings).toHaveLength(2)
    expect(bad.warnings[0]).toContain('ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS="0" is ignored')
    expect(bad.warnings[1]).toContain('ROUTINI_KEEP_FAILED_RUNS_DAYS="365d" is ignored')
    process.env['ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS'] = ''
    process.env['ROUTINI_KEEP_FAILED_RUNS_DAYS'] = '365'
    expect(describeRetention()).toEqual({ info: 'succeeded and canceled runs 7 days, failed runs 365 days', warnings: [] })
  })

  it('the privacy policy states the hosted plan\'s windows', () => {
    const text = PRIVACY.sections.find((s) => s.heading === 'How long we keep it')!.body.join(' ')
    expect(text).toContain(`canceled runs ${PLAN_LIMITS['free']!.keepSucceededRunsDays} days`)
    expect(text).toContain(`failed runs ${PLAN_LIMITS['free']!.keepFailedRunsDays} days`)
    expect(text).not.toContain('Run history and audit records are kept')
  })

  it('shows the windows on the org, and orgs cannot change them', async () => {
    const get = async () => (await u.get(`/api/orgs/${u.orgSlug}`)).body.org.limits
    expect(await get()).toMatchObject({ keepSucceededRunsDays: 7, keepFailedRunsDays: 90 })
    await u.put(`/api/orgs/${u.orgSlug}`, { limits: { keepSucceededRunsDays: 1, keepFailedRunsDays: 1 } })
    expect(await get()).toMatchObject({ keepSucceededRunsDays: 7, keepFailedRunsDays: 90 })
  })
})
