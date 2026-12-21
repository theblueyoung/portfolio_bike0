import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useProgress } from '@react-three/drei'
import { useUi } from '../store/journey'
import LoadingFaces from './LoadingFaces'

/** the white name card stays at least this long, however fast the scene loads (owner 12/18: the name is seen first) */
export const MIN_LOAD_MS = 3700 // long enough to see the head turn once (owner 12/18); was 0: owner 12/18 (later): no name on the loading card, so no minimum hold
export function useLoaded() {
  const warm = useUi((u) => u.warm)
  const [held, setHeld] = useState(true)
  useEffect(() => { const id = setTimeout(() => setHeld(false), MIN_LOAD_MS); return () => clearTimeout(id) }, [])
  return warm && !held
}

export default function Loading() {
  const { t } = useTranslation('system')
  const ready = useLoaded() // wait for the prewarm, not just the canvas (no compile / upload stall after it lifts)
  const { progress } = useProgress()
  const [gone, setGone] = useState(false)
  useEffect(() => { if (ready) { const id = setTimeout(() => setGone(true), 600); return () => clearTimeout(id) } }, [ready])
  if (gone) return null
  const pct = ready ? 100 : Math.max(8, Math.round(progress))
  return (
    <div className={ready ? 'loading done' : 'loading'} role="status" aria-live="polite">
      <LoadingFaces />
      <span>{t('loading')} {pct}%</span>
      <div className="lbar"><div style={{ width: `${pct}%` }} /></div>
    </div>
  )
}
