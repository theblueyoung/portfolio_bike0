import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import i18n from 'i18next'
import { useUi, journey } from '../store/journey'
import { go } from '../hooks/useHash'
import { restBlend } from '../scene/rider/motion'
import { useLoaded } from './Loading'
import './intro.css'

// New intro strings live here (locale files are out of scope for this pass); merged into the `intro` namespace, existing keys win.
i18n.addResourceBundle('en', 'intro', {
  welcome: 'Welcome to my World',
  bio: 'I design interfaces and interactions for the web, shaped by the streets I grew up on and the cities I have ridden through since.',
}, true, false)
i18n.addResourceBundle('ko', 'intro', {
  welcome: 'Welcome to my World',
  bio: '어린 시절 자란 골목과 그 뒤로 달려온 도시들에서 영감을 받아, 웹의 인터페이스와 인터랙션을 디자인합니다.',
}, true, false)

type Phase = 'idle' | 'wait' | 'bio' | 'done'
const AUTO_START_MS = 1700 // loading fade (~0.7 s) + the name alone in the centre for about a second, then the rider appears // owner 12/18: the ride opens by itself once the white loading screen lifts

export default function Intro() {
  const { t } = useTranslation(['intro', 'ui'])
  const started = useUi((u) => u.started)
  const reduced = useUi((u) => u.reduced)
  const warm = useLoaded()
  const [phase, setPhase] = useState<Phase>('idle')

  useEffect(() => { // no scroll needed: the rider appears on their own while the name rises to the top
    if (!warm || started) return
    const id = setTimeout(() => { const u = useUi.getState(); if (!u.started) u.setStarted(true) }, AUTO_START_MS)
    return () => clearTimeout(id)
  }, [warm, started])

  useEffect(() => {
    if (!started) { setPhase('idle'); return }
    if (reduced) { setPhase('done'); return } // reduced motion: no name / bio sequence
    setPhase('wait')
    // the name stays up while the rider appears, then turns into the bio once they stand with a foot down; it leaves when they ride off
    const b = setInterval(() => setPhase((p) => ((p === 'wait' || p === 'bio') && journey.current > 0.04 ? 'done' : p === 'wait' && restBlend() > 0.7 ? 'bio' : p === 'bio' && restBlend() < 0.3 ? 'done' : p)), 150)
    return () => clearInterval(b)
  }, [started, reduced])

  if (!warm || phase === 'done' || (started && reduced)) return null
  return (
    <div className={`iv${reduced ? ' iv-reduced' : ''}`} data-phase={phase}>
      {(
        <header className="iv-top">
          <h1 className="iv-name">Yooyoung Jeon</h1>
          <p className="iv-role">{t('intro:role')}</p>
        </header>
      )}
      {phase === 'idle' && (
        <footer className="iv-foot">
          <span>{t('ui:hintKeys')}</span>
          <button className="iv-link" onClick={() => go('#works')}>{t('ui:explore')}</button>
        </footer>
      )}
      <p className="iv-bio" aria-hidden={phase !== 'bio'}>{t('intro:bio')}</p>
    </div>
  )
}
