import { useEffect, useState } from 'react'
import { sharing } from '../lib/sharing'

// Fragt einmalig, ob die KI-Assistenten der Person, die das Wissen schon sieht, es ebenfalls lesen dürfen.
export default function AiPrompt() {
  const [person, setPerson] = useState(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    let alive = true
    if (sharing.wasAsked()) return
    sharing.load().then(people => alive && setPerson(people.find(p => p.sees && !p.ai) || null)).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!person) return null
  async function answer(allow) {
    try {
      if (allow) await sharing.setAi(person.id, true)
      sharing.asked(); setPerson(null)
    } catch { setError(true) }
  }
  return <section className="hub-card mt-3 space-y-3" aria-label="KI-Assistenten">
    <h2 className="font-semibold text-[17px]">Dürfen die KI-Assistenten von {person.name} dein Wissen lesen?</h2>
    <p className="text-[15px] leading-relaxed text-muted">Dann wissen sie, was euch interessiert, und können dir Gemerktes heraussuchen. Eure Gesundheitseinträge und Dokumente bleiben ausgeschlossen. Du kannst das unter «Mehr» jederzeit ändern.</p>
    {error && <p role="alert" className="hub-feedback-error">Das hat nicht geklappt. Bitte nochmals versuchen.</p>}
    <div className="flex gap-3">
      <button className="hub-secondary-button flex-1" onClick={() => answer(false)}>Nein</button>
      <button className="hub-button flex-1" onClick={() => answer(true)}>Ja, erlauben</button>
    </div>
  </section>
}
