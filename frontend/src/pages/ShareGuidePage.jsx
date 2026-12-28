import { useEffect, useState } from 'react'
import { shareKeys } from '../lib/library'

const ADDRESS = 'https://nixakeaiibzhesdwtelw.supabase.co/functions/v1/knowledge-inbox'

// iOS lässt Web-Apps nicht ins Teilen-Menü. Ein Kurzbefehl mit einer einzigen
// Aktion schon: er ruft die persönliche Adresse mit dem geteilten Link auf.
export default function ShareGuidePage() {
  const [address, setAddress] = useState('')
  const [exists, setExists] = useState(false)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { shareKeys.exists().then(setExists).catch(() => {}) }, [])
  async function run(work) {
    setBusy(true); setError('')
    try { await work() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const start = () => run(async () => { setAddress(`${ADDRESS}?k=${await shareKeys.create()}&u=`); setExists(true) })
  const stop = () => window.confirm('Danach speichern bereits eingerichtete Teilen-Knöpfe nichts mehr. Ausschalten?')
    && run(async () => { await shareKeys.removeAll(); setExists(false); setAddress('') })
  async function copy() {
    try { await navigator.clipboard.writeText(address); setCopied(true) } catch { setError('Kopieren ging nicht. Halte die Adresse gedrückt und wähle «Kopieren».') }
  }
  const steps = [
    <>Kopiere deine persönliche Adresse:
      <code className="block mt-2 break-all rounded-xl bg-elevated px-3 py-2 text-[13px] select-all">{address}</code>
      <button type="button" className="hub-button w-full mt-2" onClick={copy}>{copied ? 'Kopiert' : 'Adresse kopieren'}</button></>,
    <>Öffne einen neuen Kurzbefehl:
      <a className="hub-secondary-button flex items-center justify-center w-full mt-2" href="shortcuts://create-shortcut">Kurzbefehle öffnen</a></>,
    <>Suche nach <strong>URL abrufen</strong> und tippe auf <strong>Inhalte von URL abrufen</strong>.</>,
    <>Tippe in das Feld <strong>URL</strong> und setze die Adresse ein. Lass den Cursor ganz am Ende und tippe über der Tastatur auf <strong>Kurzbefehleingabe</strong>.</>,
    <>Suche nach <strong>Ergebnis anzeigen</strong> und füge es darunter hinzu. So siehst du jedes Mal, ob es geklappt hat.</>,
    <>Tippe oben auf den Namen und nenne ihn <strong>Merken</strong>. Tippe dann auf das <strong>i</strong> und schalte <strong>Im Share-Sheet anzeigen</strong> ein. Fertig.</>,
  ]
  return <div className="hub-page space-y-5">
    <h1 className="text-2xl font-bold">Direkt teilen</h1>
    <p className="text-muted text-[16px] leading-relaxed">Einmal einrichten, dann merkst du dir Links aus Facebook, YouTube, X, Safari und anderen Apps über «Teilen» und «Merken». Ohne Kopieren, und ohne den Family Hub zu öffnen.</p>
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}
    {!address ? <button className="hub-button w-full" disabled={busy} onClick={start}>{busy ? 'Bitte warten…' : exists ? 'Nochmals einrichten' : 'Einrichtung starten'}</button> : <>
      <ol className="space-y-3">{steps.map((step, i) => <li key={i} className="hub-card !p-4 flex gap-3"><span className="flex-none w-8 h-8 rounded-full grid place-items-center font-bold bg-blue-50 text-blue-700 dark:bg-blue-900 dark:text-blue-200">{i + 1}</span><div className="flex-1 min-w-0 leading-relaxed">{step}</div></li>)}</ol>
      <p className="text-sm text-muted">Die Adresse gehört nur dir und wird nur jetzt angezeigt. Wer sie hat, kann bei dir Links hinzufügen, aber nichts lesen. Gib auch den fertigen Kurzbefehl nicht weiter, sonst landen fremde Links bei dir: Jede Person richtet ihn im eigenen Family Hub ein.</p>
    </>}
    <section className="space-y-2">
      <h2 className="font-semibold text-lg">So teilst du danach</h2>
      <ul className="hub-card !p-4 space-y-2 leading-relaxed">
        <li><strong>Safari:</strong> Teilen, dann «Merken»</li>
        <li><strong>Facebook und YouTube:</strong> Teilen, dann «Mehr», dann «Merken»</li>
        <li><strong>X:</strong> Teilen, dann «Teilen über», dann «Merken»</li>
      </ul>
      <p className="text-sm text-muted">«Merken» steht anfangs weiter unten in der Liste. Über «Aktionen bearbeiten» ganz unten holst du es nach oben. Beim ersten Mal fragt das iPhone, ob es sich mit dem Family Hub verbinden darf: «Immer erlauben».</p>
    </section>
    {exists && <button className="hub-secondary-button w-full" disabled={busy} onClick={stop}>Teilen ausschalten</button>}
  </div>
}
