// ─────────────────────────────────────────────────────────────────────────────
// Work item actions: read issues from Jira, Linear, GitHub Issues or a monday
// board and hand them to later steps as { count, items, summary }, the shape
// the Azure Boards action (./boards.ts) also returns.
//
// The API calls are the backlog's source adapters (backlog/*.ts), so a step
// and a backlog source read a tracker the same way.
// ─────────────────────────────────────────────────────────────────────────────

import { githubIssuesAdapter, jiraAdapter, linearAdapter, mondayAdapter } from '../backlog/index.js'
import { adapterCtx, requireConnected } from '../backlog/context.js'
import type { AdapterCtx, FetchOptions, SourceIntegration, SourceItem } from '../backlog/types.js'
import { getIntegrationDef } from '../integrations/catalog.js'
import type { FetchFn } from '../integrations/providers.js'
import type { ActionConfig } from './spec.js'
import type { StepContext, StepResult } from './types.js'

export type TrackerConfig = Extract<ActionConfig, { type: 'jira' | 'linear' | 'github-issues' | 'monday' }>

export interface TrackerItem {
  id: string
  title: string
  state: string
  labels: string[]
  url: string | null
}

const DEFAULT_LIMIT = 50
/** For the whole read, which can take several pages. */
const READ_TIMEOUT_MS = 60_000

const TRACKERS: Record<TrackerConfig['type'], { name: string; integration: SourceIntegration }> = {
  jira: { name: 'Jira', integration: 'jira' },
  linear: { name: 'Linear', integration: 'linear' },
  'github-issues': { name: 'GitHub', integration: 'github' },
  monday: { name: 'monday.com', integration: 'monday' },
}

function readItems(ctx: AdapterCtx, cfg: TrackerConfig, opts: FetchOptions): Promise<SourceItem[]> {
  switch (cfg.type) {
    case 'jira':
      return jiraAdapter.fetch(ctx, { jql: cfg.jql }, opts)
    case 'linear':
      return linearAdapter.fetch(ctx, { teamKey: cfg.teamKey, labels: cfg.labels }, opts)
    case 'github-issues':
      // Without a status filter the step reads open issues, like the other trackers' usual "what's left".
      return githubIssuesAdapter.fetch(ctx, githubIssuesAdapter.parseConfig({ repoUrl: cfg.repoUrl, labels: cfg.labels }), { ...opts, openOnly: !cfg.states })
    case 'monday':
      return mondayAdapter.fetch(ctx, { boardId: cfg.boardId, statusColumnId: cfg.statusColumnId, groupId: cfg.groupId }, opts)
  }
}

/** One line per item. Titles come from the tracker, so line breaks in them are flattened. */
export function summarize(type: TrackerConfig['type'], items: TrackerItem[]): string {
  if (!items.length) return 'No items matched.'
  return items
    .map((i) => {
      // monday's item ids are long numbers nobody uses to name an item.
      const ref = type === 'monday' ? '' : type === 'github-issues' ? `#${i.id} ` : `${i.id} `
      const state = i.state ? ` (${i.state})` : ''
      return `- ${ref}${i.title}${state}${i.url ? ` ${i.url}` : ''}`.replace(/\s+/g, ' ')
    })
    .join('\n')
}

export async function runTrackerAction(ctx: StepContext, cfg: TrackerConfig, opts: { fetchImpl?: FetchFn; timeoutMs?: number } = {}): Promise<StepResult> {
  const { name, integration } = TRACKERS[cfg.type]
  const timeoutMs = opts.timeoutMs ?? READ_TIMEOUT_MS
  const timeout = AbortSignal.timeout(timeoutMs)
  const base = adapterCtx(ctx.app, ctx.org.id)
  const adapter: AdapterCtx = { ...base, fetch: opts.fetchImpl ?? base.fetch, signal: AbortSignal.any([ctx.signal, timeout]) }

  const states = 'states' in cfg ? cfg.states?.map((s) => s.toLowerCase()) : undefined
  let found: SourceItem[]
  try {
    const creds = await adapter.credentials(integration)
    for (const f of getIntegrationDef(integration)!.fields) if (f.secret && creds[f.key]) ctx.addSecret(creds[f.key]!)
    await requireConnected(adapter, integration)
    found = await readItems(adapter, cfg, {
      limit: cfg.limit ?? DEFAULT_LIMIT,
      keep: states ? (i) => states.includes(i.state.trim().toLowerCase()) : undefined,
    })
  } catch (err) {
    if (ctx.signal.aborted) throw err
    if (timeout.aborted) return { status: 'failed', error: `${name} did not answer within ${Math.round(timeoutMs / 1000)}s` }
    // fetch() reports network failures as a TypeError whose text says nothing useful.
    if (err instanceof TypeError) return { status: 'failed', error: `Could not reach ${name}` }
    return { status: 'failed', error: (err as Error).message }
  }

  const items: TrackerItem[] = found.map((i) => ({ id: i.key ?? i.externalId, title: i.title, state: i.state, labels: i.labels, url: i.url }))
  await ctx.log(`${name}: ${items.length} item(s)`)
  return { status: 'succeeded', output: { count: items.length, items, summary: summarize(cfg.type, items) } }
}
