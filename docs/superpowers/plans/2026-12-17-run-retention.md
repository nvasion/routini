# Run retention Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Routini deletes finished runs after a per-plan window: 7 days for succeeded and canceled runs, 90 days for failed runs.

**Architecture:** Two new limits live in `PLAN_LIMITS`. A repository function, `pruneRuns`, deletes one batch with a single SQL statement. A loop, `pruneOldRuns`, runs hourly from `startBackground`. The settings page shows the windows read-only.

**Tech Stack:** TypeScript, Express, Postgres (PGlite in tests), Vitest, React.

**Spec:** `docs/superpowers/specs/2026-12-17-run-retention-design.md`

## Global Constraints

- The windows are `keepSucceededRunsDays: 7` and `keepFailedRunsDays: 90` for `free` and `selfhost`. The env overrides are `ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS` and `ROUTINI_KEEP_FAILED_RUNS_DAYS`. Every value is clamped to at least 1.
- Batches hold 1000 runs.
- Migration 13 is appended to `server/src/db/migrations.ts`; shipped migrations are never edited.
- Tenant rows are deleted only inside `db.org(orgId, …)`, and the SQL also filters by `org_id`. The list of orgs comes from `db.system`.
- Run `make test` and both `tsc --noEmit` checks in WSL (`MSYS_NO_PATHCONV=1 wsl -d Ubuntu-24.04 -- bash -lc 'cd /mnt/c/Users/Kellan/automation/tynhub/routini && make test'`).
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **A job whose only runs are all old.** Its newest run survives. (Task 1, `keeps latest per job`.)
2. **A run that is still running or waiting, with a `created_at` months ago** (stuck). It is never deleted. (Task 1, `keeps unfinished`.)
3. **More than 1000 eligible runs.** All of them are deleted in one `pruneOldRuns` call. (Task 1, `batches`.)
4. **Another org's runs.** They're never touched by a call for this org. (Task 1, `org isolation`.)
5. **An env override of 0 or garbage.** It's clamped to 1 or ignored, never "delete everything". (Task 1, `limits clamp`.)

---

### Task 1: Limits, pruneRuns, pruneOldRuns, timer

**Files:**
- Modify: `server/src/repos/identity.ts` (`OrgLimits`, `PLAN_LIMITS`, `effectiveLimits`)
- Modify: `server/src/repos/runs.ts` (add `pruneRuns`)
- Create: `server/src/engine/retention.ts` (`pruneOldRuns`)
- Modify: `server/src/bootstrap.ts` (hourly timer, plus one run 60 s after start; clear both on stop)
- Modify: `server/src/db/migrations.ts` (version 13: index)
- Test: `tests/retention.test.ts`

**Interfaces:**
- Produces:
  - `OrgLimits.keepSucceededRunsDays: number` and `OrgLimits.keepFailedRunsDays: number`, on every `Org.limits` and in `GET /api/orgs/:org`;
  - `pruneRuns(q: Queryable, orgId: string, keep: { succeededDays: number; failedDays: number }, batch = 1000): Promise<number>`;
  - `pruneOldRuns(ctx: Pick<AppContext, 'db'>): Promise<number>`, which returns the total deleted.

- [ ] **Step 1: Write the failing tests** in `tests/retention.test.ts` with `makeTestApp`

Create a job, then insert runs and backdate `created_at` and `finished_at` with `ctx.db.system` SQL. Cases:
- `deletes old succeeded and canceled`: finished 8 days ago → gone; finished 6 days ago → kept.
- `failed kept longer`: failed, finished 30 days ago → kept; 91 days ago → gone.
- `keeps unfinished`: status `running` and `waiting`, created 200 days ago → kept.
- `keeps young`: succeeded, created 12 h ago, `finished_at` backdated 8 days → kept.
- `keeps latest per job`: a job whose only 3 runs all finished 30 days ago → only the highest `number` remains.
- `keeps open incident`: a run linked to an `open` incident → kept; after the incident is set to `resolved` → gone.
- `cascades`: the deleted run's `run_steps` and `run_events` rows are gone.
- `batches`: 2500 eligible runs → one `pruneOldRuns` call returns 2500 and leaves only the latest.
- `org isolation`: org B's old runs survive `pruneRuns` for org A.
- `limits clamp`: `ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS=0` → 1; `=abc` → 7; `=30` → 30.
- `api`: `GET /api/orgs/:org` returns `limits.keepSucceededRunsDays === 7`, and a `PUT` with `keepSucceededRunsDays: 1` leaves it at 7.

- [ ] **Step 2: Run the tests and confirm they fail.** Run `npx vitest run tests/retention.test.ts` in WSL. Expected: fails on the missing exports.

- [ ] **Step 3: Implement**

- **`effectiveLimits`:** the two keys always come from the plan base, then the env override (a positive integer is used, anything else falls back to the plan), then `Math.max(1, …)`. They ignore stored overrides.
- **`pruneRuns`:** one statement, `DELETE FROM runs WHERE id IN (SELECT … ORDER BY finished_at LIMIT $batch)`, with the five rules from the spec:
  - the latest-run check is `r.number < (SELECT max(number) FROM runs l WHERE l.job_id = r.job_id)`;
  - the incident check is `NOT EXISTS (… incidents i WHERE i.id = r.incident_id AND i.status = 'open')`;
  - the window is `make_interval(days => CASE WHEN r.status = 'failed' THEN $failed ELSE $succeeded END)`.
- **Migration 13:** `CREATE INDEX runs_org_finished_idx ON runs (org_id, finished_at) WHERE finished_at IS NOT NULL;`.

- [ ] **Step 4: Run the tests and confirm they pass.** Then run `make test` and the server `tsc`. Expected: all pass.

- [ ] **Step 5: Commit**, message `retention: delete finished runs after the plan's window`.

### Task 2: Show the windows in settings

**Files:**
- Modify: `client/src/lib/types.ts` (the two fields on `OrgLimits`)
- Modify: `client/src/pages/SettingsPage.tsx` (`General`: a muted line under the limits row)
- Modify: the client test fixtures that build `limits` (`console.test.tsx`, `policy.test.tsx`, `test/harness.tsx`)
- Test: a case in an existing settings test, or a new `client/src/pages/settings.test.tsx`

- [ ] **Step 1: Write the failing test.** With limits 7/90, the General card shows "Run history: successful and canceled runs are kept 7 days, failed runs 90 days."
- [ ] **Step 2: Run it and confirm it fails.**
- [ ] **Step 3: Implement.** Add the line. Use "1 day" when a value is 1; no new colours or tokens.
- [ ] **Step 4: Run `make test` and the client `tsc`.** Expected: all pass.
- [ ] **Step 5: Commit**, message `settings: show how long run history is kept`.

### Task 3: Real Postgres check and PR

- [ ] **Step 1:** Run `make test-pg` with `ROUTINI_TEST_PG_URL`, if a local Postgres is available in WSL. The `make_interval` and the index must work on real PG 18, not just PGlite. If none is available, say so in the PR.
- [ ] **Step 2:** Add a line on retention and the two env vars to the README's self-hosting configuration section.
- [ ] **Step 3:** Push `feat/run-retention` and open a PR.
  - The body gives the rules, the windows, and the test results.
  - It says that on the first deploy the hosted database deletes everything already past its window in one pass, in batches of 1000.
  - It ends with the Claude Code attribution line.
