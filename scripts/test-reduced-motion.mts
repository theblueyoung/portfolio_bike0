/**
 * Reduced Motion guard (static): every module that animates by *time* (clock.elapsedTime, performance.now in a frame
 * loop, gsap tweens) must also read the `reduced` flag. Scroll-scrubbed motion (driven only by journey position, e.g. the
 * Sydney flight film / jet) is user-initiated and allowed. Plus checks on the pieces with explicit reduced paths.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { flickPx } from '../src/hooks/useInput.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++ }
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : [] })
const src = walk('src')

// modules with time-driven animation
const TIME = /clock\.elapsedTime|\bs\.clock\b|gsap\.(to|from|fromTo|timeline)\(|performance\.now\(\)\s*\/|uTime\.value\s*=/
// not animation: focus/raf bookkeeping, progress bar mirrors journey position, kit builders whose time comes from their wrapper
const ALLOW = new Set(['src/hooks/useDialogFocus.ts', 'src/ui/Hud.tsx', 'src/scene/sydney/lifesaving.ts', 'src/scene/sydney/vegetation.build.ts', 'src/scene/sydney/sea.build.ts'])
const missing = src.filter((f) => TIME.test(readFileSync(f, 'utf8')) && !ALLOW.has(f.replace(/\\/g, '/')) && !/\breduced\b/.test(readFileSync(f, 'utf8')))
ok(missing.length === 0, `time-animated modules honour Reduced Motion (${missing.join(', ') || 'all'})`)

const rig = readFileSync('src/scene/Rig.tsx', 'utf8')
ok(/duration:\s*reduced\s*\?\s*0\.01/.test(rig), 'intro camera tween is instant under Reduced Motion')
ok(/journey\.current = reduced \? journey\.target/.test(rig), 'Skip / chapter jumps snap instead of easing')
ok(/\} else if \(reduced\) \{/.test(rig) && /journey\.impulse \/ FRICTION/.test(rig), 'no coasting: input → fixed distance (same as a normal coast), eased to rest')
const ease = Number(/REDUCED_EASE = ([\d.]+)/.exec(rig)?.[1]); ok(ease >= 6, `REDUCED_EASE ${ease}/s → 95 % at rest within ${(3 / ease).toFixed(2)} s`)
ok(/s\.dist = reduced \? dist/.test(rig) && /s\.fov = reduced \? fovGoal/.test(rig), 'camera distance / height / fov: no easing drift')
ok(flickPx([{ t: 0, y: 300 }, { t: 40, y: 0 }], 50, true) === 0, 'touch flick boost off')
ok(/addEventListener\?\.\('change'/.test(readFileSync('src/store/journey.ts', 'utf8')), 'OS setting followed live (matchMedia change)')
const css = readFileSync('src/styles.css', 'utf8')
ok(/@media \(prefers-reduced-motion: reduce\) \{ \* \{ animation: none !important; transition: none !important; \} \}/.test(css), 'CSS animations / transitions off')
console.log(fail ? `\n${fail} failed` : '\nall checks passed'); if (fail) process.exit(1)
