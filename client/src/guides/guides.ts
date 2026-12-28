// Setup guides, one per integration. The console's side panel and the public
// /docs/integrations pages both render these, so there is one text to keep
// true. tests/integration-guides.test.ts checks them against the server's
// catalog: every connectable integration has a guide, and the field names match.
//
// Click paths were checked against each provider's docs in December 2026.
// Provider menus move; when one does, fix it here.

export type GuideGroup = 'work' | 'messages' | 'code' | 'ops'

export interface Guide {
  /** The catalog id (server/src/integrations/catalog.ts), also the URL. */
  id: string
  name: string
  group: GuideGroup
  /** One sentence: what connecting it gives you. */
  lead: string
  /** Where it shows up in Routini once connected. */
  unlocks: string[]
  /** Who can do this, or what to have ready. */
  before?: string
  link: { label: string; url: string }
  steps: string[]
  /** What to allow, by what you want to do with it. */
  permissions?: Array<{ to: string; pick: string }>
  /** Keys match the catalog's fields. */
  fields: Array<{ key: string; label: string; enter: string }>
  /** What Test connection proves, and what it doesn't. */
  test: string
  /** How to use it in a job. `template`: there is a ready-made job for it (pages/integrationTemplates.ts). */
  use?: { title: string; steps: string[]; code?: string; template?: boolean }
  problems?: Array<{ says: string; fix: string }>
}

export const GUIDE_GROUPS: Array<{ id: GuideGroup; title: string; body: string }> = [
  { id: 'work', title: 'Work items', body: 'Read issues into a job with an Action step, or sync them as a backlog that agents work through.' },
  { id: 'messages', title: 'Messages', body: 'Post what a job found or did to a channel.' },
  { id: 'code', title: 'Code and builds', body: 'Where agents get the code, and where their work goes.' },
  { id: 'ops', title: 'Servers, incidents and everything else', body: 'Access for agents while they diagnose, fix and look things up.' },
]

const AGENTS = 'Agent steps: the agents you allow can use it'
const BACKLOG = 'Backlog: sync items and let agents work through them'

