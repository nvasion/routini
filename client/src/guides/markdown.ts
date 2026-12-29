// A setup guide as Markdown, for AI agents: scripts/prerender.mjs writes one next
// to each guide's page (/docs/integrations/<id>.md) and links them from llms.txt.
// Same text and order as GuideBody in Guide.tsx.

import { credentialNoun, type Guide } from './guides'

const bullets = (items: string[]) => items.map((i) => `- ${i}`).join('\n')
const numbered = (items: string[]) => items.map((s, i) => `${i + 1}. ${s}`).join('\n')

export function guideMarkdown(g: Guide): string {
  const parts = [
    `# Connect ${g.name} to Routini`,
    g.lead,
    '## What you get',
    bullets(g.unlocks),
    `## Get the ${credentialNoun(g)}`,
    g.before,
    `[${g.link.label}](${g.link.url})`,
    numbered(g.steps),
    g.permissions && `Permissions:\n\n${bullets(g.permissions.map((p) => `${p.to}: ${p.pick}`))}`,
    '## Fill in Routini',
    `Go to Integrations → ${g.name}. An org admin has to do this part.`,
    bullets(g.fields.map((f) => `${f.label}: ${f.enter}`)),
    `Choose Connect, then Test connection. ${g.test}`,
  ]
  if (g.use) {
    parts.push(`## Use it in a job: ${g.use.title.charAt(0).toLowerCase()}${g.use.title.slice(1)}`, numbered(g.use.steps))
    if (g.use.code) parts.push(`\`\`\`\n${g.use.code}\n\`\`\``)
  }
  if (g.problems) parts.push('## If something goes wrong', bullets(g.problems.map((p) => `${p.says}: ${p.fix}`)))
  return `${parts.filter(Boolean).join('\n\n')}\n`
}
