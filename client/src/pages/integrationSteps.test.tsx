// Action steps that use an integration: the picker, the "not connected"
// notice, the setup guide beside the form, and the form <-> payload round trip.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { GUIDES } from '../guides/guides'
import { ACTION_GROUPS } from '../lib/actions'
import { baseRoutes, mockFetch, renderAt, SESSION } from '../test/harness'
import type { Integration, Job } from '../lib/types'
import { integrationTemplate, integrationTemplateId } from './integrationTemplates'
import { emptyJob, emptyStep, fromJob, toPayload, type StepForm } from './jobForm'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const integration = (id: string, name: string, status: Integration['status']): Integration => ({
  id,
  name,
  description: '',
  setupUrl: 'https://example.com',
  setupLabel: 'Create a token',
  fields: [{ key: 'token', label: 'API token', secret: true }],
  status,
  connectedAt: null,
  lastTestAt: null,
  lastTestOk: null,
  lastTestMessage: null,
  scopes: { agents: [] },
})

describe('form and payload', () => {
  const configs = [
    { type: 'jira', jql: 'project = SHOP', limit: 20 },
    { type: 'linear', teamKey: 'ENG', labels: ['bug', 'p1'], states: ['Todo'] },
    { type: 'github-issues', repoUrl: 'https://github.com/northwind/storefront', labels: ['bug'] },
    { type: 'monday', boardId: '123', statusColumnId: 'status', groupId: 'topics', states: ['Stuck'], limit: 5 },
    { type: 'slack', channel: '#ops', message: '{{steps.issues.summary}}' },
  ] as const
  it.each(configs.map((c) => [c.type, c] as const))('keeps a %s step as it was saved', (_type, config) => {
    const steps = [{ id: 's', name: 'S', kind: 'action', when: 'on_success', retries: 0, config }] as unknown as Job['steps']
    const form = fromJob({ id: 'j', name: 'J', description: '', enabled: true, trigger: { kind: 'manual' }, steps } as unknown as Job)
    const r = toPayload(form)
    expect(r.ok && (r.payload['steps'] as Array<{ config: unknown }>)[0]!.config).toEqual(config)
  })

  const step = (patch: Partial<StepForm>) => toPayload({ ...emptyJob(), name: 'J', steps: [{ ...emptyStep('action', 0), ...patch }] })
  it('drops filters the chosen tracker does not take', () => {
    const r = step({ actionType: 'jira', jiraJql: 'project = SHOP', trackerLabels: 'bug', trackerStates: 'Todo' })
    expect(r.ok && (r.payload['steps'] as Array<{ config: unknown }>)[0]!.config).toEqual({ type: 'jira', jql: 'project = SHOP' })
  })
  it.each([
    [{ actionType: 'jira' }, /JQL/],
    [{ actionType: 'linear', linearTeamKey: 'my team' }, /team key/],
    [{ actionType: 'github-issues', issuesRepoUrl: 'northwind/storefront' }, /https:\/\/github\.com/],
    [{ actionType: 'monday', mondayBoardId: 'Roadmap', mondayStatusColumnId: 'status' }, /board id/],
    [{ actionType: 'linear', linearTeamKey: 'ENG', trackerLimit: '500' }, /1 to 200/],
    [{ actionType: 'slack', slackMessage: 'hi' }, /channel/],
  ] as Array<[Partial<StepForm>, RegExp]>)('asks for what is missing: %j', (patch, error) => {
    const r = step(patch)
    expect(r.ok).toBe(false)
    expect(!r.ok && r.errors.join(' ')).toMatch(error)
  })
})

