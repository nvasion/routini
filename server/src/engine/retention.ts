// Run retention: deletes finished runs once they are past their org's window
// (OrgLimits.keepSucceededRunsDays / keepFailedRunsDays), so history cannot grow
// without limit. pruneRuns decides which runs may go.

import type { AppContext } from '../http/common.js'
import { listOrgLimits } from '../repos/identity.js'
import { pruneRuns } from '../repos/runs.js'

/** One transaction per batch, so no lock is held for long. */
const BATCH = 1000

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
