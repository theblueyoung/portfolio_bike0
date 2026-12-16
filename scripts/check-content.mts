/**
 * Pre-deploy content check: lists placeholder copy / links / assets that must be replaced before launch.
 *   npx tsx scripts/check-content.mts            → report only (exit 0)
 *   npx tsx scripts/check-content.mts --strict   → exit 1 if anything is left (use before deploy)
 * Sources: src/locales/{en,ko}/*.json, src/data/projects.ts. Read-only; no network.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { PROJECTS } from '../src/data/projects.ts'

const strict = process.argv.includes('--strict')
const PLACEHOLDER = /(example\.com|placeholder|lorem|sample project|샘플 프로젝트|임시 (요약|본문|콘텐츠)|your-email|replace with)/i
// bare service homepages mean "real profile URL not filled in yet"
const BARE = /^https?:\/\/(www\.)?(linkedin\.com|behance\.net|figma\.com|github\.com|dribbble\.com|instagram\.com)\/?$/i
const issues: string[] = []

function walk(v: unknown, path: string, file: string) {
  if (typeof v === 'string') {
    if (PLACEHOLDER.test(v)) issues.push(`${file} ${path}: "${v.slice(0, 60)}"`)
    else if (BARE.test(v)) issues.push(`${file} ${path}: bare link ${v}`)
  } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, file))
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k, file)
}

for (const lang of ['en', 'ko']) {
  const dir = join('src/locales', lang)
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const json = JSON.parse(readFileSync(join(dir, f), 'utf8'))
    // the UI's own "placeholder" notice key is allowed to exist; it is hidden once content is real
    if (f === 'ui.json') delete json.placeholderNote
    walk(json, '', `${lang}/${f}`)
  }
}

const published = PROJECTS.filter((p) => p.published)
if (published.length === 0) issues.push('projects.ts: no published project')
for (const p of PROJECTS) {
  if (!p.published) continue
  walk(p.content, '', `projects.ts#${p.id}`)
  walk(p.links, 'links', `projects.ts#${p.id}`)
  if (/^sample/i.test(p.id)) issues.push(`projects.ts#${p.id}: sample id`)
  for (const a of new Set([p.cover, ...p.gallery])) {
    if (/placeholders\//.test(a)) issues.push(`projects.ts#${p.id}: placeholder image ${a}`)
    else if (!existsSync(join('public', a))) issues.push(`projects.ts#${p.id}: missing file public/${a}`)
  }
}

console.log(issues.length ? `content: ${issues.length} item(s) to replace before launch` : 'content: OK — no placeholders left')
for (const i of issues) console.log('  - ' + i)
if (strict && issues.length) process.exit(1)
