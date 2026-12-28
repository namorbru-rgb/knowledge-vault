import { useEffect, useState } from 'react'
import { shareKeys } from '../lib/library'

const ADDRESS = 'https://nixakeaiibzhesdwtelw.supabase.co/functions/v1/knowledge-inbox'

// Für die KI der Kurzbefehle-App (ab iOS 27): sie baut den Kurzbefehl aus dieser Beschreibung.
const describe = address => `Erstelle einen Kurzbefehl mit dem Namen «Merken». Er wird im Share-Sheet angezeigt und empfängt von dort URLs, Safari-Webseiten und Text. Er hat genau zwei Aktionen und fragt beim Ausführen nach nichts.

Aktion 1: «Inhalte von URL abrufen» mit der Methode GET. Die URL besteht aus der folgenden Adresse und direkt dahinter, ohne Leerzeichen, der Kurzbefehleingabe:
${address}

Aktion 2: «Ergebnis anzeigen» mit dem Inhalt der URL aus Aktion 1.`

const Value = ({ children }) => <span className="inline-block rounded-lg px-2 bg-blue-50 text-blue-700 dark:bg-blue-900 dark:text-blue-200">{children}</span>
/** So sieht der fertige Kurzbefehl aus, zum Vergleichen. */
function Finished() {
  const boxes = [
    <><Value>URLs</Value> vom <Value>Share-Sheet</Value> empfangen</>,
    <>Inhalte von <Value>https://…&amp;u=</Value> <Value>Kurzbefehleingabe</Value> abrufen</>,
    <><Value>Inhalt der URL</Value> anzeigen</>,
  ]
  return <div role="group" aria-label="So sieht der fertige Kurzbefehl aus" className="mt-3 rounded-2xl bg-elevated p-3">
    <p className="text-center font-semibold">Merken</p>
    {boxes.map((box, i) => <div key={i} className="mt-2 rounded-xl bg-surface px-3 py-2 leading-8">{box}</div>)}
  </div>
}
function Steps({ items }) {
  return <ol className="space-y-3">{items.map((step, i) => <li key={i} className="hub-card !p-4 flex gap-3"><span className="flex-none w-8 h-8 rounded-full grid place-items-center font-bold bg-blue-50 text-blue-700 dark:bg-blue-900 dark:text-blue-200">{i + 1}</span><div className="flex-1 min-w-0 leading-relaxed">{step}</div></li>)}</ol>
}

// iOS lässt Web-Apps nicht ins Teilen-Menü. Ein Kurzbefehl mit einer einzigen
// Aktion schon: er ruft die persönliche Adresse mit dem geteilten Link auf.
export default function ShareGuidePage() {
  const [address, setAddress] = useState('')
  const [exists, setExists] = useState(false)
  const [copied, setCopied] = useState('')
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
  async function copy(what, text) {
    try { await navigator.clipboard.writeText(text); setCopied(what) } catch { setError('Kopieren ging nicht. Halte den Text gedrückt und wähle «Kopieren».') }
  }
  const open = <a className="hub-secondary-button flex items-center justify-center w-full mt-2" href="shortcuts://create-shortcut">Kurzbefehle öffnen</a>
  const quick = [
    <>Kopiere den Bauplan. Deine persönliche Adresse steht schon darin.
      <button type="button" className="hub-button w-full mt-2" onClick={() => copy('plan', describe(address))}>{copied === 'plan' ? 'Kopiert' : 'Bauplan kopieren'}</button></>,
    <>Öffne die Kurzbefehle-App. Setze den Text in das Feld ein, in dem du den Kurzbefehl <strong>beschreiben</strong> kannst, und schick ihn ab.{open}
      <span className="block mt-2 text-sm text-muted">Siehst du das Feld nicht, tippe oben rechts auf das Plus.</span></>,
    <>Vergleiche das Ergebnis. Es braucht genau diese drei Kästen, sinngemäss:<Finished /></>,
  ]
  const byHand = [
    <>Kopiere deine persönliche Adresse:
      <code className="block mt-2 break-all rounded-xl bg-elevated px-3 py-2 text-[13px] select-all">{address}</code>
      <button type="button" className="hub-secondary-button w-full mt-2" onClick={() => copy('address', address)}>{copied === 'address' ? 'Kopiert' : 'Adresse kopieren'}</button></>,
    <>Lege einen neuen Kurzbefehl an und suche nach <strong>Inhalte von URL</strong>. Tippe auf <strong>Inhalte von URL abrufen</strong>. «Nach URL fragen» ist die falsche Aktion: Lösche sie mit dem x, falls sie da ist.</>,
    <>Tippe im Kasten auf <strong>URL</strong> und setze die Adresse ein. Lass den Cursor am Ende und tippe über der Tastatur auf <strong>Kurzbefehleingabe</strong>.</>,
    <>Suche nach <strong>Ergebnis anzeigen</strong> und füge es hinzu.</>,
    <>Tippe unten auf das <strong>i</strong> und schalte <strong>Im Share-Sheet anzeigen</strong> ein. Nenne den Kurzbefehl oben <strong>Merken</strong> und vergleiche ihn mit dem Bild weiter oben.</>,
  ]
  return <div className="hub-page space-y-5">
    <h1 className="text-2xl font-bold">Direkt teilen</h1>
    <p className="text-muted text-[16px] leading-relaxed">Einmal einrichten, dann merkst du dir Links aus Facebook, YouTube, X, Safari und anderen Apps über «Teilen» und «Merken». Ohne Kopieren, und ohne den Family Hub zu öffnen.</p>
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}
    {!address ? <button className="hub-button w-full" disabled={busy} onClick={start}>{busy ? 'Bitte warten…' : exists ? 'Nochmals einrichten' : 'Einrichtung starten'}</button> : <>
      <Steps items={quick} />
      <p className="text-[15px] leading-relaxed"><strong>Teste es gleich:</strong> Öffne in Safari eine Seite, tippe auf Teilen und dann auf «Merken». Es muss «Gemerkt bei» und dein Name erscheinen. Fehlt «Merken» in der Liste, tippe im Kurzbefehl unten auf das <strong>i</strong> und schalte <strong>Im Share-Sheet anzeigen</strong> ein.</p>
      <details className="hub-card !p-4">
        <summary className="font-semibold min-h-[44px] flex items-center cursor-pointer">Kein Feld zum Beschreiben? Von Hand einrichten</summary>
        <p className="text-sm text-muted mb-3">Das Beschreiben braucht iOS 27, ein iPhone 15 Pro oder neuer und eingeschaltete Apple Intelligence.</p>
        <Steps items={byHand} />
      </details>
      <p className="text-sm text-muted">Bauplan und Adresse gehören nur dir und werden nur jetzt angezeigt. Wer die Adresse hat, kann bei dir Links hinzufügen, aber nichts lesen. Gib auch den fertigen Kurzbefehl nicht weiter, sonst landen fremde Links bei dir: Jede Person richtet ihn im eigenen Family Hub ein.</p>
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
