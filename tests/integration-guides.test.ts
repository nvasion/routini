// The guides are written by hand in the client; the catalog is the server's.
// A new or renamed integration must not ship without its guide following.

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { INTEGRATIONS } from '../server/src/integrations/catalog'
import { GUIDES } from '../client/src/guides/guides'

const pageMeta = JSON.parse(readFileSync(new URL('../client/src/seo/pageMeta.json', import.meta.url), 'utf8')) as { routes: Record<string, { index: boolean }> }
const connectable = INTEGRATIONS.filter((d) => !d.comingSoon)

describe('integration guides', () => {
  it('cover exactly the connectable integrations', () => {
    expect(GUIDES.map((g) => g.id).sort()).toEqual(connectable.map((d) => d.id).sort())
  })

  it.each(connectable.map((d) => [d.id, d] as const))('%s explains every field the form asks for', (id, def) => {
    const guide = GUIDES.find((g) => g.id === id)!
    expect(guide.name).toBe(def.name)
    expect(guide.fields.map((f) => f.key)).toEqual(def.fields.map((f) => f.key))
    // The catalog's label may add an example in brackets.
    def.fields.forEach((f, i) => expect(f.label.startsWith(guide.fields[i]!.label), `${f.label} / ${guide.fields[i]!.label}`).toBe(true))
  })

  it('each have an indexed page', () => {
    for (const g of GUIDES) expect(pageMeta.routes[`/docs/integrations/${g.id}`]?.index, g.id).toBe(true)
  })
})
