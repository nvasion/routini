// ─────────────────────────────────────────────────────────────────────────────
// Slack action: post a message as the org's Slack app (chat.postMessage).
// docs.slack.dev/reference/methods/chat.postMessage
//
// Slack answers 200 for nearly everything and puts the outcome in the body's
// `ok` and `error`. The errors people hit while setting it up get a message
// that says what to do.
// ─────────────────────────────────────────────────────────────────────────────

import { getIntegrationCredentials } from '../repos/integrations.js'
import type { FetchFn } from '../integrations/providers.js'
import type { ActionConfig } from './spec.js'
import type { StepContext, StepResult } from './types.js'

const POST_URL = 'https://slack.com/api/chat.postMessage'
const TIMEOUT_MS = 30_000
/** Slack cuts text off at 40,000 characters. */
const MAX_TEXT = 39_000

interface SlackAnswer {
  ok?: unknown
  error?: unknown
}

function explain(code: string, channel: string): string {
  switch (code) {
    case 'not_in_channel':
      return `The Slack app is not in ${channel}. In that channel, type /invite and pick the app, or give the app the chat:write.public scope.`
    case 'channel_not_found':
      return `Slack can't find the channel ${channel}. Use the channel ID (channel name -> About -> Channel ID). A private channel also needs the app invited.`
    case 'is_archived':
      return `The Slack channel ${channel} is archived`
    case 'missing_scope':
      return 'The Slack app needs the chat:write scope. Add it under OAuth & Permissions, then reinstall the app.'
    case 'invalid_auth':
    case 'not_authed':
    case 'account_inactive':
    case 'token_revoked':
    case 'token_expired':
      return 'Slack did not accept the bot token. Paste a new one in Integrations -> Slack.'
    case 'ratelimited':
    case 'rate_limited':
      return 'Slack is rate limiting this app. Try again in a minute.'
    default:
      return `Slack did not post the message (${/^[a-z_]{1,60}$/.test(code) ? code : 'unknown error'})`
  }
}

export async function runSlackAction(ctx: StepContext, cfg: Extract<ActionConfig, { type: 'slack' }>, opts: { fetchImpl?: FetchFn } = {}): Promise<StepResult> {
  const creds = await ctx.app.db.org(ctx.org.id, (q) => getIntegrationCredentials(q, ctx.app.box, ctx.org.id, 'slack'))
  const token = creds['botToken']
  if (!token) return { status: 'failed', error: 'The Slack integration is not connected (Integrations -> Slack)' }
  ctx.addSecret(token)

  const fetchImpl = opts.fetchImpl ?? (fetch as FetchFn)
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const text = cfg.message.length > MAX_TEXT ? `${cfg.message.slice(0, MAX_TEXT)}\n(cut off: the message was too long for Slack)` : cfg.message

  let status: number
  let body: SlackAnswer | null
  try {
    const res = await fetchImpl(POST_URL, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.any([ctx.signal, timeout]),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
      // A list of issues would otherwise unfurl into a preview per link.
      body: JSON.stringify({ channel: cfg.channel, text, unfurl_links: false, unfurl_media: false }),
    })
    status = res.status
    body = (await res.json().catch(() => null)) as SlackAnswer | null
  } catch (err) {
    if (ctx.signal.aborted) throw err
    return { status: 'failed', error: timeout.aborted ? 'Slack did not answer in time' : 'Could not reach Slack' }
  }

  if (status === 429) return { status: 'failed', error: explain('ratelimited', cfg.channel) }
  if (!body || typeof body !== 'object' || (status !== 200 && typeof body.error !== 'string')) return { status: 'failed', error: `Slack returned status ${status}` }
  if (body.ok !== true) return { status: 'failed', error: explain(String(body.error ?? ''), cfg.channel) }

  await ctx.log(`Posted to Slack ${cfg.channel}`)
  return { status: 'succeeded', output: { posted: true } }
}
