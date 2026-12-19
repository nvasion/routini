// The Action step's types, grouped as the job editor's picker shows them, and
// the integration each one needs. Anything that lists action types reads this.

import type { ActionType } from './types'

export interface ActionDef {
  type: ActionType
  label: string
  /** The integration whose credentials the step uses (server/src/integrations/catalog.ts id). */
  integration?: { id: string; name: string }
}

export const ACTION_GROUPS: Array<{ label: string; actions: ActionDef[] }> = [
  {
    label: 'General',
    actions: [
      { type: 'http', label: 'HTTP request' },
      { type: 'ssh', label: 'Command on a server' },
      { type: 'imap', label: 'Email (IMAP)' },
    ],
  },
  {
    label: 'Read work items',
    actions: [
      { type: 'jira', label: 'Jira', integration: { id: 'jira', name: 'Jira' } },
      { type: 'linear', label: 'Linear', integration: { id: 'linear', name: 'Linear' } },
      { type: 'github-issues', label: 'GitHub Issues', integration: { id: 'github', name: 'GitHub' } },
      { type: 'azure-boards', label: 'Azure Boards', integration: { id: 'azure-devops', name: 'Azure DevOps' } },
      { type: 'monday', label: 'monday.com', integration: { id: 'monday', name: 'monday.com' } },
    ],
  },
  {
    label: 'Post a message',
    actions: [
      { type: 'slack', label: 'Slack', integration: { id: 'slack', name: 'Slack' } },
      { type: 'teams', label: 'Teams', integration: { id: 'teams', name: 'Microsoft Teams' } },
    ],
  },
  { label: 'Build', actions: [{ type: 'factory', label: 'Factory', integration: { id: 'factory', name: 'Factory' } }] },
]

const ALL: ActionDef[] = ACTION_GROUPS.flatMap((g) => g.actions)

export function actionDef(type: ActionType): ActionDef {
  return ALL.find((a) => a.type === type)!
}
