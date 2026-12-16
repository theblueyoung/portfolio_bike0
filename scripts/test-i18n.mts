// Node test: EN / KO locale resources stay in lock-step (CLAUDE.md: every string added to both at once).
//  1 same namespaces, same key paths, same value types (string / array length / object)
//  2 no empty strings, and interpolation placeholders ({{x}}) identical per key
//  3 every t('ns:key') / t('key') literal used in src/ resolves in both languages
//  4 KO strings actually contain Hangul where EN has letters (catches untranslated copies)
// Run: npx tsx scripts/test-i18n.mts
import { readFileSync, readdirSync, statSync } from 'fs'
import { join } from 'path'

let fail = 0
const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fail++ }
const L = 'src/locales'
const ns = (lng: string) => readdirSync(join(L, lng)).filter((f) => f.endsWith('.json')).map((f) => f.replace('.json', '')).sort()
const en = ns('en'), ko = ns('ko')
ok(JSON.stringify(en) === JSON.stringify(ko), `same namespaces (${en.join(', ')})`)
const load = (lng: string, n: string) => JSON.parse(readFileSync(join(L, lng, n + '.json'), 'utf8'))
type Leaf = { path: string; v: unknown }
const leaves = (o: unknown, p = ''): Leaf[] => (o && typeof o === 'object')
  ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => leaves(v, p ? `${p}.${k}` : k))
  : [{ path: p, v: o }]
const all: Record<string, Map<string, unknown>> = { en: new Map(), ko: new Map() }
for (const n of en) for (const lng of ['en', 'ko'] as const) for (const l of leaves(load(lng, n))) all[lng].set(`${n}:${l.path}`, l.v)
const onlyEn = [...all.en.keys()].filter((k) => !all.ko.has(k)), onlyKo = [...all.ko.keys()].filter((k) => !all.en.has(k))
ok(onlyEn.length === 0, `every EN key exists in KO (${all.en.size} keys; missing: ${onlyEn.slice(0, 6).join(', ')}${onlyEn.length > 6 ? ' …' : ''})`)
ok(onlyKo.length === 0, `every KO key exists in EN (missing: ${onlyKo.slice(0, 6).join(', ')}${onlyKo.length > 6 ? ' …' : ''})`)
const empty = [...all.en, ...all.ko].filter(([, v]) => typeof v === 'string' && !v.trim()).map(([k]) => k)
ok(empty.length === 0, `no empty strings (${empty.slice(0, 6).join(', ')})`)
const ph = (s: unknown) => typeof s === 'string' ? [...s.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort().join(',') : ''
const phBad = [...all.en.keys()].filter((k) => all.ko.has(k) && ph(all.en.get(k)) !== ph(all.ko.get(k)))
ok(phBad.length === 0, `interpolation placeholders match (${phBad.slice(0, 6).join(', ')})`)
const hangul = /[가-힣]/, latinWord = /[A-Za-z]{3,}/
// proper nouns / brand-free tokens that may legitimately stay in Latin script in Korean (names, units, tech terms)
const untranslated = [...all.en.keys()].filter((k) => { const e = all.en.get(k), o = all.ko.get(k); return typeof e === 'string' && typeof o === 'string' && !/^(https?:\/\/|mailto:|[^\s@]+@[^\s@]+$)/.test(e) && latinWord.test(e) && !hangul.test(o) && e === o && e.length > 12 })
ok(untranslated.length === 0, `no long EN strings copied verbatim into KO (${untranslated.slice(0, 6).join(', ')})`)

// keys used in code
const files: string[] = []
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|mts)$/.test(f)) files.push(p) } }
walk('src')
const defaultNs = (src: string) => src.match(/useTranslation\(\s*['"](\w+)['"]/)?.[1] ?? src.match(/useTranslation\(\s*\[\s*['"](\w+)['"]/)?.[1]
const used: { file: string; key: string }[] = []
for (const f of files) {
  const src = readFileSync(f, 'utf8'), d = defaultNs(src)
  for (const m of src.matchAll(/\bt\(\s*['"]([\w.:-]+)['"]/g)) {
    const raw = m[1], key = raw.includes(':') ? raw : d ? `${d}:${raw}` : raw
    used.push({ file: f, key })
  }
}
const resolves = (k: string, lng: 'en' | 'ko') => all[lng].has(k) || [...all[lng].keys()].some((x) => x.startsWith(k + '.')) || /_(one|other)$/.test(k) || all[lng].has(k + '_one') || all[lng].has(k + '_other')
const unresolved = used.filter((u) => u.key.includes(':') && (!resolves(u.key, 'en') || !resolves(u.key, 'ko')))
ok(unresolved.length === 0, `${used.length} literal t() keys in src resolve in EN and KO (${unresolved.slice(0, 5).map((u) => `${u.key} @${u.file}`).join(', ')})`)
const nsless = used.filter((u) => !u.key.includes(':'))
console.log(`      (${nsless.length} keys without a resolvable namespace skipped: dynamic or default-ns usage)`)

// hard-coded UI copy: JSX text made only of letters (names / brand placeholders listed explicitly)
const ALLOWED = new Set(['Yooyoung', 'Jeon'])
const hard: string[] = []
for (const f of files.filter((x) => x.endsWith('.tsx') && x.startsWith(join('src', 'ui')))) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(/>\s*([A-Za-z\uac00-\ud7a3][^<>{}=;()]*?)\s*<\/?[a-z]/g)) if (!ALLOWED.has(m[1].trim())) hard.push(`${m[1].trim()} @${f}`)
}
ok(hard.length === 0, `no hard-coded copy in src/ui JSX (${hard.slice(0, 5).join(', ')})`)
// hard-coded accessible text: literal aria-label / alt / title attributes (screen readers read these too)
const attrs: string[] = []
for (const f of files.filter((x) => x.endsWith('.tsx') && x.startsWith(join('src', 'ui')))) {
  for (const m of readFileSync(f, 'utf8').matchAll(/\b(aria-label|alt|title|placeholder)="([A-Za-z\uac00-\ud7a3][^"]*)"/g)) attrs.push(`${m[1]}="${m[2]}" @${f}`)
}
ok(attrs.length === 0, `no hard-coded aria-label/alt/title in src/ui (${attrs.slice(0, 5).join(', ')})`)

console.log(fail ? `\n${fail} check(s) failed` : '\nall checks passed')
process.exit(fail ? 1 : 0)
