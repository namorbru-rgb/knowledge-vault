import { useCallback, useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { family } from '../lib/family'
import { isPicture, pagesOf } from '../lib/documents'
import HubIcon from '../components/HubIcon'
import DocumentViewer from '../components/DocumentViewer'
import DocumentCard from '../components/documents/DocumentCard'
import DocumentSheet from '../components/documents/DocumentSheet'

const empty = { rows: [], persons: [], members: [], grants: [], extractions: [], refs: [], userId: '', providers: [] }

// Zuerst die gespeicherten Dokumente; das Erfassen öffnet erst mit dem Plus.
export default function DocumentsPage() {
  const { newEvent: adding, setNewEvent: setAdding } = useOutletContext()
  const [data, setData] = useState(empty)
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [viewing, setViewing] = useState(null)
  async function load() {
    const [rows, persons, members, grants, extractions, refs, userId, config] = await Promise.all([family.resources(), family.persons(), family.members(), family.grants(), family.extractions(), family.refs(), family.userId(), family.extractionConfig()])
    setData({ rows, persons, members, grants, extractions, refs, userId, providers: config?.providers || [] })
  }
  useEffect(() => { load().catch(e => setError(e.message)).finally(() => setLoading(false)) }, [])
  async function run(action) {
    setBusy(true); setError('')
    try { await action() } catch (e) { setError(e.message); window.scrollTo(0, 0) }
    try { await load() } catch (e) { setError(e.message) }
    setBusy(false)
  }
  async function open(row) {
    if (pagesOf(row).length > 1 || isPicture(row)) return setViewing(row)
    // Sofort öffnen, sonst blockiert der Browser das neue Fenster.
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    try { const url = await family.openDocument(row); if (tab) tab.location.replace(url); else throw new Error('Bitte Pop-ups für Dokumente erlauben.') } catch (e) { tab?.close(); setError(e.message) }
  }
  const close = useCallback(() => setAdding(false), [setAdding])
  const documents = data.rows.filter(r => r.kind === 'document')
  const context = { ...data, busy, run, reload: load, onError: setError }

  return <div className="hub-page space-y-4">
    <header className="flex items-center gap-3">
      <div className="min-w-0 flex-1"><h1 className="text-2xl font-bold">Dokumente</h1>
        {documents.length > 0 && <p className="text-sm text-muted">{documents.length} gespeichert</p>}</div>
      {data.persons.length > 0 && <button type="button" className="hub-button flex items-center gap-2" onClick={() => setAdding(true)}><HubIcon name="plus" className="h-5 w-5" />Hinzufügen</button>}
    </header>
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}
    {loading ? <p className="text-muted">Lade Dokumente…</p> : <>
      {!data.persons.length && !error && <Link to="/family" className="hub-button inline-block">Zuerst ein Profil einrichten</Link>}
      {!documents.length && !error && <p className="text-muted">Noch keine Dokumente.</p>}
      <div className="grid items-start gap-4 sm:grid-cols-2">{documents.map(row => <DocumentCard key={row.id} row={row} all={documents} context={context} onOpen={open} />)}</div>
    </>}
    {adding && data.persons.length > 0 && <DocumentSheet persons={data.persons} onClose={close} onSaved={() => { close(); run(async () => {}) }} />}
    {viewing && <DocumentViewer row={viewing} onClose={() => setViewing(null)} />}
  </div>
}
