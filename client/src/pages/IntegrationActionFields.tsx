// The parts of an Action step that use an integration: whether it's connected,
// its setup guide, and the fields for Jira, Linear, GitHub Issues, monday and Slack.

import type { ReactNode } from 'react'
import { Field } from '../components/ui'
import { actionDef } from '../lib/actions'
import type { Integration } from '../lib/types'
import type { StepForm } from './jobForm'

/**
 * Says so when the step's integration isn't connected, so it isn't a failed
 * run that tells you. `integrations` is null until the list has loaded.
 */
export function IntegrationNotice(props: { actionType: StepForm['actionType']; integrations: Integration[] | null; integrationsHref: string; canConnect: boolean; onGuide: (id: string) => void }) {
  const needed = actionDef(props.actionType).integration
  if (!needed) return null
  const status = props.integrations?.find((i) => i.id === needed.id)?.status
  const guide = (
    <button type="button" className="btn" onClick={() => props.onGuide(needed.id)}>
      Setup guide
    </button>
  )
  if (status === 'not_connected' || status === 'error') {
    return (
      <div className="banner info integration-notice" role="status">
        <span>
          {status === 'error'
            ? `The last connection test for ${needed.name} failed, so this step may too.`
            : `${needed.name} isn’t connected yet, so this step would fail.${props.canConnect ? '' : ' Ask an org admin to connect it.'}`}
        </span>
        <span className="inline">
          {props.canConnect && (
            // A new tab, so the unsaved job stays open. The editor rechecks when you come back.
            <a className="btn primary" href={`${props.integrationsHref}?open=${needed.id}`} target="_blank" rel="noreferrer">
              {status === 'error' ? 'Check the connection' : `Connect ${needed.name}`}
            </a>
          )}
          {guide}
        </span>
      </div>
    )
  }
  return (
    <div className="inline integration-notice">
      <span className="hint">{status === 'connected' ? `${needed.name} is connected.` : `Uses the ${needed.name} integration.`}</span>
      {guide}
    </div>
  )
}

interface FieldsProps {
  step: StepForm
  set: (patch: Partial<StepForm>) => void
}

/** Labels, statuses and how many: the filters the work item steps share. */
function Filters({ step: s, set, labels = true, statusHint }: FieldsProps & { labels?: boolean; statusHint: string }) {
  return (
    <div className="row">
      {labels && (
        <Field label="Labels (optional)" hint="Comma separated. An item needs every one.">
          {(id) => <input id={id} className="input" value={s.trackerLabels} placeholder="bug" onChange={(e) => set({ trackerLabels: e.target.value })} />}
        </Field>
      )}
      <Field label="Statuses (optional)" hint={statusHint}>
        {(id) => <input id={id} className="input" value={s.trackerStates} onChange={(e) => set({ trackerStates: e.target.value })} />}
      </Field>
      <Limit step={s} set={set} />
    </div>
  )
}

function Limit({ step: s, set }: FieldsProps) {
  return (
    <Field label="Limit" hint="1 to 200. Blank means 50.">
      {(id) => <input id={id} className="input" inputMode="numeric" placeholder="50" value={s.trackerLimit} onChange={(e) => set({ trackerLimit: e.target.value })} />}
    </Field>
  )
}

/** What later steps can use. */
export function ItemsOutputHint({ stepId }: { stepId: string }) {
  const ref = (name: string): ReactNode => <code>{`{{steps.${stepId}.${name}}}`}</code>
  return (
    <span className="hint">
      Later steps can use {ref('summary')} (one line per item), {ref('count')} and {ref('items')}.
    </span>
  )
}

/** Null for action types whose fields live in the editor itself. */
export function IntegrationActionFields({ step: s, set, stepId }: FieldsProps & { stepId: string }) {
  switch (s.actionType) {
    case 'jira':
      return (
        <>
          <Field label="JQL" hint="Build the query in Jira’s issue search, then paste it here. It needs at least one filter, such as a project.">
            {(id) => (
              <textarea id={id} className="textarea mono" rows={2} value={s.jiraJql} placeholder="project = SHOP AND statusCategory != Done ORDER BY created DESC" onChange={(e) => set({ jiraJql: e.target.value })} />
            )}
          </Field>
          <div className="row">
            <Limit step={s} set={set} />
          </div>
          <ItemsOutputHint stepId={stepId} />
        </>
      )
    case 'linear':
      return (
        <>
          <Field label="Team key" hint="The letters in front of an issue’s number: ENG for ENG-123.">
            {(id) => <input id={id} className="input mono" value={s.linearTeamKey} placeholder="ENG" onChange={(e) => set({ linearTeamKey: e.target.value })} />}
          </Field>
          <Filters step={s} set={set} statusHint="Comma separated, e.g. Todo, In Progress. Blank means all." />
          <ItemsOutputHint stepId={stepId} />
        </>
      )
    case 'github-issues':
      return (
        <>
          <Field label="Repository">
            {(id) => <input id={id} className="input" value={s.issuesRepoUrl} placeholder="https://github.com/northwind/storefront" onChange={(e) => set({ issuesRepoUrl: e.target.value })} />}
          </Field>
          <Filters step={s} set={set} statusHint="open, closed, or a status: label’s value. Blank means open issues." />
          <ItemsOutputHint stepId={stepId} />
        </>
      )
    case 'monday':
      return (
        <>
          <div className="row">
            <Field label="Board id" hint="The number after /boards/ in the board’s address.">
              {(id) => <input id={id} className="input mono" inputMode="numeric" value={s.mondayBoardId} placeholder="1234567890" onChange={(e) => set({ mondayBoardId: e.target.value })} />}
            </Field>
            <Field label="Status column id" hint="Its id, not its title. The setup guide shows where to find it.">
              {(id) => <input id={id} className="input mono" value={s.mondayStatusColumnId} placeholder="status" onChange={(e) => set({ mondayStatusColumnId: e.target.value })} />}
            </Field>
            <Field label="Group id (optional)">{(id) => <input id={id} className="input mono" value={s.mondayGroupId} onChange={(e) => set({ mondayGroupId: e.target.value })} />}</Field>
          </div>
          <Filters step={s} set={set} labels={false} statusHint="Comma separated, e.g. Working on it, Stuck. Blank means all." />
          <ItemsOutputHint stepId={stepId} />
        </>
      )
    case 'slack':
      return (
        <>
          <Field label="Channel" hint="The channel ID is the safest: it’s at the bottom of the channel’s About tab. Invite the app to the channel first.">
            {(id) => <input id={id} className="input mono" value={s.slackChannel} placeholder="C0123456789 or #ops" onChange={(e) => set({ slackChannel: e.target.value })} />}
          </Field>
          <Field label="Message" hint="Slack formatting works (*bold*, `code`), and so do {{...}} values from earlier steps.">
            {(id) => (
              <textarea id={id} className="textarea" rows={4} value={s.slackMessage} placeholder={'{{steps.step-1.count}} open bugs\n{{steps.step-1.summary}}'} onChange={(e) => set({ slackMessage: e.target.value })} />
            )}
          </Field>
        </>
      )
    default:
      return null
  }
}
