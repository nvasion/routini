// An integration's setup guide: the text itself, shared by the console's side
// panel (GuidePanel) and the public /docs/integrations pages.

import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components/ui'
import { guidePath, type Guide } from './guides'

/** Text with its {{template}} parts set in the code face. */
function Text({ children }: { children: string }) {
  return (
    <>
      {children.split(/(\{\{[^}]*\}\})/).map((part, i) => (part.startsWith('{{') ? <code key={i}>{part}</code> : part))}
    </>
  )
}

export function GuideBody({ guide: g, level = 2, children }: { guide: Guide; level?: 2 | 3; children?: ReactNode }) {
  const H = `h${level}` as 'h2' | 'h3'
  return (
    <div className="guide">
      <section>
        <H>What you get</H>
        <ul>
          {g.unlocks.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      </section>

      <section>
        <H>Get the {g.id === 'teams' ? 'webhook address' : g.id === 'datadog' ? 'keys' : 'token'}</H>
        {g.before && <p>{g.before}</p>}
        <a className="btn" href={g.link.url} target="_blank" rel="noreferrer">
          {g.link.label} <Icon name="external" size={14} />
        </a>
        <ol>
          {g.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        {g.permissions && (
          <dl className="guide-pairs" aria-label="Permissions">
            {g.permissions.map((p) => (
              <div key={p.to}>
                <dt>{p.to}</dt>
                <dd>{p.pick}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section>
        <H>Fill in Routini</H>
        <p>Go to Integrations → {g.name}. An org admin has to do this part.</p>
        <dl className="guide-pairs" aria-label="Fields">
          {g.fields.map((f) => (
            <div key={f.key}>
              <dt>{f.label}</dt>
              <dd>{f.enter}</dd>
            </div>
          ))}
        </dl>
        <p>Choose Connect, then Test connection. {g.test}</p>
      </section>

      {g.use && (
        <section>
          <H>Use it in a job: {g.use.title.charAt(0).toLowerCase() + g.use.title.slice(1)}</H>
          <ol>
            {g.use.steps.map((s) => (
              <li key={s}>
                <Text>{s}</Text>
              </li>
            ))}
          </ol>
          {g.use.code && <pre className="code doc-code">{g.use.code}</pre>}
          {children}
        </section>
      )}

      {g.problems && (
        <section>
          <H>If something goes wrong</H>
          <dl className="guide-problems">
            {g.problems.map((p) => (
              <div key={p.says}>
                <dt>{p.says}</dt>
                <dd>{p.fix}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}

/**
 * The guide next to the form it explains. Not a modal: the form behind it
 * stays usable. Escape closes the panel first, then whatever is under it.
 */
export function GuidePanel({ guide, onClose, templateHref }: { guide: Guide; onClose: () => void; templateHref?: string }) {
  const ref = useRef<HTMLElement>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    ref.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close.current()
    }
    // Capture on window runs before a dialog's own listener on document.
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      opener?.focus()
    }
  }, [])
  return (
    <aside className="guide-panel" aria-label={`${guide.name} setup guide`} tabIndex={-1} ref={ref}>
      <div className="modal-head">
        <h2>Set up {guide.name}</h2>
        <button type="button" className="btn icon" aria-label="Close guide" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <GuideBody guide={guide} level={3}>
        {templateHref && guide.use?.template && (
          <Link className="btn" to={templateHref}>
            Start a job from this example
          </Link>
        )}
      </GuideBody>
      <a className="meta" href={guidePath(guide.id)} target="_blank" rel="noreferrer">
        Open this guide in a new tab
      </a>
    </aside>
  )
}
