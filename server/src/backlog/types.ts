// ─────────────────────────────────────────────────────────────────────────────
// Backlog types shared by the repository (repos/backlog.ts), the source
// adapters (backlog/*.ts), sync and the routes. Contract: docs/work-intake-backlog.md.
// ─────────────────────────────────────────────────────────────────────────────

import type { FetchFn } from '../integrations/providers.js'

/** Routini's own state for every item, mapped per source in both directions. */
export type ItemState = 'ready' | 'planning' | 'building' | 'finishing' | 'done' | 'blocked' | 'dropped'
export const ITEM_STATES: readonly ItemState[] = ['ready', 'planning', 'building', 'finishing', 'done', 'blocked', 'dropped']

/** How a source's own status values map to and from Routini's states. */
export interface StatusMapping {
  /** Written to the source when the item enters the state; states without an entry are not written. */
  out: Partial<Record<ItemState, { value: string; comment?: boolean }>>
  /** Source values (case-insensitive prefix match) that mean ready or dropped. */
  in: { ready: string[]; dropped: string[] }
}

/** One item as a source reports it. */
export interface SourceItem {
  externalId: string
  /** What people call it, when that isn't the externalId (Linear: ENG-123). */
  key?: string
  title: string
  body: string
  url: string | null
  /** The source's own status value, as is. */
  state: string
  labels: string[]
  repoUrl?: string | null
  baseBranch?: string | null
  position?: number | null
}

/** Where a backlog source's items come from. */
export type SourceKind = 'monday' | 'repo' | 'jira' | 'linear' | 'azure-boards' | 'github-issues'
export const SOURCE_KINDS: readonly SourceKind[] = ['monday', 'repo', 'jira', 'linear', 'azure-boards', 'github-issues']

/** The integration (integrations/catalog.ts id) whose credentials a source kind uses. */
export type SourceIntegration = 'monday' | 'github' | 'jira' | 'linear' | 'azure-devops'

export interface AdapterCtx {
  fetch: FetchFn
  /** The org's credentials for an integration (empty when not connected). */
  credentials(integration: SourceIntegration): Promise<Record<string, string>>
  /** Self-hosted servers may reach private addresses (a Jira on the LAN); hosted ones never do. */
  allowPrivateHosts: boolean
  signal?: AbortSignal
}

/** The most pages a read with a `limit` takes, so a filter that keeps rejecting items can't page forever. */
export const MAX_PAGES = 20

/** Narrows a read. The backlog reads everything; the work item actions (engine/trackers.ts) don't. */
export interface FetchOptions {
  /** Stop after this many kept items. Default and maximum: 500. */
  limit?: number
  /** Items it rejects don't count towards the limit. */
  keep?: (item: SourceItem) => boolean
  /** GitHub Issues: ask for open issues only. */
  openOnly?: boolean
}

export interface StatusWrite {
  value: string
  comment?: string
}

export interface SourceAdapter<C = unknown> {
  kind: SourceKind
  integration: SourceIntegration
  /** Validates a source's config; throws SpecError naming the exact field. */
  parseConfig(raw: unknown): C
  /** At most 500 items. */
  fetch(ctx: AdapterCtx, cfg: C, opts?: FetchOptions): Promise<SourceItem[]>
  write(ctx: AdapterCtx, cfg: C, item: { externalId: string; title: string; url: string | null }, w: StatusWrite): Promise<void>
}
