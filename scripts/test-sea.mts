/** Sydney sea module: builds, shares sky uniforms by reference, animates via uTime, disposes cleanly. */
import * as THREE from 'three'
import { createSea, setSeaTime } from '../src/scene/sydney/sea.build.ts'

let fail = 0
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS  ' : 'FAIL  ') + m); if (!c) fail++ }
const top = { value: new THREE.Color('#86aedb') }, hor = { value: new THREE.Color('#f6d5b2') }
const sea = createSea({ width: 160, depth: 120, skyTop: top, skyHorizon: hor })
const m = sea.object as THREE.Mesh
ok(m.rotation.x === -Math.PI / 2, 'lies flat (shore = local +Y edge = world -Z)')
ok(sea.material.uniforms.uHalf.value === 60, 'uHalf = depth / 2 (waterline offset)')
ok(sea.material.uniforms.uTop === top && sea.material.uniforms.uHorizon === hor, 'sky colours shared by reference (follow the app sky)')
ok(sea.material.fog === true && 'fogColor' in sea.material.uniforms, 'honours scene fog')
setSeaTime(sea.material, 12.5); ok(sea.material.uniforms.uTime.value === 12.5, 'time uniform drives the animation')
ok(/0\.52 - uTime/.test(sea.material.fragmentShader), 'swell travels toward the shore')
let geoGone = false, matGone = false
m.geometry.addEventListener('dispose', () => { geoGone = true }); sea.material.addEventListener('dispose', () => { matGone = true })
sea.dispose(); ok(geoGone && matGone, 'dispose releases geometry + material')
console.log(fail ? `\n${fail} failed` : '\nall checks passed'); if (fail) process.exit(1)
