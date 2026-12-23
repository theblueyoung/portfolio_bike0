import { lazy, Suspense, useEffect } from 'react'
import { useUi } from './store/journey'
import { useStory, startFlight, closeGallery, releaseFlight } from './store/story'
import { useInput } from './hooks/useInput'
import { useHash, clearHash } from './hooks/useHash'
import Intro from './ui/Intro'
import Hud from './ui/Hud'
import GateGallery, { FlightCue } from './ui/GateGallery'

const continueFlight = () => releaseFlight('works')
const noop = () => {}
import LangToggle from './ui/LangToggle'
import Works from './ui/Works'
import Sections, { isOverlayHash } from './ui/Sections'
import Loading from './ui/Loading'
import ScrollCursor from './ui/ScrollCursor'
import ContactView from './ui/ContactView'
import ContactTease from './ui/ContactTease'
import './ui/ux.css'
import Chrome from './ui/Chrome'
import ErrorBoundary from './ui/ErrorBoundary'

const Scene = lazy(() => import('./scene/Scene'))

export default function App() {
  const started = useUi((u) => u.started)
  const ready = useUi((u) => u.ready)
  const menuOpen = useUi((u) => u.menuOpen)
  const gallery = useStory((s) => s.phase === 'gallery') // legacy scripted stop (no longer on the route)
  const menuGallery = useStory((s) => s.gallery) // gallery opened from the menu (the film pauses meanwhile)
  const flightWorks = useStory((s) => s.works) // PM-FLIGHT: film held in the clouds with the works carousel (separate from the menu gallery)
  const flightContact = useStory((s) => s.contact) // film held under the Harbour Bridge
  const leftCue = useStory((s) => s.cue === 'left') // PM-FLIGHT: post-bridge hold waiting for the left gesture
  const worksOpen = isOverlayHash(useHash())
  const showFlightWorks = flightWorks && !menuGallery && !menuOpen && !worksOpen
  // active on the intro too: the first scroll down starts the ride. The in-flight carousel owns its input (useInput reads the left gesture).
  useInput(ready && !worksOpen && !menuOpen && !menuGallery && !flightWorks && !flightContact)
  useEffect(() => { if ((menuGallery || flightWorks || flightContact || gallery) && location.hash === '#about') clearHash() }, [menuGallery, flightWorks, flightContact, gallery])
  return (
    <ErrorBoundary>
      <div className="stage"><Suspense fallback={null}><Scene /></Suspense></div>
      <Intro /> {/* always mounted: it shows the title, then the welcome + bio copy during the 8 s walk-to-bike, then unmounts its own UI */}
      {started && <Hud />}
      {gallery && <GateGallery onFinish={startFlight} />}
      {menuGallery && !gallery && <GateGallery onFinish={closeGallery} onClose={closeGallery} />}
      {showFlightWorks && !gallery && <GateGallery onFinish={noop} onContinue={continueFlight} />}
      {leftCue && !menuOpen && !menuGallery && <FlightCue />}
      {flightContact && !menuOpen && !menuGallery && !worksOpen && <ContactView />}
      {ready && <ScrollCursor />}
      {!flightContact && <ContactTease />}
      <LangToggle />
      {ready && <Chrome />}
      <Works />
      <Sections />
      <Loading />
    </ErrorBoundary>
  )
}
