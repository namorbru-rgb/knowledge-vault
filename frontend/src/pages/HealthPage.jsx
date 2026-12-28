import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { family, symptomCatalog, localDay } from '../lib/family'
import { parseHealthSentence } from '../lib/healthSentence'
import { healthOverview, isOpenCase } from '../lib/healthOverview'
import { deadlineText, remindedContracts } from '../lib/contracts'
import { belongsToHealth, isPicture, pagesOf } from '../lib/documents'
import DocumentViewer from '../components/DocumentViewer'
import { careRows } from '../lib/careRecords'
import HealthChat from '../components/health/HealthChat'
import PersonOverview from '../components/health/PersonOverview'
import CareRecords from '../components/health/CareRecords'
import DetailedEntry, { detailedModes } from '../components/health/DetailedEntry'
import PushSettings from '../components/PushSettings'

export default function HealthPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const fromReminder = useLocation().state?.reminder === true
  const action = searchParams.get('action')
  // «Beschwerde erfassen» führt zum Chat oben, nicht ins Formular.
  const [mode, setMode] = useState(detailedModes.includes(action) ? action : 'symptom')
  const [detailed, setDetailed] = useState(detailedModes.includes(action) && action !== 'symptom')
  const [data, setData] = useState({ rows: [], persons: [], members: [], grants: [], doses: [], refs: [], userId: '' })
  const [personId, setPersonId] = useState('')
  const [records, setRecords] = useState({ personId: '', data: null })
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [viewing, setViewing] = useState(null)

  async function load() {
    const [rows, persons, members, grants, doses, refs, userId] = await Promise.all([
      family.resources(), family.selectableProfiles(), family.members(),
      family.grants(), family.doses(), family.refs(), family.userId(),
    ])
    // Verträge und Ausweise haben ihre eigene Seite und gehören nicht in die Gesundheit.
    setData({ rows: rows.filter(r => r.kind !== 'contract' && belongsToHealth(r, refs)), persons, members, grants, doses, refs, userId, deadlines: remindedContracts(rows, localDay()) })
    setPersonId(current => (persons.some(p => p.id === current) ? current
      : persons.find(p => p.profile_owner_id === userId && p.fh_kind === 'self')?.id || persons[0]?.id || ''))
  }
  useEffect(() => {
    let mounted = true
    load().catch(err => { if (mounted) setError(err.message) }).finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])
  useEffect(() => {
    if (detailedModes.includes(action)) { setMode(action); setDetailed(action !== 'symptom') }
  }, [action])

  const { rows, persons, members, grants, doses, refs, userId } = data
  const person = persons.find(p => p.id === personId)
  const careId = person?.fh_kind === 'care' ? person.id : null
  // Beim Öffnen und bei jeder Rückkehr zur App frisch aus Supabase lesen.
  useEffect(() => {
    if (!careId) return undefined
    let mounted = true
    const read = () => {
      if (document.visibilityState !== 'visible') return
      family.careRecords(careId).then(found => { if (mounted) setRecords({ personId: careId, data: found }) })
        .catch(() => { if (mounted) setError('Die verbundenen Unterlagen lassen sich gerade nicht laden.') })
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => { mounted = false; document.removeEventListener('visibilitychange', read) }
  }, [careId])
  const linked = records.personId === personId ? records.data : null
  const isSelf = person?.profile_owner_id === userId && person?.fh_kind === 'self'
  const visible = useMemo(() => [...rows.filter(r => r.person_id === personId), ...careRows(linked, personId)], [rows, personId, linked])
  const view = useMemo(() => healthOverview(visible, refs), [visible, refs])
  const cases = visible.filter(isOpenCase)
  const today = localDay()
  const isCare = row => persons.find(p => p.id === row.person_id)?.fh_kind === 'care'
  const canEdit = row => !row.external && (row.owner_id === userId || isCare(row) ||
    grants.some(g => g.resource_id === row.id && g.recipient_id === userId && g.permission === 'edit'))
  const canDelete = row => !row.external && (row.owner_id === userId ||
    (isCare(row) && row.kind !== 'document' && row.details?.entered_by === userId))
  const intakeEvents = visible.filter(r => r.kind === 'medication' && canEdit(r)).flatMap(row => (row.details?.slots || []).map(slot => ({
    row, slot, taken: doses.some(d => d.resource_id === row.id && d.day === today && d.slot === slot),
  })))
  // Frühere Beschwerden bringen ihre Körperstelle mit; die übrigen erkennt der Satzleser.
  const suggestions = [...visible.filter(r => r.kind === 'symptom' && !r.details?.as_note).map(r => ({ title: r.title, body_region: r.details?.body_region, side: r.details?.side })),
    ...symptomCatalog.filter(s => s !== 'Andere Beschwerde').map(title => ({ title, body_region: parseHealthSentence(title).entries[0]?.body_region }))]
    .filter((s, i, all) => all.findIndex(x => x.title === s.title) === i).slice(0, 8)

  async function run(work) {
    setBusy(true); setError(''); setSuccess('')
    try { await work(); await load(); return true }
    catch (err) { setError(err.message || 'Speichern fehlgeschlagen.'); return false }
    finally { setBusy(false) }
  }
  function choosePerson(id) { setPersonId(id); setSuccess(''); setError('') }
  const toggleDose = ({ row, slot, taken }) => run(() => (taken ? family.untake(row.id, today, slot) : family.take(row.id, today, slot)))

  async function openFile(address) {
    // Sofort öffnen, sonst blockiert der Browser das neue Fenster.
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    try {
      const url = await address()
      if (tab) tab.location.replace(url); else throw new Error('Bitte Pop-ups für Dokumente erlauben.')
    } catch (err) { tab?.close(); setError(err.message) }
  }
  const openDocument = row => (pagesOf(row).length > 1 || isPicture(row) ? setViewing(row) : openFile(() => family.openDocument(row)))
  const createCase = row => family.createForPerson({
    person_id: row.person_id, kind: 'case', title: row.title, occurred_at: row.occurred_at,
    details: { notes: '', status: 'active', body_region: row.details?.body_region || null, side: row.details?.side || null },
  })
  const health = { cases, members, grants, userId, busy, run, reload: load, onError: setError, canEdit, canDelete, createCase, openDocument, toggleDose }

  if (loading) return <div className="hub-page"><h1 className="text-2xl font-bold">Gesundheit</h1><p className="text-muted">Lade Familienprofile…</p></div>
  return <div className="hub-page space-y-5">
    {/* Mitteilungen nennen aus Datenschutz keinen Inhalt und öffnen immer diese Seite. */}
    {fromReminder && data.deadlines?.map(row => <Link key={row.id} to="/vertraege" className="hub-card block font-semibold">Frist: {row.title}, {deadlineText(row.expires_on, localDay())}</Link>)}
    <h1 className="text-2xl font-bold">Gesundheit</h1>
    {!persons.length ? <div className="hub-card space-y-3">
      <h2 className="font-semibold">Noch kein Gesundheitsprofil vorhanden</h2>
      <p className="text-sm text-muted">Erstelle ein eigenes Profil oder bitte ein Familienmitglied um die Freigabe.</p>
      <Link className="hub-button inline-block" to="/family">Familienprofile einrichten</Link>
    </div> : <>
      <section aria-label="Für wen?" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {persons.map(p => <button key={p.id} type="button" aria-pressed={personId === p.id} onClick={() => choosePerson(p.id)}
          className={`min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-semibold ${personId === p.id ? 'border-blue-600 bg-blue-600 text-white' : 'border-line bg-surface'}`}>{p.name}</button>)}
      </section>
      <HealthChat person={person} isSelf={isSelf} persons={persons} rows={rows} suggestions={suggestions} canDelete={canDelete} canEdit={canEdit}
        casesOf={id => rows.filter(r => r.person_id === id && isOpenCase(r))} onPerson={choosePerson} reload={load} />
      {error && <p role="alert" className="hub-feedback-error">{error}</p>}
      {person.profile_owner_id !== userId && person.fh_kind !== 'care' && <p className="text-sm text-muted">Du siehst nur, was du selbst für {person.name} eingetragen hast oder was mit dir geteilt wurde.</p>}
      <PersonOverview key={person.id} person={person} isSelf={isSelf} rows={visible} view={view} intakeEvents={intakeEvents} health={health} />
      {linked && <CareRecords key={`records-${person.id}`} records={linked} onOpen={file => openFile(() => family.openCareFile(file))} />}
      <details className="hub-more" open={detailed} onToggle={e => setDetailed(e.currentTarget.open)}>
        <summary>Genauer erfassen: Einnahmen, Arztbesuch, Ernährung</summary>
        {detailed && <div className="mt-4 space-y-4">
          <DetailedEntry mode={mode} setMode={next => { setMode(next); setSearchParams(next === 'symptom' ? {} : { action: next }) }}
            selected={person} rows={visible} intakeEvents={intakeEvents} onToggleDose={toggleDose} reload={load} onSaved={setSuccess} />
          {success && <p role="status" className="hub-feedback-success">{success}</p>}
          <PushSettings />
        </div>}
      </details>
    </>}
    {viewing && <DocumentViewer row={viewing} onClose={() => setViewing(null)} />}
  </div>
}
