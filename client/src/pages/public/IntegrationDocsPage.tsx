// /docs/integrations: what Routini connects to, and /docs/integrations/<id>:
// one setup guide per integration. The text lives in src/guides/guides.ts.

import { Link, useParams } from 'react-router-dom'
import { IntegrationIcon } from '../../components/IntegrationIcon'
import { ACTION_GROUPS } from '../../lib/actions'
import { GuideBody } from '../../guides/Guide'
import { getGuide, GUIDE_GROUPS, guidePath, GUIDES } from '../../guides/guides'
import { usePageMeta } from '../../seo/usePageMeta'
import { NotFoundPage } from './NotFoundPage'
import { PublicLayout, useSignupOpen } from './PublicLayout'
import { Shot } from './Shot'

const HAS_STEP = new Set(ACTION_GROUPS.flatMap((g) => g.actions).flatMap((a) => (a.integration ? [a.integration.id] : [])))

export function IntegrationsIndexPage() {
  usePageMeta()
  return (
    <PublicLayout>
      <section className="public-section">
        <h1 className="page-title">Connect your tools</h1>
        <p className="lead docs-lead">
          Pick a tool to see how to connect it: where to get the token, what to allow, and a job to try first. Each takes a few minutes, and you can test the connection
          before anything uses it.
        </p>
        {GUIDE_GROUPS.map((group) => (
          <section key={group.id} className="docs-group" aria-labelledby={`g-${group.id}`}>
            <h2 id={`g-${group.id}`} className="public-h2">
              {group.title}
            </h2>
            <p className="muted">{group.body}</p>
            <ul className="docs-grid">
              {GUIDES.filter((g) => g.group === group.id).map((g) => (
                <li key={g.id}>
                  <Link className="card docs-card" to={guidePath(g.id)}>
                    <span className="inline" style={{ gap: 10 }}>
                      <IntegrationIcon id={g.id} name={g.name} />
                      <strong>{g.name}</strong>
                      {HAS_STEP.has(g.id) && <span className="badge">Action step</span>}
                    </span>
                    <span className="muted">{g.lead}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section className="docs-group" aria-labelledby="g-shots">
          <h2 id="g-shots" className="public-h2">
            The guide sits next to the form
          </h2>
          <p className="muted">In the console, every integration and every step that uses one has a Setup guide button, so you don’t have to keep this page open.</p>
          <Shot name="guide" path="/o/northwind/integrations" alt="Integrations: the Jira form with its site URL, email and token fields, and the setup guide open beside it." />
        </section>
      </section>
    </PublicLayout>
  )
}

export function IntegrationGuidePage() {
  const { id = '' } = useParams()
  const guide = getGuide(id)
  // Routes to an unknown guide before any hook, so the 404 page sets its own metadata.
  return guide ? <GuidePage id={guide.id} /> : <NotFoundPage />
}

/** Takes the id as a prop too, so the prerenderer can render it without a route match. */
export function GuidePage({ id }: { id: string }) {
  usePageMeta()
  const signupOpen = useSignupOpen()
  const guide = getGuide(id)!
  return (
    <PublicLayout>
      <div className="doc">
        <aside className="doc-toc" aria-label="Integrations">
          <Link to="/docs/integrations">All integrations</Link>
          {GUIDE_GROUPS.map((group) => (
            <div key={group.id} className="docs-nav-group">
              <span className="nav-label">{group.title}</span>
              {GUIDES.filter((g) => g.group === group.id).map((g) => (
                <Link key={g.id} to={guidePath(g.id)} aria-current={g.id === id ? 'page' : undefined}>
                  {g.name}
                </Link>
              ))}
            </div>
          ))}
        </aside>
        <article className="doc-body">
          <div className="docs-title">
            <IntegrationIcon id={guide.id} name={guide.name} size={44} />
            <h1 className="page-title">Connect {guide.name}</h1>
          </div>
          <p className="lead">{guide.lead}</p>
          <GuideBody guide={guide}>
            {guide.use?.template && <p className="muted">In the console, the Setup guide has a button that opens this job ready to fill in.</p>}
          </GuideBody>
          <div className="card doc-next">
            <strong>Not on Routini yet?</strong>
            <span className="muted">How it works walks through the rest, from a new account to a job on your own server.</span>
            <div className="inline">
              <Link className="btn primary" to={signupOpen === false ? '/login' : '/signup'}>
                {signupOpen === false ? 'Sign in' : 'Create your account'}
              </Link>
              <Link className="btn" to="/how-it-works">
                How it works
              </Link>
            </div>
          </div>
        </article>
      </div>
    </PublicLayout>
  )
}
