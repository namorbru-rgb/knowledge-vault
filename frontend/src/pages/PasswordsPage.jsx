import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import HubIcon from '../components/HubIcon'
import { family } from '../lib/family'
import { appLink, openApp } from '../lib/onepassword'

const steps = [
  { title: 'Familie einladen', text: <>In 1Password oben links auf das Familienbild tippen, dann <strong>Accounts verwalten</strong>, euer Konto, <strong>Personen</strong> und einladen. Ist das neue Konto eingerichtet, bestätigst du es an derselben Stelle.</> },
  { title: 'Bisherige Passwörter übernehmen', text: <>In den iPhone-<strong>Einstellungen</strong> auf Apps, <strong>Safari</strong> und Exportieren tippen, nur Passwörter auswählen und in Downloads sichern. Das ZIP in der App «Dateien» antippen. Danach in 1Password auf das <strong>Plus</strong>, Daten übernehmen, <strong>Safari</strong> und die CSV-Datei wählen. Zum Schluss ZIP und CSV löschen, auch unter «Zuletzt gelöscht», denn darin sind alle Passwörter lesbar.</> },
  { title: 'Gemeinsame Einträge teilen', text: <>Was ihr beide braucht, in den <strong>gemeinsamen Tresor</strong> der Familie verschieben. Der private Tresor bleibt privat: was darin liegt, sieht nur, wem es gehört.</> },
]

export default function PasswordsPage() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    family.resources()
      .then(all => alive && setRows(all.filter(r => r.kind === 'contract' && appLink(r.details?.onepassword)).sort((a, b) => a.title.localeCompare(b.title))))
      .catch(e => alive && setError(e.message)).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])

  return <div className="hub-page space-y-5">
    <header>
      <h1 className="text-2xl font-bold">Passwörter</h1>
      <p className="text-muted mt-1">Eure Passwörter liegen in 1Password. Der Hub öffnet sie dort und kann sie selbst nicht lesen, auch die KI nicht.</p>
    </header>
    <div>
      <a className="hub-button flex items-center justify-center gap-2" href={openApp}><HubIcon name="key" />1Password öffnen</a>
      <p className="text-sm text-muted mt-2">Passiert nichts, fehlt die App auf diesem Gerät: <a className="underline" href="https://1password.com/downloads/" target="_blank" rel="noreferrer">1Password laden</a></p>
    </div>
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}

    <section className="space-y-3">
      <h2 className="font-semibold">Logins zu euren Verträgen</h2>
      {rows.length > 0 && <nav aria-label="Logins" className="rows">{rows.map(row => <a key={row.id} href={appLink(row.details.onepassword)}>
        <HubIcon name="key" /><span className="flex-1 min-w-0"><strong className="break-words">{row.title}</strong>{row.details.provider && <small>{row.details.provider}</small>}</span></a>)}</nav>}
      {loading && <p className="text-muted">Lade Einträge…</p>}
      {!loading && !error && !rows.length && <p className="text-muted">Noch keiner verknüpft. Unter <Link className="underline" to="/vertraege">Verträge & Fristen</Link> einen Eintrag ändern und den Link aus 1Password einfügen.</p>}
    </section>

    <details className="hub-more"><summary>1Password einrichten</summary>
      <ol className="space-y-4 mt-3">{steps.map((step, i) => <li key={step.title} className="leading-relaxed"><strong className="block">{i + 1}. {step.title}</strong>{step.text}</li>)}</ol>
    </details>
  </div>
}
