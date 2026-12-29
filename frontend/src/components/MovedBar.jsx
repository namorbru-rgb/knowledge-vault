import { useEffect, useState } from 'react'
import HubIcon from './HubIcon'

/** Bestätigt das Verschieben und holt den Eintrag auf Wunsch zurück. */
export default function MovedBar({ move, onUndo, onDone }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (busy || error) return
    const timer = setTimeout(onDone, 60_000)
    return () => clearTimeout(timer)
  }, [busy, error, onDone])
  async function undo() {
    setBusy(true); setError('')
    try { await onUndo() } catch (e) { setError(e.message); setBusy(false) }
  }
  return <div className="moved-bar" role="status">
    <div>
      <p>{error || <>Zu {move.person.name} verschoben{move.already && '. Der Link war dort schon gespeichert.'}</>}</p>
      <button disabled={busy} onClick={undo}>{error ? 'Nochmals' : 'Rückgängig'}</button>
      <button aria-label="Schliessen" onClick={onDone}><HubIcon name="close" /></button>
    </div>
  </div>
}
