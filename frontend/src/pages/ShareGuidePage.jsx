import { useState } from 'react'
import { createCaptureKey } from '../lib/library'

const ADDRESS = 'https://nixakeaiibzhesdwtelw.supabase.co/functions/v1/knowledge-inbox'

function Copy({ label, value }) {
  const [done, setDone] = useState(false)
  async function copy() { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 2500) } catch { setDone(false) } }
  return <span className="flex items-center gap-2 mt-2">
    <code className="flex-1 min-w-0 break-all rounded-xl bg-elevated px-3 py-2 text-[13px] select-all">{value}</code>
    <button type="button" className="hub-secondary-button" aria-label={`${label} kopieren`} onClick={copy}>{done ? 'Kopiert' : 'Kopieren'}</button>
  </span>
}

// Einmalige Einrichtung: danach steht «Merken» im Teilen-Menü jeder App.
export default function ShareGuidePage() {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function create() {
    setBusy(true); setError('')
    try { setKey(await createCaptureKey()) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return <div className="hub-page space-y-5">
    <h1 className="text-2xl font-bold">Aus Facebook merken</h1>
    <p className="text-muted text-[16px] leading-relaxed">Einmal einrichten, dann reicht es, in Facebook auf «Teilen» und dann auf «Merken» zu tippen. Du musst den Family Hub dafür nicht öffnen.</p>
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}
    {!key ? <button className="hub-button w-full" disabled={busy} onClick={create}>{busy ? 'Bitte warten…' : 'Einrichtung starten'}</button> :
      <ol className="space-y-3 [counter-reset:step]">{[
        <>Öffne auf dem iPhone die App <strong>Kurzbefehle</strong> und tippe oben rechts auf das Plus. Nenne den Kurzbefehl <strong>Merken</strong>.</>,
        <>Tippe auf das <strong>i</strong> und schalte <strong>Im Share-Sheet anzeigen</strong> ein.</>,
        <>Füge die Aktion <strong>Inhalte von URL abrufen</strong> hinzu und setze als URL ein:<Copy label="Adresse" value={ADDRESS} /></>,
        <>Klappe die Aktion auf. Wähle bei Methode <strong>POST</strong> und bei Anfragetext <strong>JSON</strong>. Lege drei Felder vom Typ Text an.</>,
        <>Erstes Feld: Schlüssel <strong>action</strong>, Text <strong>capture</strong>.</>,
        <>Zweites Feld: Schlüssel <strong>key</strong>, als Text dein persönlicher Code:<Copy label="Code" value={key} /></>,
        <>Drittes Feld: Schlüssel <strong>text</strong>, als Text die Variable <strong>Kurzbefehleingabe</strong>.</>,
        <>Füge die Aktion <strong>Mitteilung anzeigen</strong> hinzu und wähle darin <strong>Inhalt der URL</strong>. Fertig.</>,
      ].map((step, i) => <li key={i} className="hub-card !p-4 flex gap-3"><span className="flex-none w-8 h-8 rounded-full grid place-items-center font-bold bg-blue-50 text-blue-700 dark:bg-blue-900 dark:text-blue-200">{i + 1}</span><div className="flex-1 min-w-0 leading-relaxed">{step}</div></li>)}</ol>}
    {key && <p className="text-sm text-muted">Der Code wird nur jetzt angezeigt. Er kann ausschliesslich etwas hinzufügen und nichts lesen. Schicke ihn nicht weiter.</p>}
  </div>
}
