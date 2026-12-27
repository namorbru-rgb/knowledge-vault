import { useEffect, useState } from 'react'
import { sharing } from '../lib/sharing'

export function Switch({ label, on, disabled, onChange }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="switch" onClick={() => onChange(!on)} />
}
export default function KnowledgeSharing() {
  const [people, setPeople] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = async () => setPeople(await sharing.load())
  useEffect(() => { load().catch(e => setError(e.message)) }, [])
  async function change(work) {
    setBusy(true); setError('')
    try { await work(); sharing.asked(); await load() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  if (!people.length && !error) return null
  return <section aria-labelledby="sharing-heading" className="space-y-2">
    <h2 id="sharing-heading" className="font-semibold text-lg">Wer darf mein Wissen lesen?</h2>
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}
    <div className="rows">{people.flatMap(p => [
      <div key={p.id}><span className="flex-1"><strong>{p.name}</strong><small>{p.sharesWithMe ? 'Teilt das eigene Wissen auch mit dir' : 'Nur lesen, nichts ändern'}</small></span>
        <Switch label={`${p.name} darf mein Wissen lesen`} on={p.sees} disabled={busy} onChange={on => change(() => sharing.setPerson(p.id, on))} /></div>,
      <div key={`${p.id}-ai`}><span className="flex-1"><strong>KI-Assistenten von {p.name}</strong><small>Keine Gesundheitseinträge, keine Dokumente</small></span>
        <Switch label={`KI-Assistenten von ${p.name} dürfen mein Wissen lesen`} on={p.ai} disabled={busy || (!p.sees && !p.ai)} onChange={on => change(() => sharing.setAi(p.id, on))} /></div>,
    ])}</div>
  </section>
}
