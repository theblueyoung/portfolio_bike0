/**
 * Shared harness for scripts/test-a11y-*.mts.
 * - pure checks always run; browser checks need Playwright + Chromium (skipped with a clear SKIP line if missing)
 * - uses a server already running on PORT (default 4173; e.g. PORT=5187 for a dev server), otherwise builds fresh,
 *   starts `vite preview` and stops it again at the end
 * - SwiftShader flags so it also runs without a GPU (cloud / CI)
 */
import { createRequire } from 'node:module'
import { spawn, execSync, type ChildProcess } from 'node:child_process'

const require = createRequire(import.meta.url)
export const PORT = Number(process.env.PORT || 4173)
export const BASE = `http://localhost:${PORT}/`

let fail = 0
export const ok = (c: boolean, m: string) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++ }
export const done = () => { console.log(fail ? `\n${fail} failed` : '\nall checks passed'); process.exit(fail ? 1 : 0) }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PW = any
const loadPlaywright = (): PW | null => { try { return require('playwright') } catch { return null } }
const up = async () => { try { return (await fetch(BASE)).ok } catch { return false } }

/** Run `fn` with a Chromium browser against the preview. Starts/stops the preview only if it wasn't already running. */
export async function withBrowser(fn: (browser: PW) => Promise<void>, launch: { channel?: string; args?: string[]; ignoreDefaultArgs?: string[] } = {}) {
  const pw = loadPlaywright()
  if (!pw) { console.log('SKIP  browser checks: playwright is not installed (npm i -D playwright && npx playwright install chromium)'); return }
  let server: ChildProcess | null = null
  if (!(await up())) {
    execSync('npx vite build', { stdio: 'ignore' }) // fresh build: never test a stale dist/
    server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true })
    for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250))
  }
  const browser = await pw.chromium.launch({ ...launch, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(launch.args ?? [])] })
  try { await fn(browser) } finally {
    await browser.close()
    if (server?.pid) { try { process.kill(-server.pid) } catch { /* already gone */ } }
  }
}

/** Describe document.activeElement (run in the page). */
export const activeDesc = () => {
  const a = document.activeElement as HTMLElement | null
  if (!a || a === document.body) return 'BODY'
  return `${a.tagName.toLowerCase()}.${[...a.classList].join('.')} "${(a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 30)}"`
}
