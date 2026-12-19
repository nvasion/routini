# Run retention

Approved by Kellan on 2026-12-17.

## Why

Routini never deletes a run. A job that runs every 10 minutes adds 144 runs a day, with their steps and events, forever, and the hosted database grows without limit. Self-hosters hit the same problem.

## Goals

- Finished runs are deleted once they're older than their plan's window:
  - succeeded and canceled runs: 7 days;
  - failed runs: 90 days.
- The deletes are safe: they never change usage limits, the jobs list's "last run", or open incidents.

## Non-goals

- **Per-job or per-org windows.** Orgs can't change the windows; the settings page shows them read-only.
- **Shrinking Postgres files.** Freed space is reused, which is enough to stop growth.
- **Archiving runs** before they're deleted.

## Rules

A run is deleted only if all of these hold:

1. its status is `succeeded`, `canceled` or `failed`;
2. it was created more than 1 day ago (`usageToday` sums today's runs);
3. it finished more than its window ago (`failed` uses the failed window, the others the succeeded window);
4. it isn't the most recent run (highest `number`) of its job;
5. it isn't linked to an incident that is open, or that was resolved less than the run's window ago (changed after review on 2026-12-18: people open the runs right after resolving).

Steps, events, approvals, the queue entry, runner tasks and run-scoped API tokens go with the run (`ON DELETE CASCADE`). A backlog item's `run_id` and `last_run_id` become null.

## Approaches

1. **Per-plan limits plus an hourly cleanup in batches** (picked). It reuses `PLAN_LIMITS` and the existing hourly timer in `startBackground`.
2. **A single window for every run.** Simpler, but green checks would push out failures, which are the runs people come back to.
3. **Postgres partitioning by month.** Cheapest deletes, but it's a large migration of a table everything references; far more than this needs.

## Design

- **`OrgLimits`** gains `keepSucceededRunsDays` and `keepFailedRunsDays`, both numbers.
  - `PLAN_LIMITS` sets 7 and 90 for both `free` and `selfhost`.
  - The env vars `ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS` and `ROUTINI_KEEP_FAILED_RUNS_DAYS` replace the plan values for every plan; they're operator config.
  - A value must be a whole number of days from 1; 36500 is the maximum. Anything else, including 0, keeps the plan's window and logs a warning at startup (changed after review on 2026-12-18: 0 reads as "off", and deleting can't be undone). The windows in force are logged at startup.
  - Orgs can't override them: `PUT /api/orgs/:org` ignores the two keys.
- **`pruneRuns`** deletes at most 1000 matching runs per call, oldest `finished_at` first, inside `db.org`.
- **The cleanup loop**, `pruneOldRuns(ctx)`, walks every org in system context and calls `pruneRuns` until a call deletes fewer than 1000. It logs `[retention] deleted N runs` when N > 0, and one org's error doesn't stop the rest.
- **Timing:** it runs hourly from the existing timer, and once 1 minute after start.
- **Migration 13** adds the index `runs (org_id, finished_at) WHERE finished_at IS NOT NULL`.
- **Postmortems:** a draft is built from an incident's runs, so it can't be regenerated once any of them is deleted (the API answers 409 and the page says why). Resolving an incident again doesn't redraft it.
- **Privacy policy:** states the windows; a test keeps it in step with `PLAN_LIMITS`.
- **Settings page:** under the limits it says "Run history: successful and canceled runs are kept N days, failed runs M days."
