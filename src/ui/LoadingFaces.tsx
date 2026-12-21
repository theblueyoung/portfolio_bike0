import { useEffect, useState } from 'react'

/** Loading screen (owner 12/18): the owner's five face renders, cross-faded in a loop so the expression keeps changing. Same pose in
 *  every frame, so the fade reads as the face moving. Private preview images (public/private-faces): local only, never deployed. */
const N = 5, STEP_MS = 300
const src = (i: number) => `${import.meta.env.BASE_URL}private-faces/f${i}.webp`

export default function LoadingFaces() {
  const [i, setI] = useState(0)
  useEffect(() => { const id = setInterval(() => setI((v) => (v + 1) % N), STEP_MS); return () => clearInterval(id) }, [])
  return (
    <div className="lfaces" aria-hidden="true">
      {Array.from({ length: N }, (_, k) => <img key={k} src={src(k)} alt="" decoding="async" className={k === i ? 'on' : ''} />)}
    </div>
  )
}
