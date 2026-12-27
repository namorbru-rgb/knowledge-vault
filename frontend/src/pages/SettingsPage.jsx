import { useState } from 'react'
import { getApiKey, setApiKey, getModel, setModel } from '../lib/claude'

export const CONNECTOR = 'https://nixakeaiibzhesdwtelw.supabase.co/functions/v1/knowledge-mcp'

export default function SettingsPage() {
  const [claudeKey, setClaudeKey] = useState(() => getApiKey())
  const [claudeModel, setClaudeModel] = useState(() => getModel())
  const [keySaved, setKeySaved] = useState(false)
  const [copied, setCopied] = useState(false)

  function saveClaudeSettings(e) {
    e.preventDefault()
    setApiKey(claudeKey.trim())
    setModel(claudeModel.trim() || 'claude-sonnet-4-6')
    setKeySaved(true)
    setTimeout(() => setKeySaved(false), 2000)
  }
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
        <p className="text-sm text-muted">Der Assistent liest dein Wissen und das, was andere für deine Assistenten freigegeben haben. Gesundheitseinträge und Dokumente sieht er nie, und ändern kann er nichts.</p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Sprach-Chat</h2>
        <p className="text-sm text-muted">
          Der Sprach-Chat braucht einen eigenen Schlüssel von Anthropic.
          Er wird ausschliesslich in diesem Browser gespeichert.
        </p>
        <form onSubmit={saveClaudeSettings} className="bg-surface border border-line rounded-xl p-4 space-y-3">
          <div>
            <label className="block text-sm text-fg mb-2">Schlüssel von Anthropic</label>
            <input
              type="password"
              autoComplete="off"
              placeholder="sk-ant-…"
              value={claudeKey}
              onChange={e => setClaudeKey(e.target.value)}
              className="w-full bg-app border border-line rounded-lg px-3 py-2 text-fg placeholder:text-muted focus:outline-none focus:border-blue-500 font-mono text-sm"
            />
          </div>
          <div>
            <label className="block text-sm text-fg mb-2">Modell</label>
            <input
              type="text"
              placeholder="claude-sonnet-4-6"
              value={claudeModel}
              onChange={e => setClaudeModel(e.target.value)}
              className="w-full bg-app border border-line rounded-lg px-3 py-2 text-fg placeholder:text-muted focus:outline-none focus:border-blue-500 font-mono text-sm"
            />
            <p className="text-xs text-subtle mt-1">Empfohlen: claude-sonnet-4-6 (Standard), alternativ claude-haiku-4-5-20251001 für schneller/günstiger.</p>
          </div>
          <div className="flex items-center gap-3">
            <button type="submit" className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium">
              Speichern
            </button>
            {keySaved && <span className="text-sm text-green-600 dark:text-green-400">Gespeichert.</span>}
          </div>
        </form>
      </section>
    </div>
  )
}
