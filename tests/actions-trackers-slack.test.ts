// Jira, Linear, GitHub Issues, monday and Slack actions: spec validation, the
// requests they send, what later steps get, and what a person sees when the
// integration is missing, the token is bad or Slack says no.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { makeTestApp, type TestApp, type TestUser } from './helpers/testApp'
import { Worker } from '../server/src/engine/worker'
import type { FetchFn } from '../server/src/integrations/providers'

const TOKEN = 'tracker-SECRET-token'

let t: TestApp
let u: TestUser
const base = () => `/api/orgs/${u.orgSlug}`
const calls: Array<{ url: string; init: RequestInit }> = []
let respond: (url: string, init: RequestInit) => Response
const integrationFetch: FetchFn = async (url, init) => {
  calls.push({ url, init: init ?? {} })
  return respond(url, init ?? {})
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const createJob = (steps: unknown[]) => u.post(`${base()}/jobs`, { name: 'J', steps })
const step = (config: Record<string, unknown>, id = 'read') => ({ id, kind: 'action', config })
async function run(steps: unknown[]) {
  const job = await createJob(steps)
  expect(job.status, JSON.stringify(job.body)).toBe(201)
  const r = (await u.post(`${base()}/jobs/${job.body.job.id}/run`)).body.run as { number: number; id: string }
  await new Worker(t.ctx, t.ctx.engine, { heartbeatMs: 20 }).drain()
  const detail = (await u.get(`${base()}/runs/${r.number}`)).body
  const events = (await u.get(`${base()}/runs/${r.id}/events`)).body.events
  // No credential ever reaches run state.
  expect(JSON.stringify({ detail, events })).not.toContain(TOKEN)
  return detail
}
const connect = async (id: string, credentials: Record<string, string>) => expect((await u.put(`${base()}/integrations/${id}`, { credentials })).status).toBe(200)
const sent = (i: number) => JSON.parse(String(calls[i]!.init.body))
const header = (i: number, name: string) => (calls[i]!.init.headers as Record<string, string>)[name]

beforeEach(async () => {
  calls.length = 0
  respond = (url) => {
    throw new Error(`unexpected fetch to ${url}`)
  }
  // Self-host mode: the Jira site check would otherwise do a real DNS lookup.
  t = await makeTestApp({ engine: { actions: { integrationFetch } } })
  t.ctx.config.mode = 'selfhost'
  u = await t.signup('trackers@example.com')
})
afterEach(() => t.close())

describe('validation', () => {
  const cases: Array<[string, Record<string, unknown>, RegExp]> = [
    ['jira without jql', { type: 'jira' }, /config\.jql/],
    ['jira with too high a limit', { type: 'jira', jql: 'project = SHOP', limit: 201 }, /config\.limit/],
    ['linear with a bad team key', { type: 'linear', teamKey: 'not a key' }, /config\.teamKey/],
    ['github with another host', { type: 'github-issues', repoUrl: 'https://gitlab.com/northwind/storefront' }, /config\.repoUrl/],
    ['github with labels that are not a list', { type: 'github-issues', repoUrl: 'https://github.com/northwind/storefront', labels: 'bug' }, /config\.labels/],
    ['monday with a board name', { type: 'monday', boardId: 'Roadmap', statusColumnId: 'status' }, /config\.boardId/],
    ['monday without a status column', { type: 'monday', boardId: '123' }, /config\.statusColumnId/],
    ['monday with an empty status', { type: 'monday', boardId: '123', statusColumnId: 'status', states: [''] }, /config\.states/],
    ['slack without a message', { type: 'slack', channel: '#ops' }, /config\.message/],
    ['slack with a spaced channel', { type: 'slack', channel: 'ops team', message: 'hi' }, /config\.channel/],
  ]
  it.each(cases)('rejects %s', async (_name, config, error) => {
    const res = await createJob([step(config)])
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(error)
  })
})

describe('reading trackers', () => {
  it('reads Jira issues, without their bodies', async () => {
    await connect('jira', { siteUrl: 'https://northwind.example', email: 'ops@northwind.example', apiToken: TOKEN })
    respond = () =>
      json({
        issues: [
          { key: 'SHOP-12', fields: { summary: 'Checkout\nfails', status: { name: 'In Progress' }, labels: ['bug'], description: { content: [{ type: 'text', text: 'long body' }] } } },
          { key: 'SHOP-9', fields: { summary: 'Slow search', status: { name: 'To Do' }, labels: [] } },
        ],
      })
    const detail = await run([step({ type: 'jira', jql: 'project = SHOP' })])
    expect(detail.run.status).toBe('succeeded')
    expect(new URL(calls[0]!.url).searchParams.get('jql')).toBe('project = SHOP')
    const out = detail.steps[0].output
    expect(out.count).toBe(2)
    expect(out.items[0]).toEqual({ id: 'SHOP-12', title: 'Checkout\nfails', state: 'In Progress', labels: ['bug'], url: 'https://northwind.example/browse/SHOP-12' })
    expect(out.summary).toBe(
      '- SHOP-12 Checkout fails (In Progress) https://northwind.example/browse/SHOP-12\n- SHOP-9 Slow search (To Do) https://northwind.example/browse/SHOP-9',
    )
  })

  it('fills templates in the JQL', async () => {
    await connect('jira', { siteUrl: 'https://northwind.example', email: 'ops@northwind.example', apiToken: TOKEN })
    respond = () => json({ issues: [] })
    const detail = await run([step({ type: 'jira', jql: 'project = SHOP AND summary ~ "{{trigger.kind}}"' })])
    expect(new URL(calls[0]!.url).searchParams.get('jql')).toBe('project = SHOP AND summary ~ "manual"')
    expect(detail.steps[0].output).toEqual({ count: 0, items: [], summary: 'No items matched.' })
  })

  it('keeps paging Linear until enough issues match the status, and names them by identifier', async () => {
    await connect('linear', { apiKey: TOKEN })
    const issue = (n: number, state: string) => ({ id: `uuid-${n}`, identifier: `ENG-${n}`, title: `Issue ${n}`, url: `https://linear.app/i/${n}`, state: { name: state }, labels: { nodes: [] } })
    respond = (_url, init) => {
      const { after } = JSON.parse(String(init.body)).variables
      return after
        ? json({ data: { issues: { nodes: [issue(3, 'Todo'), issue(4, 'Todo')], pageInfo: { hasNextPage: true, endCursor: 'c2' } } } })
        : json({ data: { issues: { nodes: [issue(1, 'Done'), issue(2, 'todo')], pageInfo: { hasNextPage: true, endCursor: 'c1' } } } })
    }
    const detail = await run([step({ type: 'linear', teamKey: 'ENG', states: ['Todo'], limit: 2 })])
    expect(detail.steps[0].output.items.map((i: { id: string }) => i.id)).toEqual(['ENG-2', 'ENG-3'])
    expect(calls).toHaveLength(2)
    expect(header(0, 'authorization')).toBe(TOKEN)
  })

  it('reads open GitHub issues by default, and never pull requests', async () => {
    await connect('github', { token: TOKEN })
    respond = () =>
      json([
        { number: 7, title: 'Fix login', state: 'open', html_url: 'https://github.com/northwind/storefront/issues/7', labels: [{ name: 'bug' }] },
        { number: 8, title: 'A PR', state: 'open', pull_request: {}, labels: [] },
      ])
    const detail = await run([step({ type: 'github-issues', repoUrl: 'https://github.com/northwind/storefront', labels: ['bug'] })])
    const q = new URL(calls[0]!.url).searchParams
    expect([q.get('state'), q.get('labels')]).toEqual(['open', 'bug'])
    expect(detail.steps[0].output.summary).toBe('- #7 Fix login (open) https://github.com/northwind/storefront/issues/7')
  })

  it('asks GitHub for closed issues too when statuses are given', async () => {
    await connect('github', { token: TOKEN })
    respond = () => json([{ number: 7, title: 'Old', state: 'closed', html_url: 'https://github.com/n/s/issues/7', labels: [] }, { number: 6, title: 'New', state: 'open', html_url: 'https://github.com/n/s/issues/6', labels: [] }])
    const detail = await run([step({ type: 'github-issues', repoUrl: 'https://github.com/northwind/storefront', states: ['Closed'] })])
    expect(new URL(calls[0]!.url).searchParams.get('state')).toBe('all')
    expect(detail.steps[0].output.items.map((i: { id: string }) => i.id)).toEqual(['7'])
  })

  it('reads a monday board, filtered by status', async () => {
    await connect('monday', { apiToken: TOKEN })
    const item = (id: string, name: string, text: string) => ({ id, name, url: `https://northwind.monday.com/boards/1/pulses/${id}`, group: { id: 'g' }, column_values: [{ id: 'status', text }] })
    respond = () => json({ data: { boards: [{ items_page: { items: [item('11', 'Ship labels', 'Working on it'), item('12', 'Done thing', 'Done')] } }] } })
    const detail = await run([step({ type: 'monday', boardId: '1234567890', statusColumnId: 'status', states: ['working on it'] })])
    expect(sent(0).variables).toEqual({ boardId: '1234567890' })
    expect(detail.steps[0].output.summary).toBe('- Ship labels (Working on it) https://northwind.monday.com/boards/1/pulses/11')
  })
})

describe('when a tracker cannot be read', () => {
  it.each([
    ['Jira', { type: 'jira', jql: 'project = SHOP' }],
    ['Linear', { type: 'linear', teamKey: 'ENG' }],
    ['GitHub', { type: 'github-issues', repoUrl: 'https://github.com/northwind/storefront' }],
    ['monday.com', { type: 'monday', boardId: '1', statusColumnId: 'status' }],
    ['Slack', { type: 'slack', channel: '#ops', message: 'hi' }],
  ])('says %s is not connected, and sends nothing', async (name, config) => {
    const detail = await run([step(config)])
    expect(detail.run.status).toBe('failed')
    expect(detail.steps[0].error).toContain(`The ${name} integration is not connected`)
    expect(calls).toHaveLength(0)
  })

  it("passes on the tracker's own reason", async () => {
    await connect('jira', { siteUrl: 'https://northwind.example', email: 'ops@northwind.example', apiToken: TOKEN })
    respond = () => json({ errorMessages: ["The value 'SHOPP' does not exist for the field 'project'."] }, 400)
    expect((await run([step({ type: 'jira', jql: 'project = SHOPP' })])).steps[0].error).toBe("Jira API error: The value 'SHOPP' does not exist for the field 'project'.")
  })

  it('says it could not reach the tracker on a network error', async () => {
    await connect('linear', { apiKey: TOKEN })
    respond = () => {
      throw new TypeError('fetch failed')
    }
    expect((await run([step({ type: 'linear', teamKey: 'ENG' })])).steps[0].error).toBe('Could not reach Linear')
  })
})

describe('slack', () => {
  beforeEach(() => connect('slack', { botToken: TOKEN }))

  it('posts an earlier step’s items, with Slack’s control characters escaped in values only', async () => {
    await connect('github', { token: TOKEN })
    respond = (url) =>
      url.startsWith('https://api.github.com')
        ? json([{ number: 1, title: '<!channel> R&D', state: 'open', html_url: 'https://github.com/n/s/issues/1', labels: [] }])
        : json({ ok: true })
    const detail = await run([
      step({ type: 'github-issues', repoUrl: 'https://github.com/northwind/storefront' }, 'issues'),
      step({ type: 'slack', channel: 'C0123456789', message: '<https://northwind.example|Open issues>: {{steps.issues.count}}\n{{steps.issues.summary}}' }, 'post'),
    ])
    expect(detail.run.status).toBe('succeeded')
    expect(calls[1]!.url).toBe('https://slack.com/api/chat.postMessage')
    expect(header(1, 'Authorization')).toBe(`Bearer ${TOKEN}`)
    expect(sent(1)).toEqual({
      channel: 'C0123456789',
      text: '<https://northwind.example|Open issues>: 1\n- #1 &lt;!channel&gt; R&amp;D (open) https://github.com/n/s/issues/1',
      unfurl_links: false,
      unfurl_media: false,
    })
    expect(detail.steps[1].output).toEqual({ posted: true })
  })

  it.each([
    ['not_in_channel', /not in #ops.*\/invite/],
    ['channel_not_found', /can't find the channel #ops/],
    ['missing_scope', /chat:write/],
    ['invalid_auth', /did not accept the bot token/],
    ['some_new_error', /\(some_new_error\)/],
  ])('explains %s', async (error, message) => {
    respond = () => json({ ok: false, error })
    const detail = await run([step({ type: 'slack', channel: '#ops', message: 'hi' })])
    expect(detail.run.status).toBe('failed')
    expect(detail.steps[0].error).toMatch(message)
  })

  it('fails on an answer that is not from the Slack API', async () => {
    respond = () => new Response('<html>', { status: 502 })
    expect((await run([step({ type: 'slack', channel: '#ops', message: 'hi' })])).steps[0].error).toBe('Slack returned status 502')
  })
})