export const GUIDES: Guide[] = [
  // ── Work items ────────────────────────────────────────────────────────────
  {
    id: 'jira',
    name: 'Jira',
    group: 'work',
    lead: 'Read Jira Cloud issues into a job, sync them as a backlog, and let agents look them up.',
    unlocks: ['Action step “Jira”: reads the issues a JQL query matches', BACKLOG, AGENTS],
    before: 'You need a Jira Cloud account that can see the projects you want to read. You don’t need to be an admin. The token sees exactly what that account sees.',
    link: { label: 'Open Atlassian API tokens', url: 'https://id.atlassian.com/manage-profile/security/api-tokens' },
    steps: [
      'Open the link above and choose Create API token. Don’t pick Create API token with scopes: Atlassian documents those for a different address, and Routini calls your site directly.',
      'Name it “Routini” and pick an expiration date. Atlassian allows one year at most, so put the renewal in your calendar.',
      'Choose Create, then Copy to clipboard.',
    ],
    fields: [
      { key: 'siteUrl', label: 'Site URL', enter: 'The address you open Jira at, for example https://northwind.atlassian.net' },
      { key: 'email', label: 'Account email', enter: 'The email of the Atlassian account that made the token' },
      { key: 'apiToken', label: 'API token', enter: 'The token you copied' },
    ],
    test: 'It signs in to your site as that account. It doesn’t check that the account can see a particular project.',
    use: {
      title: 'Post open bugs to Slack every morning',
      steps: [
        'Add an Action step, choose Jira, and enter the JQL. It’s easiest to build the query in Jira’s own issue search first, then copy it.',
        'Under the fields, the step lists what later steps can use. For a job’s first step that’s {{steps.step-1.summary}} (one line per issue), {{steps.step-1.count}} and {{steps.step-1.items}}.',
        'Add a second Action step, choose Slack, and put {{steps.step-1.summary}} in the message.',
      ],
      code: 'project = SHOP AND type = Bug AND statusCategory != Done ORDER BY created DESC',
      template: true,
    },
    problems: [
      { says: 'Jira API returned status 401', fix: 'The email and token don’t belong together, or the token has expired. Make a new token with the account whose email you entered.' },
      { says: 'Unbounded JQL queries are not allowed here', fix: 'The query has no filter. Add one, such as project = SHOP.' },
      { says: 'No items matched, but you expected some', fix: 'Run the same JQL in Jira as that account. If it’s empty there too, the account can’t see the project.' },
    ],
  },
  {
    id: 'linear',
    name: 'Linear',
    group: 'work',
    lead: 'Read a Linear team’s issues into a job, sync them as a backlog, and let agents look them up.',
    unlocks: ['Action step “Linear”: reads a team’s issues, filtered by label and status', BACKLOG, AGENTS],
    before: 'Any member can make a key, unless a workspace admin has turned that off (Settings → Administration → API).',
    link: { label: 'Open Linear security settings', url: 'https://linear.app/settings/account/security' },
    steps: [
      'In Linear, go to Settings → Account → Security & Access and find Personal API keys.',
      'Create a key and name it “Routini”. You can limit it to the teams you need.',
      'Choose its permissions (below), then copy the key.',
    ],
    permissions: [
      { to: 'Read issues in a job', pick: 'Read' },
      { to: 'Sync a backlog, which also writes status and comments back', pick: 'Read and Write' },
    ],
    fields: [{ key: 'apiKey', label: 'API key', enter: 'The key you copied' }],
    test: 'It asks Linear who the key belongs to. It doesn’t check which teams the key can see.',
    use: {
      title: 'Post what’s in progress to Slack',
      steps: [
        'Add an Action step and choose Linear.',
        'Enter the team key: the letters before the number in an issue’s name, so ENG for ENG-123.',
        'Keep only some labels or statuses if you like.',
        'Add a Slack step and put the summary in its message: {{steps.step-1.summary}} if Linear is the job’s first step.',
      ],
      template: true,
    },
    problems: [
      { says: 'Authentication required', fix: 'The key was revoked, or part of it is missing. Make a new one.' },
      { says: 'No items matched, but the team has issues', fix: 'Check that the key isn’t limited to other teams, and that the statuses are spelled as they are in Linear.' },
    ],
  },
  {
    id: 'monday',
    name: 'monday.com',
    group: 'work',
    lead: 'Read a monday.com board into a job, sync it as a backlog, and let agents look items up.',
    unlocks: ['Action step “monday.com”: reads a board’s items, filtered by group and status', BACKLOG, AGENTS],
    before: 'The token has the same access as the person who makes it, so use an account that can see the board.',
    link: { label: 'Open monday.com', url: 'https://monday.com' },
    steps: [
      'In monday.com, click your profile picture and choose Developers. The Developer Center opens.',
      'Open API token, choose Show, and copy it. Don’t choose Regenerate if something else uses the token: that stops the old one at once.',
    ],
    fields: [{ key: 'apiToken', label: 'API token', enter: 'The token you copied' }],
    test: 'It asks monday.com who the token belongs to. It doesn’t open a board.',
    use: {
      title: 'Post a board’s items to Slack',
      steps: [
        'Open the board in a browser. The number after /boards/ in the address is the board id.',
        'Find the status column’s id: click your profile picture, open monday.labs, and turn on Developer mode. Back on the board, the menu next to the column’s title shows its id, often “status”.',
        'Add an Action step, choose monday.com, and enter both ids.',
        'Add a Slack step and put the summary in its message: {{steps.step-1.summary}} if monday.com is the job’s first step.',
      ],
      template: true,
    },
    problems: [
      { says: 'Not Authenticated', fix: 'The token was regenerated. Copy the current one from the Developer Center.' },
      { says: 'The items have no status', fix: 'The status column id is wrong. Use the column’s id, not its title.' },
      { says: 'Items are missing from a large board', fix: 'Routini reads a board’s first 500 items. Move the ones you need to a smaller board.' },
    ],
  },
  {
    id: 'azure-devops',
    name: 'Azure DevOps',
    group: 'work',
    lead: 'Read Azure Boards work items into a job, sync them as a backlog, and give agents access to Repos and Pipelines.',
    unlocks: ['Action step “Azure Boards”: reads the work items a WIQL query matches', BACKLOG, AGENTS],
    before: 'Some organizations restrict personal access tokens. If you can’t create one, ask an organization owner.',
    link: { label: 'Open Azure DevOps', url: 'https://dev.azure.com' },
    steps: [
      'Sign in at dev.azure.com and open your organization.',
      'Open user settings next to your picture, choose Personal access tokens, then New Token.',
      'Name it “Routini”, select the one organization you want to read, and set an expiration date.',
      'Choose the scopes below, then Create, and copy the token.',
    ],
    permissions: [
      { to: 'Read work items in a job', pick: 'Work Items: read' },
      { to: 'Sync a backlog, which also writes status and comments back', pick: 'Work Items: read and write' },
      { to: 'Let agents read code', pick: 'Code: read, as well' },
    ],
    fields: [
      { key: 'organization', label: 'Organization', enter: 'Only the name from the address: northwind for dev.azure.com/northwind' },
      { key: 'pat', label: 'Personal access token', enter: 'The token you copied' },
    ],
    test: 'It checks the token against your organization. It doesn’t check a particular project.',
    use: {
      title: 'Post open work items to Slack',
      steps: [
        'Add an Action step, choose Azure Boards, and enter the project name.',
        'Leave the query empty for every open work item, newest change first, or paste your own WIQL.',
        'Add a Slack or Teams step and put the summary in its message: {{steps.step-1.summary}} if Azure Boards is the job’s first step.',
      ],
      code: "SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.WorkItemType] = 'Bug' AND [System.State] <> 'Closed'",
      template: true,
    },
    problems: [
      { says: 'Azure DevOps did not accept the token (sign-in page returned)', fix: 'The token expired, was revoked, or belongs to another organization.' },
      { says: 'Azure DevOps query failed (HTTP 404)', fix: 'Check the project name. It must match exactly, spaces included.' },
    ],
  },

  // ── Messages ──────────────────────────────────────────────────────────────
  {
    id: 'slack',
    name: 'Slack',
    group: 'messages',
    lead: 'Post messages to Slack channels from a job, and let agents read and write there.',
    unlocks: ['Action step “Slack”: posts a message to a channel', AGENTS],
    before: 'Your workspace may need an admin to approve new apps.',
    link: { label: 'Create a Slack app', url: 'https://api.slack.com/apps?new_app=1' },
    steps: [
      'Open the link above, create an app, name it “Routini”, and pick your workspace.',
      'In the app’s menu, open OAuth & Permissions and scroll to Scopes. Under Bot Token Scopes, choose Add an OAuth Scope and add the ones below.',
      'At the top of the same page, choose Install to Workspace, then Allow.',
      'Copy the bot token from that page. It starts with xoxb-.',
      'In Slack, open the channel and type /invite @Routini, so the app may post there.',
    ],
    permissions: [
      { to: 'Post to channels the app was invited to', pick: 'chat:write' },
      { to: 'Post to any public channel without an invite', pick: 'chat:write.public, as well' },
      { to: 'Let agents read a public channel', pick: 'channels:read and channels:history, as well' },
    ],
    fields: [{ key: 'botToken', label: 'Bot token', enter: 'The token that starts with xoxb-' }],
    test: 'It checks the token. It doesn’t post anything, so it can’t tell whether the app is in your channel.',
    use: {
      title: 'Tell a channel when a health check fails',
      steps: [
        'Add an Action step, choose Slack, and enter the channel. The channel ID is the safest: click the channel’s name and look at the bottom of About.',
        'Write the message. {{...}} takes values from earlier steps, and Slack formatting such as *bold* works.',
        'To post only when something broke, set the step to run on failure.',
      ],
      template: true,
    },
    problems: [
      { says: 'The Slack app is not in #channel', fix: 'Type /invite @Routini in that channel.' },
      { says: 'Slack can’t find the channel', fix: 'Use the channel ID instead of its name. For a private channel, invite the app first.' },
      { says: 'The Slack app needs the chat:write scope', fix: 'Add the scope, then reinstall the app. New scopes don’t apply until you do.' },
    ],
  },
  {
    id: 'teams',
    name: 'Microsoft Teams',
    group: 'messages',
    lead: 'Post messages to one Teams channel from your jobs.',
    unlocks: ['Action step “Teams”: posts a message to the channel'],
    before: 'You need to be able to add a workflow to the channel. Treat the webhook address like a password: anyone who has it may be able to post.',
    link: {
      label: 'Read Microsoft’s instructions',
      url: 'https://support.microsoft.com/office/create-incoming-webhooks-with-workflows-for-microsoft-teams-8ae491c7-0394-4861-ba59-055e33f75498',
    },
    steps: [
      'In Teams, open Workflows and search for “webhook”.',
      'Pick the template Send webhook alerts to a channel.',
      'Choose the team and the channel, then Save.',
      'Copy the webhook address it shows.',
    ],
    fields: [{ key: 'webhookUrl', label: 'Workflows webhook URL', enter: 'The whole address you copied' }],
    test: 'It posts a short test message, so look for it in the channel.',
    use: {
      title: 'Tell a channel when a health check fails',
      steps: [
        'Add an Action step and choose Teams. The channel is the one the webhook belongs to.',
        'Write the message. {{...}} takes values from earlier steps.',
        'To post only when something broke, set the step to run on failure.',
      ],
      template: true,
    },
    problems: [
      { says: 'The test passed but nothing appeared', fix: 'Open the workflow in Teams and look at its run history. Check that you picked the template for anyone, not for specific people.' },
      { says: 'You need more than one channel', fix: 'Routini keeps one webhook per org. The Slack step can post to any number of channels.' },
    ],
  },

  // ── Code and builds ───────────────────────────────────────────────────────
  {
    id: 'github',
    name: 'GitHub',
    group: 'code',
    lead: 'Let agents clone your repositories and open pull requests, and read issues into a job.',
    unlocks: [
      'Agent steps: clone private repositories, push branches and open pull requests',
      'Action step “GitHub Issues”: reads a repository’s issues, filtered by label and status',
      BACKLOG,
    ],
    before: 'For repositories an organization owns, one of its owners may have to approve the token before it works.',
    link: { label: 'Create a fine-grained token', url: 'https://github.com/settings/personal-access-tokens/new' },
    steps: [
      'Open the link above. By hand, it’s Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.',
      'Name it “Routini” and pick an expiration.',
      'Under Resource owner, pick the account or organization that owns the repositories.',
      'Under Repository access, choose Only select repositories and pick them.',
      'Under Permissions, set the repository permissions below. Then choose Generate token and copy it.',
    ],
    permissions: [
      { to: 'Let agents push branches and open pull requests', pick: 'Contents: read and write, and Pull requests: read and write' },
      { to: 'Read issues in a job', pick: 'Issues: read' },
      { to: 'Sync issues as a backlog, which also writes status and comments back', pick: 'Issues: read and write' },
    ],
    fields: [{ key: 'token', label: 'Personal access token', enter: 'The token you copied' }],
    test: 'It checks that GitHub accepts the token. It doesn’t check the repositories or permissions you picked.',
    use: {
      title: 'Post open bugs to Slack',
      steps: [
        'Add an Action step, choose GitHub Issues, and enter the repository’s address.',
        'Add labels if you only want some issues. With no statuses you get the open ones. Pull requests are never included.',
        'Add a Slack step and put the summary in its message: {{steps.step-1.summary}} if GitHub Issues is the job’s first step.',
      ],
      template: true,
    },
    problems: [
      { says: 'HTTP 404: Not Found', fix: 'The token can’t see that repository. Add it under Repository access, or check whether an organization owner still has to approve the token.' },
      { says: 'HTTP 403: Resource not accessible by personal access token', fix: 'A permission is missing. Compare the token with the list above.' },
    ],
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    group: 'code',
    lead: 'Let agents work with GitLab projects, merge requests and issues, on gitlab.com or your own instance.',
    unlocks: [AGENTS],
    link: { label: 'Open GitLab access tokens', url: 'https://gitlab.com/-/user_settings/personal_access_tokens' },
    steps: [
      'Open the link above, or the same page on your own instance: your avatar → Edit profile → Access → Personal access tokens.',
      'Choose Generate token. If GitLab asks which kind, pick Legacy token.',
      'Name it “Routini” and set an expiration date. If you leave it blank, the token lasts 365 days.',
      'Pick the scopes below, choose Generate token, and copy it.',
    ],
    permissions: [
      { to: 'Look things up only', pick: 'read_api and read_repository' },
      { to: 'Push branches and open merge requests', pick: 'api and write_repository' },
    ],
    fields: [
      { key: 'baseUrl', label: 'GitLab URL', enter: 'https://gitlab.com, or the address of your instance' },
      { key: 'token', label: 'Personal access token', enter: 'The token you copied' },
    ],
    test: 'It asks GitLab who the token belongs to. It doesn’t check a particular project.',
    problems: [{ says: 'GitLab API returned status 401', fix: 'The token expired, or it belongs to a different GitLab instance than the URL.' }],
  },
  {
    id: 'factory',
    name: 'Factory',
    group: 'code',
    lead: 'Hand a bigger build to Factory from a job, and wait for the result.',
    unlocks: ['Action step “Factory”: starts a task, an orchestration or a PRD and waits for it'],
    link: { label: 'Open Factory', url: 'https://factory-nexus.ai' },
    steps: ['Sign in to Factory and create an API key.', 'Copy the key. It starts with fk_.'],
    fields: [
      { key: 'baseUrl', label: 'Factory URL', enter: 'https://factory-nexus.ai, or the address of your own Factory' },
      { key: 'apiToken', label: 'API key', enter: 'The key that starts with fk_' },
    ],
    test: 'It asks Factory who the key belongs to.',
    use: {
      title: 'Build something in Factory',
      steps: [
        'Add an Action step, choose Factory, and pick an operation. Single task is the smallest.',
        'Enter the Factory project’s id and say what to build.',
        'Enter the repository you expect. The step stops before it starts if the project points somewhere else.',
      ],
    },
  },

  // ── Servers, incidents and everything else ────────────────────────────────
  {
    id: 'sentry',
    name: 'Sentry',
    group: 'ops',
    lead: 'Let agents read the error and stack trace behind a failure.',
    unlocks: [AGENTS],
    link: { label: 'Open Sentry personal tokens', url: 'https://sentry.io/settings/account/api/auth-tokens/' },
    steps: ['Open the link above and create a personal token.', 'Pick the scopes below. They can’t be changed later.', 'Copy the token.'],
    permissions: [{ to: 'Read issues and stack traces', pick: 'org:read, project:read and event:read' }],
    fields: [{ key: 'token', label: 'Auth token', enter: 'The token you copied' }],
    test: 'It lists the organizations the token can see, which needs org:read.',
    problems: [{ says: 'The test fails with an organization token', fix: 'Organization tokens only cover releases and source maps. Make a personal token instead.' }],
  },
  {
    id: 'pagerduty',
    name: 'PagerDuty',
    group: 'ops',
    lead: 'Let agents see incidents and who is on call, and update incidents from a runbook.',
    unlocks: [AGENTS],
    before: 'Only a PagerDuty admin or the account owner can create this key.',
    link: { label: 'Read PagerDuty’s instructions', url: 'https://docs.pagerduty.com/account-admin/api-access-keys' },
    steps: [
      'In PagerDuty, go to Integrations → Developer Tools → API Access Keys.',
      'Choose Create New API Key and describe it as “Routini”.',
      'Tick Read-only API Key if agents should only look. Leave it off to let them acknowledge and resolve.',
      'Choose Create Key and copy it.',
    ],
    fields: [{ key: 'apiKey', label: 'REST API key', enter: 'The key you copied, 20 characters long' }],
    test: 'It checks that PagerDuty accepts the key. It doesn’t check whether the key can write.',
    problems: [
      { says: 'PagerDuty API returned status 401', fix: 'A 32-character key is an Events integration key from a service. This needs a REST API key.' },
      { says: 'An agent can read incidents but not update them', fix: 'The key may be read-only. If it isn’t, PagerDuty may want to know who made the change: tell the agent which user’s email to send in the From header.' },
    ],
  },
  {
    id: 'datadog',
    name: 'Datadog',
    group: 'ops',
    lead: 'Let agents read metrics, logs and monitors while they diagnose an incident.',
    unlocks: [AGENTS],
    before: 'You need two keys: an API key, and an application key that carries your permissions.',
    link: { label: 'Open Datadog API keys', url: 'https://app.datadoghq.com/organization-settings/api-keys' },
    steps: [
      'Note the address you open Datadog at. Your API URL depends on it (see the fields below).',
      'Go to Organization Settings → API Keys, choose New Key, name it “Routini” and copy it.',
      'Go to Organization Settings → Application Keys, choose New Key and copy that too.',
      'Set scopes on the application key to limit it. Without any, it can do everything you can.',
    ],
    fields: [
      { key: 'apiUrl', label: 'API URL', enter: 'https://api.datadoghq.com for app.datadoghq.com, https://api.datadoghq.eu for app.datadoghq.eu, https://api.us5.datadoghq.com for us5.datadoghq.com, and so on' },
      { key: 'apiKey', label: 'API key', enter: 'The key from API Keys' },
      { key: 'appKey', label: 'Application key', enter: 'The key from Application Keys' },
    ],
    test: 'It checks your keys against that site. It doesn’t check the application key’s scopes.',
    problems: [{ says: 'Datadog API returned status 403', fix: 'The keys may belong to another site. Check the API URL first.' }],
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    group: 'ops',
    lead: 'Let agents inspect DNS, purge the cache and work with Workers.',
    unlocks: [AGENTS],
    link: { label: 'Open Cloudflare API tokens', url: 'https://dash.cloudflare.com/profile/api-tokens' },
    steps: [
      'Open the link above, under My Profile. Make the token there and not under Manage account: Test connection can’t check account tokens.',
      'Choose Create token. Start from a template such as Edit zone DNS, or from scratch.',
      'Limit it to the zones you need, and set an expiration.',
      'Choose Continue to summary, then Create token, and copy it.',
    ],
    permissions: [
      { to: 'Look at DNS only', pick: 'DNS: read, on the zones you need' },
      { to: 'Change DNS records', pick: 'DNS: edit' },
      { to: 'Purge the cache', pick: 'Cache Purge' },
    ],
    fields: [{ key: 'token', label: 'API token', enter: 'The token you copied' }],
    test: 'It checks that the token is active. It doesn’t check its zones or permissions.',
    problems: [{ says: 'The test fails for a token that works elsewhere', fix: 'It’s probably an account token. Make one under My Profile instead.' }],
  },
  {
    id: 'digitalocean',
    name: 'DigitalOcean',
    group: 'ops',
    lead: 'Let agents look at and manage droplets, apps, databases and DNS.',
    unlocks: [AGENTS],
    link: { label: 'Open DigitalOcean tokens', url: 'https://cloud.digitalocean.com/account/api/tokens' },
    steps: [
      'Open the link above and choose Generate New Token.',
      'Name it “Routini” and set an expiration.',
      'Pick the scopes below. To change them later you make a new token.',
      'Choose Generate Token and copy it.',
    ],
    permissions: [
      { to: 'Look at things only', pick: 'Read Only' },
      { to: 'Allow specific changes', pick: 'Custom Scopes: the ones you need, plus account:read for Test connection' },
    ],
    fields: [{ key: 'token', label: 'Personal access token', enter: 'The token you copied' }],
    test: 'It reads your account details. It doesn’t check the other scopes.',
    problems: [{ says: 'DigitalOcean API returned status 403', fix: 'A custom token is probably missing account:read. Make a new token that has it.' }],
  },
  {
    id: 'notion',
    name: 'Notion',
    group: 'ops',
    lead: 'Let agents read and update the Notion pages and databases you share with them.',
    unlocks: [AGENTS],
    before: 'Creating a connection takes a workspace owner.',
    link: { label: 'Open Notion connections', url: 'https://app.notion.com/developers/connections' },
    steps: [
      'Open the link above and choose New connection. Name it “Routini” and pick API token as the authentication method.',
      'On the Configuration tab, choose what it may do. For looking things up, reading content is enough.',
      'Copy the API token from the same tab.',
      'Share pages with it. In Notion, open a page, then ••• → Connections → Add connection → Routini. Pages inside it are included.',
    ],
    fields: [{ key: 'token', label: 'Internal integration token', enter: 'The API token you copied' }],
    test: 'It checks the token. It doesn’t check that any page is shared.',
    problems: [{ says: 'An agent finds no pages', fix: 'Nothing is shared with the connection yet. Do the last step above.' }],
  },
  {
    id: 'hubspot',
    name: 'HubSpot',
    group: 'ops',
    lead: 'Let agents look up contacts, companies and deals.',
    unlocks: [AGENTS],
    before: 'You need to be a super admin, or have the Developer tools access permission. HubSpot stopped allowing new private apps in October 2026, and service keys replace them. A token from an older private app still works.',
    link: {
      label: 'Read HubSpot’s instructions',
      url: 'https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys',
    },
    steps: [
      'In HubSpot, go to Development → Keys → Service keys and choose Create service key.',
      'Name it “Routini”, choose Add new scope, tick the ones below, and choose Update.',
      'Choose Create and confirm.',
      'Open the key, choose Show, then Copy.',
    ],
    permissions: [{ to: 'Look up contacts, companies and deals', pick: 'crm.objects.contacts.read, crm.objects.companies.read and crm.objects.deals.read' }],
    fields: [{ key: 'token', label: 'Service key or private app token', enter: 'The key you copied' }],
    test: 'It checks that HubSpot accepts the key. It doesn’t check its scopes.',
  },
]

export function getGuide(id: string): Guide | undefined {
  return GUIDES.find((g) => g.id === id)
}

/** What the guide has you fetch from the other product. */
export const credentialNoun = (g: Guide) => (g.id === 'teams' ? 'webhook address' : g.id === 'datadog' ? 'keys' : 'token')

export const guidePath = (id: string) => `/docs/integrations/${id}`
