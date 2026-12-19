// Ready-made jobs for the setup guides: /jobs/new?template=guide-<integration>.
// They open in the editor unsaved, with only the names left to fill in.

import { emptyJob, emptyStep, type JobForm, type StepForm } from './jobForm'

const PREFIX = 'guide-'
export const integrationTemplateId = (integration: string) => `${PREFIX}${integration}`

const READERS: Record<string, { name: string; step: Partial<StepForm> }> = {
  jira: { name: 'Open Jira bugs to Slack', step: { name: 'Read open bugs', actionType: 'jira', jiraJql: 'project = SHOP AND type = Bug AND statusCategory != Done ORDER BY created DESC' } },
  linear: { name: 'Linear issues in progress to Slack', step: { name: 'Read issues in progress', actionType: 'linear', trackerStates: 'In Progress' } },
  github: { name: 'Open GitHub bugs to Slack', step: { name: 'Read open bugs', actionType: 'github-issues', trackerLabels: 'bug' } },
  monday: { name: 'monday.com items to Slack', step: { name: 'Read the board', actionType: 'monday', mondayStatusColumnId: 'status' } },
  'azure-devops': { name: 'Open work items to Slack', step: { name: 'Read open work items', actionType: 'azure-boards' } },
}

/** The job for a `?template=` value, or null when it isn't one of these. */
export function integrationTemplate(template: string | null): JobForm | null {
  if (!template?.startsWith(PREFIX)) return null
  const id = template.slice(PREFIX.length)

  const reader = READERS[id]
  if (reader) {
    const read: StepForm = { ...emptyStep('action', 0), id: 'issues', ...reader.step }
    const post: StepForm = { ...emptyStep('action', 1), id: 'post', name: 'Post to Slack', actionType: 'slack', slackMessage: '*{{steps.issues.count}} open*\n{{steps.issues.summary}}' }
    return { ...emptyJob(), name: reader.name, triggerKind: 'cron', steps: [read, post] }
  }

  if (id === 'slack' || id === 'teams') {
    // A failed step's output keeps the status code; its error text isn't available to later steps.
    const message = 'The health check failed. Status: {{steps.health.statusCode}}'
    const check: StepForm = { ...emptyStep('action', 0), id: 'health', name: 'Check health', actionType: 'http', expectStatus: '200' }
    const post: StepForm = {
      ...emptyStep('action', 1),
      id: 'post',
      when: 'on_failure',
      ...(id === 'slack' ? { name: 'Post to Slack', actionType: 'slack' as const, slackMessage: message } : { name: 'Post to Teams', actionType: 'teams' as const, teamsMessage: message }),
    }
    return { ...emptyJob(), name: 'Health check', triggerKind: 'cron', cronExpr: '*/15 * * * *', steps: [check, post] }
  }
  return null
}
