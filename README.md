<p align="center">
  <a href="https://routini.tynhub.com"><img src="client/public/og.png" alt="Routini — Your AI engineer, on call." width="720"></a>
</p>

<p align="center">
  <a href="https://routini.tynhub.com"><b>routini.tynhub.com</b></a> ·
  <a href="https://routini.tynhub.com/how-it-works">How it works</a> ·
  <a href="https://github.com/nvasion/routini-runner">routini-runner</a> ·
  <a href="brand/README.md">Brand</a>
</p>

# Routini

**An AI engineer platform.** Routini runs jobs for you: scheduled checks, server
chores, incident triage and coding work done by agents that open pull
requests. Every run is recorded step by step, anything risky waits for a person
to approve it, and you can watch it all happen live.

Open source under the [AGPL-3.0](LICENSE). Self-host it, or use it hosted on
TynHub at [routini.tynhub.com](https://routini.tynhub.com) (alpha, open signup).

## How it works

```
Trigger ─▶ Job ─▶ Run ─▶ Steps
manual        trigger    action    http · command (runner or ssh) · imap · factory · jira · linear ·
                                   github issues · azure boards · monday · slack · teams
cron (tz)     + steps    agent     a coding agent in a container → PR
webhook                  approval  waits for a person
alert
```

- A **job** is a trigger plus an ordered list of steps. Each step has a `when`
  rule (`on_success` · `on_failure` · `always`, relative to the last step that
  ran), and optional retries and timeout.
- A **run** is one execution. It is durable: every transition is stored in
  Postgres, so restarts, crashes and multiple workers are safe. A step left
  running by a dead worker is retried or failed as "worker lost".
- **Approvals** park the run without holding a worker. Approve or deny from the
  inbox or the run page; the step's `minRole` decides who may.
- **Agent steps** run Claude Code in an ephemeral container (see
  [agents/](agents/README.md)), stream what it does into the timeline, run your
  done-check (e.g. `npm test`), push a branch and open the pull request.
- **Fleet agents:** an agent step with `runOn` (a host, or the alert's host)
  runs on one of your own servers through its runner instead of in the Routini
  sandbox, so the repository and the model traffic stay in your network. The
  host's runner needs the `agents` capability and Docker, the images must be
  public, and that time does not count toward the org's agent minutes — see
  [agents/](agents/README.md#fleet-agents-runon).
- Every log line, output and error is **redacted** against the secrets that
  step was given.
- **Environments** are persistent workspaces: a container plus a `/workspace`
  volume, optionally with your repository cloned in. Open a terminal in one from
  the console, or point agent steps at it (`environmentId`). Agents then work in
  their own git worktree inside it, so your checkout is untouched and you can
  inspect the result. Stopping keeps `/workspace`; idle environments stop on
  their own.
  - **Fleet environments:** pick a **Host** when creating one (any server whose
    routini-runner is online, not revoked, and has the `agents` capability —
    that needs routini-runner v0.4.0 or newer) and its container, terminal and
    agent steps all run there instead of on Routini's own Docker host, behind
    that host's own egress proxy. The image comes from `ROUTINI_FLEET_ENV_IMAGES`.
    Stopping, deleting and agent steps all work the same as on Routini's Docker
    host; the sweeper leaves a fleet environment alone while its runner is
    offline and picks its session back up as soon as it reconnects.
- **Policy** gates steps before they run: ordered rules (first match wins) can
  require an approval from a given role, or block a step outright, by step kind,
  action type, SSH host tags and groups, agent result, repository host, or
  whether an agent runs in an environment. The job editor previews each step's
  decision as you edit.
- The **credential broker** keeps secrets out of sandboxes. Agent and
  environment containers sit on an internal network whose only way out is the
  egress proxy. They hold placeholders; the proxy enforces the org's egress
  allow-list and adds the real model key or integration token to requests for
  the hosts it belongs to. Blocked connections are shown on the run.
- **MCP servers** (remote, HTTP) give agents extra tools; their headers are
  stored like any other secret and brokered the same way.
- **Factory** is an integration: a `factory` action starts an orchestration or a
  PRD execution on Factory and waits for it, recording the pull request.
- **Fleet:** servers connect with [routini-runner](https://github.com/nvasion/routini-runner)
  (Apache-2.0), a small agent that only dials out: no inbound ports and no SSH
  keys stored in Routini. Enroll one with a one-time install command; it reports
  health every minute and runs command steps and terminals as its own user.
  SSH hosts keep working, and commands and terminals behave the same on both.
  Terminal sessions on hosts are admin-only and audited.
  - Admins can **update a runner** from the Fleet page. From runner v0.3.0 on,
    a root-owned helper on the host installs the checksum-verified release.
    Older runners show a one-time upgrade command instead.
  - The Fleet page also says **why a host can't run agents**, with the command
    to fix it (`sudo routini-runner-update --enable-agents`). Only root on the
    host can run that command, because Docker access is root-equivalent.
- **The SRE loop:** monitoring tools (Alertmanager, Grafana, any webhook) post
  alerts to `/api/alerts/:org`. A firing alert opens an **incident** (repeats are
  deduplicated) and starts every job with a matching **alert trigger**. Steps can
  use `{{alert.labels.instance}}`, `{{steps.diag.stdout}}` and friends, and a
  command step can target **the alert's host**. Template values reach shells as
  variables, never as command text, so hostile labels stay inert. When the
  alert resolves, Routini drafts a **postmortem** from what actually happened.
- **Credentials in http steps:** a header can carry a stored credential,
  `"Authorization": "Bearer {{credentials.<key>}}"` (Settings → Credentials). It
  is filled in when the step runs and redacted from the timeline. Such a header
  can't also use other placeholders, so trigger data can never name a credential.
- **Routini as an MCP server:** connect Claude Code (or any MCP client) to
  `/mcp` with an API token from Settings → API tokens:
  `claude mcp add --transport http routini https://routini.example.com/mcp --header "Authorization: Bearer rtk_…"`.
  Tools: runs, jobs, the fleet, incidents and approvals (read), `run_job`,
  `run_command` on fleet servers, `cancel_run`, incident notes and resolving.
  Commands are ordinary runs under org policy; there is deliberately no approve
  tool. Agent steps can opt in to the same tools (`routini: true`) through a
  token that lives only for the step.
- **Single sign-on (OIDC)**: "Continue with …" on the login page. On
  TynHub-hosted Routini (`ROUTINI_MODE=hosted`) the provider is TynHub, and
  owners can link an org to a TynHub org so its members join on sign-in.
  Self-hosted servers can use their own OIDC provider (Dex, Google, a company
  IdP) but not TynHub, which only serves TynHub-hosted products. A new sign-in
  joins an existing account with the same email only when both the provider
  and Routini have verified that address; otherwise password users link it from
  their account menu.

## The console

Inbox (what needs you, what's live, what's next) · Runs · live run timeline ·
Incidents and postmortems · Jobs and the job editor · Fleet · Environments ·
Integrations and MCP servers · Settings (including Policy and Alerts). The right-hand **dock** shows
your servers with health checks, and a live view of any run; it collapses or
pops out into its own window. Three themes: **Routini** (default), **TynHub
dark** and **TynHub light**.

## Quick start (development)

Needs Node 22 and, for agent steps, Docker.

```bash
make install
make dev          # API on :3001 (embedded Postgres, worker inline) + console on :5173
```

Open http://localhost:5173 and sign in as `admin@routini.dev` / `changeme`
(created on first boot in development only). Data lives in `server/data/pg`.

To run agent steps locally, build the image and add a model key in
Settings → Models:

```bash
make agents
```

## Self-hosting with Docker

```bash
cp .env.example .env        # set JWT_SECRET, COOKIE_SECRET, CREDENTIALS_MASTER_KEY
make agents                 # build routini/agent-claude:latest
echo "DOCKER_GID=$(stat -c %g /var/run/docker.sock)" >> .env
docker compose up --build -d
```

Open http://localhost and create the first account: it owns the server, and
further signups are closed (`ROUTINI_SIGNUP`). The stack is Postgres, the API,
a worker (`docker compose up --scale worker=3` for more) and nginx.

Turn on the credential broker (recommended; required in hosted mode for agent
steps) by adding `COMPOSE_PROFILES=broker` and `ROUTINI_EGRESS_SECRET` to `.env`:
this adds the `egress` service, and sandboxed containers then reach the network
only through it.

The API and the worker reach Docker (the API runs environments and their terminals; the worker runs agent containers). Mounting the socket gives them
root-equivalent access to that host, so for production point `DOCKER_HOST` at a
separate runner host (`ssh://…` or TLS `tcp://…`) instead.

Back up the database and `CREDENTIALS_MASTER_KEY` together: without the key,
stored secrets cannot be decrypted.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | — | Postgres. Unset: embedded Postgres (PGlite) in `ROUTINI_DATA_DIR`, with the worker inline. |
| `ROUTINI_DATA_DIR` | `./data/pg` | Embedded Postgres directory. |
| `ROUTINI_MODE` | `selfhost` | `hosted` = plan limits, open signup, private network targets blocked. |
| `ROUTINI_SIGNUP` | `first-user-only` (hosted: `open`) | or `closed`. |
| `ROUTINI_INLINE_WORKER` | on without `DATABASE_URL` | Run scheduler + queue in the API process. |
| `JWT_SECRET`, `COOKIE_SECRET` | required in production | Session signing. |
| `CREDENTIALS_MASTER_KEY` | required in production | 32 bytes (hex/base64). Encrypts every stored secret. |
| `CLIENT_URL` | `http://localhost:5173` | Console origin (CORS). |
| `DOCKER_HOST` | local socket | Where agent containers run. |
| `ROUTINI_AGENT_IMAGE_CLAUDE` | `routini/agent-claude:latest` | Agent image (also `_OMNIMANCER`). |
| `ROUTINI_FLEET_AGENT_IMAGE_CLAUDE` | `ghcr.io/nvasion/routini-agent-claude:latest` | Agent image a fleet host pulls for `runOn` steps. |
| `ROUTINI_FLEET_AGENT_IMAGE_OMNIMANCER` | `ghcr.io/nvasion/routini-agent-omnimancer:latest` | The same for Omnimancer. |
| `ROUTINI_FLEET_EGRESS_IMAGE` | `ghcr.io/nvasion/routini-egress:latest` | Egress proxy a fleet host runs beside the agent container. |
| `ROUTINI_RUNNER_LATEST_VERSION` | — (ask GitHub) | Pin the routini-runner release the Fleet page offers as an update, e.g. `v0.3.0` (air-gapped installs). |
| `ROUTINI_RUNNER_RELEASES` | — | `off`: never ask GitHub for the latest runner release (no update offers). |
| `ROUTINI_WORKER_CONCURRENCY` | `4` | Runs per worker process. |
| `ROUTINI_KEEP_SUCCEEDED_RUNS_DAYS` | `7` | Days a succeeded or canceled run is kept before it is deleted, with its steps and events. Each job's latest run always stays, and an incident's runs stay until the window has also passed since it was resolved. Whole days, 1 or more; `0` or anything else is ignored with a warning at startup. `36500` (the maximum) keeps runs for 100 years. |
| `ROUTINI_KEEP_FAILED_RUNS_DAYS` | `90` | The same for failed runs. |
| `ROUTINI_ENV_IMAGES` | agent images | Hosted mode: images environments may use (comma separated). Self-host allows any image. |
| `ROUTINI_FLEET_ENV_IMAGES` | fleet agent images | Images a fleet-hosted environment (`hostId`) may use (comma separated); needs routini-runner v0.4.0+ with `agents`. |
| `ROUTINI_PUBLIC_URL` | `CLIENT_URL` | Where runners and monitoring tools reach this server (install commands and the alert endpoint use it). |
| `ROUTINI_AGENT_API_URL` | the public URL | Where agent containers reach this server for Routini's MCP tools. |
| `ROUTINI_OIDC_ISSUER`, `ROUTINI_OIDC_CLIENT_ID`, `ROUTINI_OIDC_CLIENT_SECRET` | — | OIDC sign-in, all three or none. Redirect URI: `<public URL>/api/auth/oidc/callback`. A TynHub issuer (`tynhub.com`) requires `ROUTINI_MODE=hosted`; self-hosted servers use their own provider. |
| `ROUTINI_OIDC_NAME`, `ROUTINI_OIDC_SCOPES` | hosted: `TynHub`, `openid profile email orgs`; self-hosted: `Single sign-on`, `openid profile email` | Button label; requested scopes (filtered to what the provider supports). |
| `ROUTINI_EGRESS_CONTROL_URL`, `ROUTINI_EGRESS_SECRET` | — | Credential broker: the egress proxy's control API and its shared secret. Both set = broker on. |
| `ROUTINI_EGRESS_PROXY_HOST`, `ROUTINI_EGRESS_PROXY_PORT` | `routini-egress`, `3128` | The proxy as sandboxed containers see it (a network alias). |
| `ROUTINI_EGRESS_CONTAINER` | `routini-egress` | Proxy container, attached to each org's sandbox network. |
| `ROUTINI_SANDBOX_NETWORK_PREFIX` | `routini-sb` | Per-org internal Docker networks. |
| `ROUTINI_CONTAINER_RUNTIME` | Docker's default | OCI runtime for agent and environment containers. `runsc` (gVisor) gives each one its own kernel; install it on the Docker host first. |
| `ROUTINI_CONTAINER_PIDS_LIMIT` | `512` | Process cap per agent or environment container. |
| `ROUTINI_EGRESS_CA_DIR` | — | Egress proxy only: where its CA persists (ephemeral if unset). |
| `SEED_EMAIL`, `SEED_PASSWORD` | dev: admin@routini.dev / changeme | First account on an empty database. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | — | Outgoing mail: email verification, password reset, and run-finished emails (per-org settings decide who gets those). Without `SMTP_HOST`, nothing is sent. |
| `SMTP_FROM`, `SMTP_FROM_NAME` | `noreply@routini.dev`, — | Sender address and display name. |
| `ROUTINI_REQUIRE_VERIFIED_EMAIL` | on in hosted mode with `SMTP_HOST` | Agent steps and environments need an org owner with a verified email. |

## Multi-tenancy and security

- Everything belongs to an **org**; people have a role in each (owner, admin,
  member, viewer). Non-members get 404 for an org's resources.
- Tenant tables use Postgres **row-level security**: every query runs as a
  restricted role, and a query without the org context sees no tenant rows. This
  is tested on embedded Postgres and on a real Postgres with a non-superuser
  owner.
- Secrets (model keys, integration tokens, SSH keys, webhook secrets) are
  AES-256-GCM encrypted, bound to their org and key, and write-only over the
  API.
- **Limits** per org: concurrent runs, agent minutes per day, model budget per
  day. Plans set the ceiling; admins can tighten it. Self-hosted orgs default to
  10 concurrent runs and no daily caps; hosted free orgs to 2 and 120 minutes.
  Agent steps that run on a fleet host (`runOn`) burn your own server's time, so
  they do not count toward agent minutes per day.
- With the credential broker on, sandboxed containers never receive real
  credentials and can only reach allow-listed hosts. Without it (self-host
  default), agents get the keys they are scoped to as environment variables.

## API

Session: `POST /api/auth/signup | login | logout`, `GET /api/auth/me`. Browser
sessions use an HTTP-only cookie plus an `X-CSRF-Token` header on mutations;
scripts can use `Authorization: Bearer <token>` instead.

Under `/api/orgs/:org`:

| Area | Endpoints |
|---|---|
| Org | `GET/PUT /`, `GET/POST /members`, `PUT/DELETE /members/:userId` |
| Jobs | `GET/POST /jobs`, `GET/PUT/DELETE /jobs/:id`, `POST /jobs/:id/run` |
| Runs | `GET /runs`, `GET /runs/:run`, `GET /runs/:run/events`, `GET /runs/:run/stream` (SSE, resumes from `Last-Event-ID`), `POST /runs/:run/cancel`, `POST /runs/:run/rerun`, `POST /runs/:run/steps/:idx/approve` and `…/deny` |
| Inbox | `GET /inbox`, `GET /stream` (SSE of run changes) |
| Hosts | `GET/POST /hosts`, `GET/PUT/DELETE /hosts/:id`, `POST /hosts/:id/check`, `GET /hosts/:id/events`; WebSocket `/hosts/:id/terminal` (admin) |
| Runners | `POST /runners/enrollments` (admin), `GET /runners`, `DELETE /runners/:id` (admin) |
| Incidents | `GET /incidents`, `GET /incidents/:number`, `POST /incidents/:number/resolve`, `…/notes`, `…/postmortem/generate`, `PUT …/postmortem`; `GET /alerts/settings`, `POST /alerts/token` (admin) |
| Tokens | `GET/POST /tokens`, `DELETE /tokens/:id`; `PUT /tynhub` (owner: link a TynHub org) |
| Environments | `GET/POST /environments`, `GET/PUT/DELETE /environments/:id`, `POST /environments/:id/start`, `…/stop`, `…/exec`; WebSocket `…/terminal` |
| Integrations | `GET /integrations`, `PUT/DELETE /integrations/:id`, `POST /integrations/:id/test` |
| Settings | `GET/PUT /settings`, `GET /credentials`, `PUT/DELETE /credentials/:key` |
| Policy | `GET/PUT /policy` (rules + egress allow-list), `POST /policy/evaluate` (dry run for steps) |
| MCP servers | `GET/POST /mcp-servers`, `PUT/DELETE /mcp-servers/:id`, `POST /mcp-servers/:id/test` |

MCP: `POST /mcp` (Streamable HTTP, stateless) with `Authorization: Bearer rtk_…`.
Sign-in: `GET /api/auth/providers`, `GET /api/auth/oidc/start`, `GET /api/auth/oidc/callback`.
API tokens also work as Bearer tokens on `/api/orgs/:org/*` for their org.

Alerts: `POST /api/alerts/:org` with `Authorization: Bearer <org alert token>`
(Alertmanager and Grafana webhooks, or generic JSON). Runners: `POST
/api/runner/enroll` (one-time token) and the WebSocket `/api/runner/connect`; the
wire protocol is [PROTOCOL.md](https://github.com/nvasion/routini-runner/blob/main/PROTOCOL.md).

Webhook triggers: `POST /api/hooks/:org/:jobId` with
`Authorization: Bearer <secret>` (works with Alertmanager) or
`X-Routini-Signature: sha256=<HMAC of the body>`. The JSON body is kept on the
run.

## Development

```
server/src/
  config.ts  bootstrap.ts  index.ts (API)  worker.ts (worker)  app.ts
  db/        Postgres + PGlite drivers, migrations, tenancy (org/system transactions)
  repos/     data access: identity, credentials, integrations, settings, jobs, runs, hosts,
             environments, policy, mcp, runners, incidents
  engine/    spec, engine (run state machine), worker (queue), scheduler, executors,
             agent (+ agentStream parser), hub (SSE fan-out), notify,
             environments, policy, factory, alerts, template, prepare, postmortem
  runner/    runner gateway (routini-runner connections) and worker-side command execution
  mcp/       Routini as an MCP server (tools over the same repos and policy)
  egress/    credential broker: egress proxy (egress.ts), CA, broker client
  routes/    org-scoped HTTP APIs, hooks
  http/      auth, org context, SSE, errors, environment and host terminals
  services/  http / ssh / imap / email executors, Docker
client/src/  lib (api, auth, theme, hooks), shell (top bar, nav, dock), pages, styles
agents/      agent image contract, Claude Code image, fake replay image
tests/       server tests (Vitest); client tests live next to their code
```

```bash
make test           # server (embedded Postgres) + client
make test-pg        # needs ROUTINI_TEST_PG_URL: real Postgres, non-superuser owner
make test-docker    # needs Docker: agents, environments, the credential broker and routini-runner, for real
```

### Client build and public pages

`client/src/pages/public/` holds the marketing site: the landing page, how it
works, pricing, privacy and terms, all built from `content.ts` (and
`legal.ts` for the two legal pages — draft copy pending owner review).
`client/src/seo/pageMeta.json` is the single source of truth for every
route's title, description, indexability and sitemap priority; edit copy
there, not in the page components. `usePageMeta` applies it to `document`
on client-side navigation, and `jsonLd.ts` builds each route's structured
data (including the FAQ JSON-LD, generated from the same arrays the pages
render, so they can't drift).

`npm run build` in `client/` does four things: `tsc` (typecheck), `vite
build` (the SPA into `dist/`), `vite build --ssr` (an SSR bundle of
`entry-server.tsx` — the public pages only, never the console — into
`dist-ssr/`), then `node scripts/prerender.mjs`, which renders every
`index: true` route to its own `dist/<route>/index.html` with real
metadata, Open Graph/Twitter tags and JSON-LD baked in, writes `dist/
404.html` (noindex, no app scripts, so a crawler gets a real 404 instead of
the SPA redirecting it), `dist/spa.html` (the noindex fallback shell for
`/app`, `/o/*`, `/login` and the other routes that never prerender), and
`dist/sitemap.xml`. For AI agents it also writes `dist/llms.txt`, a map of the
site, and each setup guide as Markdown (`/docs/integrations/<id>.md`), both from
`pageMeta.json` and `src/guides/guides.ts`, so a new guide needs no extra step.
`client/Dockerfile` runs this build and copies only
`dist/` into nginx; `client/nginx.conf` and `client/nginx.platform.conf`
route app paths to `spa.html`, everything else to its prerendered file, and
404s to `404.html`.

## License

[AGPL-3.0-only](LICENSE). If you run a modified Routini as a network service,
you must offer its source to the service's users.
