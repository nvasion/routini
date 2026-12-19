// Run retention: deletes finished runs once they are past their org's window
// (OrgLimits.keepSucceededRunsDays / keepFailedRunsDays), so history cannot grow
// without limit. pruneRuns decides which runs may go.

import type { AppContext } from '../http/common.js'
import { effectiveLimits, KEEP_FAILED_ENV, KEEP_SUCCEEDED_ENV, keepDaysFromEnv, listOrgLimits, PLAN_LIMITS } from '../repos/identity.js'
import { pruneRuns } from '../repos/runs.js'

/** One transaction per batch, so no lock is held for long. */
const BATCH = 1000

/** What gets logged at startup: the windows in force, and any setting that is ignored. */
export function describeRetention(): { info: string; warnings: string[] } {
  const windows = Object.keys(PLAN_LIMITS).map((plan) => {
    const l = effectiveLimits(plan, null)
    return `succeeded and canceled runs ${l.keepSucceededRunsDays} days, failed runs ${l.keepFailedRunsDays} days`
  })
  const ignored = [KEEP_SUCCEEDED_ENV, KEEP_FAILED_ENV].filter((env) => process.env[env]?.trim() && keepDaysFromEnv(env) === null)
  return {
    info: [...new Set(windows)].join('; '),
    warnings: ignored.map((env) => `${env}=${JSON.stringify(process.env[env])} is ignored: it must be a whole number of days, 1 or more (36500 keeps runs for 100 years)`),
  }
}

/** Deletes every run past its window, org by org. Returns how many went. */
export async function pruneOldRuns(ctx: Pick<AppContext, 'db'>): Promise<number> {
  const orgs = await ctx.db.system((q) => listOrgLimits(q))
  let total = 0
  for (const { id, limits } of orgs) {
    const keep = { succeededDays: limits.keepSucceededRunsDays, failedDays: limits.keepFailedRunsDays }
    try {
      for (;;) {
        const n = await ctx.db.org(id, (q) => pruneRuns(q, id, keep, BATCH))
        total += n
        if (n < BATCH) break
      }
    } catch (err) {
      // One org's failure must not keep the others' history growing.
      console.error(`[retention] org ${id} failed:`, (err as Error).message)
    }
  }
  if (total) console.log(`[retention] deleted ${total} run${total === 1 ? '' : 's'}`)
  return total
}
