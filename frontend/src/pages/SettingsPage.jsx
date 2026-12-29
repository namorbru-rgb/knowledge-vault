import { useState } from 'react'

export const CONNECTOR = 'https://nixakeaiibzhesdwtelw.supabase.co/functions/v1/knowledge-mcp'

export default function SettingsPage() {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try { await navigator.clipboard.writeText(CONNECTOR); setCopied(true) } catch { setCopied(false) }
  }

  return (
    <div className="hub-page space-y-7">
      <h1 className="text-2xl font-bold">KI-Assistenten</h1>

      <section className="hub-card space-y-3">
        <h2 className="text-lg font-semibold">Claude oder ChatGPT mit dem Wissen verbinden</h2>
        <ol className="list-decimal pl-5 space-y-2 text-[15px]">
          <li>Adresse kopieren.</li>
          <li>In Claude oder ChatGPT unter «Connectors» einen eigenen Connector hinzufügen und die Adresse einsetzen.</li>
          <li>Mit deinem Family-Hub-Konto anmelden und zustimmen.</li>
        </ol>
        <p className="break-all rounded-xl bg-elevated px-3 py-2 text-sm select-all">{CONNECTOR}</p>
        <button type="button" className="hub-button" onClick={copy}>{copied ? 'Kopiert' : 'Adresse kopieren'}</button>
        <p className="text-sm text-muted">Der Assistent liest dein Wissen und das, was andere für deine Assistenten freigegeben haben. Gesundheitseinträge und Dokumente sieht er nie. Speichern kann er nur das Ergebnis eines Fake-Checks.</p>
      </section>
    </div>
  )
}