describe('starter jobs', () => {
  it('exist for every guide that offers one, and for nothing else', () => {
    for (const g of GUIDES) expect(integrationTemplate(integrationTemplateId(g.id)) !== null, g.id).toBe(Boolean(g.use?.template))
    expect(integrationTemplate('plan-build-ship')).toBeNull()
  })
  // The editor has no field for a step's id, so a guide can only name the ones it hands out.
  it('are the only place a step has its own id: guides name steps as the editor numbers them', () => {
    const named = GUIDES.flatMap((g) => [...JSON.stringify(g).matchAll(/\{\{steps\.([^.}]+)/g)].map((m) => m[1]!))
    expect(named.length).toBeGreaterThan(0)
    expect(named.filter((id) => id !== emptyStep('action', 0).id)).toEqual([])
  })
  it('only need names filled in: the Jira one posts what it read', () => {
    const job = integrationTemplate(integrationTemplateId('jira'))!
    job.steps[1]!.slackChannel = '#bugs'
    const r = toPayload(job)
    expect(r.ok, JSON.stringify(r)).toBe(true)
    expect(job.steps[1]!.slackMessage).toContain(`{{steps.${job.steps[0]!.id}.summary}}`)
  })
})

describe('job editor', () => {
  const routes = (status: Integration['status'], extra = {}) =>
    baseRoutes({
      'GET /api/orgs/acme/backlog/sources': () => ({ sources: [] }),
      'POST /api/orgs/acme/policy/evaluate': () => ({ decisions: [] }),
      'GET /api/orgs/acme/integrations': () => ({ integrations: [integration('jira', 'Jira', status)] }),
      ...extra,
    })
  const pick = async (type: string) => fireEvent.change(await screen.findByLabelText('What it does'), { target: { value: type } })

  it('offers every action type, in groups', async () => {
    mockFetch(routes('connected'))
    renderAt('/o/acme/jobs/new')
    const select = await screen.findByLabelText('What it does')
    expect([...select.querySelectorAll('optgroup')].map((g) => g.label)).toEqual(ACTION_GROUPS.map((g) => g.label))
    expect(within(select).getByRole('option', { name: 'Jira' })).toBeTruthy()
  })

  it('says Jira is not connected, links to connect it, and notices once it is', async () => {
    let status: Integration['status'] = 'not_connected'
    mockFetch(routes('connected', { 'GET /api/orgs/acme/integrations': () => ({ integrations: [integration('jira', 'Jira', status)] }) }))
    renderAt('/o/acme/jobs/new')
    await pick('jira')
    const link = await screen.findByRole('link', { name: 'Connect Jira' })
    expect(link.getAttribute('href')).toBe('/o/acme/integrations?open=jira')
    expect(link.getAttribute('target')).toBe('_blank')
    status = 'connected'
    fireEvent.focus(window)
    expect(await screen.findByText('Jira is connected.')).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Connect Jira' })).toBeNull()
  })

  it('tells a member to ask an admin instead', async () => {
    const member = { ...SESSION, orgs: [{ ...SESSION.orgs[0]!, role: 'member' as const }] }
    mockFetch(routes('not_connected', { 'GET /api/auth/me': () => member, 'GET /api/orgs/acme': () => ({ org: { ...member.orgs[0], createdAt: '', limits: {} } }) }))
    renderAt('/o/acme/jobs/new')
    await pick('jira')
    expect(await screen.findByText(/Ask an org admin to connect it/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Connect Jira' })).toBeNull()
  })

  it('opens the guide beside the form without losing what was typed; Escape closes it', async () => {
    mockFetch(routes('connected'))
    renderAt('/o/acme/jobs/new')
    await pick('jira')
    fireEvent.change(screen.getByLabelText('JQL'), { target: { value: 'project = SHOP' } })
    fireEvent.click(screen.getByRole('button', { name: 'Setup guide' }))
    const guide = screen.getByRole('complementary', { name: 'Jira setup guide' })
    expect(within(guide).getByText('Site URL')).toBeTruthy()
    // It would replace the job being edited, so no starter job here.
    expect(within(guide).queryByRole('link', { name: 'Start a job from this example' })).toBeNull()
    expect((screen.getByLabelText('JQL') as HTMLTextAreaElement).value).toBe('project = SHOP')
    fireEvent.keyDown(guide, { key: 'Escape' })
    expect(screen.queryByRole('complementary', { name: 'Jira setup guide' })).toBeNull()
  })

  it('starts from a guide’s example job', async () => {
    mockFetch(routes('connected'))
    renderAt(`/o/acme/jobs/new?template=${integrationTemplateId('jira')}`)
    expect(((await screen.findByLabelText('JQL')) as HTMLTextAreaElement).value).toContain('type = Bug')
    expect((screen.getByLabelText('Channel') as HTMLInputElement).value).toBe('')
  })
})

describe('integrations page', () => {
  it('opens the one named in the link, with its guide next to the form', async () => {
    mockFetch(
      baseRoutes({
        'GET /api/orgs/acme/integrations': () => ({ integrations: [integration('slack', 'Slack', 'not_connected'), integration('jira', 'Jira', 'not_connected')] }),
        'GET /api/orgs/acme/mcp-servers': () => ({ servers: [] }),
      }),
    )
    renderAt('/o/acme/integrations?open=jira')
    const dialog = await screen.findByRole('dialog', { name: 'Jira' })
    fireEvent.change(within(dialog).getByLabelText('API token'), { target: { value: 'abc' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Setup guide' }))
    const guide = within(dialog).getByRole('complementary', { name: 'Jira setup guide' })
    expect(within(guide).getByRole('link', { name: 'Start a job from this example' }).getAttribute('href')).toBe('/o/acme/jobs/new?template=guide-jira')

    // Escape closes the guide first, then the dialog; the form keeps its text.
    fireEvent.keyDown(guide, { key: 'Escape' })
    expect(within(dialog).queryByRole('complementary')).toBeNull()
    expect((within(dialog).getByLabelText('API token') as HTMLInputElement).value).toBe('abc')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('public guides', () => {
  const signedOut = { 'GET /api/auth/me': () => [401, { error: 'Authentication required' }] as [number, unknown], 'GET /api/auth/providers': () => ({ oidc: null, signupOpen: true }) }

  it('lists every integration', async () => {
    mockFetch(signedOut)
    renderAt('/docs')
    const main = await screen.findByRole('main')
    const links = within(main).getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(links.filter((h) => h?.startsWith('/docs/integrations/')).sort()).toEqual(GUIDES.map((g) => `/docs/integrations/${g.id}`).sort())
  })

  it.each(GUIDES.map((g) => [g.name, g] as const))('has a page for %s', async (name, g) => {
    mockFetch(signedOut)
    renderAt(`/docs/integrations/${g.id}`)
    expect(await screen.findByRole('heading', { level: 1, name: `Connect ${name}` })).toBeTruthy()
    for (const f of g.fields) expect(screen.getByText(f.enter)).toBeTruthy()
  })

  it('answers an unknown integration with the 404 page', async () => {
    mockFetch(signedOut)
    renderAt('/docs/integrations/nope')
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy()
  })
})
