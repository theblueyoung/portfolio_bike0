import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useProgress } from '@react-three/drei'
import { useUi } from '../store/journey'

export default function Loading() {
  const { t } = useTranslation('system')
  const ready = useUi((u) => u.warm) // not just the canvas: wait for the prewarm (no shader compile / upload stall after it lifts)
  const { progress } = useProgress()
  const [gone, setGone] = useState(false)
  useEffect(() => { if (ready) { const id = setTimeout(() => setGone(true), 600); return () => clearTimeout(id) } }, [ready])
  if (gone) return null
  const pct = ready ? 100 : Math.max(8, Math.round(progress))
  return (
    <div className={ready ? 'loading done' : 'loading'} role="status" aria-live="polite">
      <span>{t('loading')} {pct}%</span>
      <div className="lbar"><div style={{ width: `${pct}%` }} /></div>
    </div>
  )
}
