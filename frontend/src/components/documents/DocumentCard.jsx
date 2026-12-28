import { useRef, useState } from 'react'
import { family, kinds, localDay } from '../../lib/family'
import { backSideOf, categories, fileTypes, isMedical, pagesOf, withoutSide } from '../../lib/documents'
import ResourceSharing from '../ResourceSharing'
import DocumentPreview from './DocumentPreview'

const healthKinds = ['symptom', 'case', 'visit', 'hospital', 'examination', 'prescription', 'medication', 'note']
const day = value => new Date(`${value}T12:00`).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })

function AiSuggestion({ row, busy, run, providers }) {
  const [provider, setProvider] = useState('openai'), [number, setNumber] = useState(0)
  const pages = pagesOf(row), name = provider === 'openai' ? 'OpenAI' : 'Anthropic'
  return <details><summary className="cursor-pointer py-2 text-sm text-blue-600">KI-Vorschlag anfordern</summary>
    <label className="hub-label mt-2">KI-Anbieter<select className="hub-input" value={provider} onChange={e => setProvider(e.target.value)}>
      <option value="openai" disabled={!providers.includes('openai')}>OpenAI</option><option value="anthropic" disabled={!providers.includes('anthropic')}>Anthropic</option></select></label>
    {pages.length > 1 && <label className="hub-label mt-2">Seite<select className="hub-input" value={number} onChange={e => setNumber(Number(e.target.value))}>{pages.map((p, i) => <option key={p.id} value={i}>Seite {i + 1}</option>)}</select></label>}
    <p className="my-2 text-xs text-muted">Dabei wird diese Datei zur Verarbeitung an {name} übermittelt. Das Ergebnis bleibt ein Vorschlag und wird erst nach deiner Bestätigung übernommen.</p>
    <button type="button" disabled={busy || !providers.includes(provider)} className="hub-button" onClick={() => run(() => family.requestExtraction(pages[number] || pages[0], provider))}>Datei an {name} senden und Vorschlag erstellen</button>
  </details>
}

// Oben das gespeicherte Dokument, alles Weitere erst unter «Verwalten».
export default function DocumentCard({ row, all, context, onOpen }) {
  const { rows, persons, members, grants, refs, extractions, providers, userId, busy, run, reload, onError } = context
  const picker = useRef(null)
  const own = row.owner_id === userId, pages = pagesOf(row)
  const expired = row.expires_on && row.expires_on < localDay()
  const linked = refs.filter(ref => ref.document_id === row.id)
  const linkable = own && isMedical(row) ? rows.filter(r => healthKinds.includes(r.kind) && r.person_id === row.person_id && r.owner_id === userId && !linked.some(ref => ref.resource_id === r.id)) : []
  const others = all.filter(d => d.id !== row.id && d.owner_id === userId && d.person_id === row.person_id)
  const suggestions = extractions.filter(e => pages.some(p => p.id === e.document_id))
  const back = own ? backSideOf(row, all) : null

  function merge(other, title = row.title) {
    const shared = grants.some(g => g.resource_id === row.id || pagesOf(other).some(p => p.id === g.resource_id))
    const text = [`«${other.title}» wird zur nächsten Seite von «${row.title}».`, title !== row.title && `Das Dokument heisst danach «${title}».`,
      shared && `Es gelten die Freigaben von «${row.title}».`, 'Du kannst die Seiten später wieder trennen.'].filter(Boolean).join(' ')
    if (window.confirm(text)) run(() => family.mergeDocuments(row, other, { title, grants, refs }))
  }
  function save(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    run(() => family.update(row.id, { title: data.get('title').trim() || row.title, expires_on: data.get('expiry') || null, details: { ...row.details, category: data.get('category') } }))
  }
  function add(event) {
    const files = [...event.target.files]
    event.target.value = ''
    if (files.length) run(() => family.addPages(row, files, grants))
  }

  return <article className="doc-card" aria-label={row.title}>
    <button type="button" className="doc-open" aria-label={`${row.title} öffnen`} onClick={() => onOpen(row)}>
      <DocumentPreview row={row} own={own} />
      <span className="block px-4 pt-3">
        <span className="block break-words text-[17px] font-semibold leading-snug">{row.title}</span>
        <span className="block text-sm text-muted">{[row.details.category, persons.find(p => p.id === row.person_id)?.name || 'Mit dir geteilt'].filter(Boolean).join(' · ')}</span>
        {row.expires_on && <span className={`block text-sm ${expired ? 'font-semibold text-red-600' : 'text-muted'}`}>{expired ? 'Abgelaufen am' : 'Gültig bis'} {day(row.expires_on)}</span>}
      </span>
    </button>
    <div className="px-4 pb-3 pt-1">
      {linked.map(ref => <p className="text-sm text-muted" key={ref.resource_id}>Gehört zu: {rows.find(r => r.id === ref.resource_id)?.title}</p>)}
      {back && <button type="button" className="hub-secondary-button my-2 w-full" disabled={busy} onClick={() => merge(back, withoutSide(row.title))}>Mit «{back.title}» zusammenfügen</button>}
      {suggestions.map(e => <div key={e.id} className="my-2 rounded-lg bg-elevated p-3"><p className="font-semibold">KI-Vorschlag · {Math.round(Number(e.confidence) * 100)} %</p>
        <p className="break-all text-xs">Quelle: {e.source}</p><pre className="my-2 whitespace-pre-wrap break-all text-xs">{JSON.stringify(e.proposal, null, 2)}</pre>
        {e.status === 'pending' ? <div className="flex gap-2"><button type="button" disabled={busy} className="hub-button" onClick={() => run(() => family.review(e.id, true))}>Bestätigen</button><button type="button" className="min-h-[44px] px-2" disabled={busy} onClick={() => run(() => family.review(e.id, false))}>Verwerfen</button></div> : <p>{e.status === 'confirmed' ? 'Bestätigt' : 'Verworfen'}</p>}</div>)}
      {!own ? <p className="py-2 text-xs text-muted">Mit dir geteilt</p> : <details>
        <summary className="cursor-pointer py-3 text-sm font-semibold text-blue-600">Verwalten</summary>
        <div className="space-y-4 pb-2">
          <button type="button" className="hub-secondary-button w-full" disabled={busy} onClick={() => picker.current.click()}>Seite hinzufügen</button>
          <input ref={picker} type="file" multiple className="hidden" aria-label={`Seiten zu ${row.title}`} accept={fileTypes} onChange={add} />
          {pages.length > 1 && <ol className="text-sm">{pages.map((page, i) => <li key={page.id} className="flex min-h-[44px] items-center justify-between gap-3 border-b border-line last:border-0">Seite {i + 1}
            {i > 0 && <button type="button" className="min-h-[44px] text-blue-600" disabled={busy} aria-label={`Seite ${i + 1} abtrennen`} onClick={() => run(() => family.separatePage(page))}>Als eigenes Dokument</button>}</li>)}</ol>}
          {others.length > 0 && <label className="hub-label">Anderes Dokument als Seite übernehmen<select className="hub-input" disabled={busy} value="" onChange={e => { const other = others.find(d => d.id === e.target.value); if (other) merge(other) }}>
            <option value="">Auswählen</option>{others.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</select></label>}
          {linkable.length > 0 && <label className="hub-label">Mit Gesundheitseintrag verknüpfen<select className="hub-input" disabled={busy} value="" onChange={e => { if (e.target.value) run(() => family.reference({ document_id: row.id, resource_id: e.target.value, owner_id: userId, person_id: row.person_id })) }}>
            <option value="">Auswählen</option>{linkable.map(r => <option key={r.id} value={r.id}>{kinds[r.kind]} · {r.title}</option>)}</select></label>}
          <form className="space-y-3" key={`${row.title}|${row.expires_on}|${row.details.category}`} onSubmit={save}>
            <label className="hub-label">Bezeichnung<input className="hub-input" name="title" required maxLength={200} defaultValue={row.title} /></label>
            <label className="hub-label">Art<select className="hub-input" name="category" defaultValue={row.details.category}>{[...new Set([row.details.category, ...categories])].filter(Boolean).map(c => <option key={c}>{c}</option>)}</select></label>
            <label className="hub-label">Gültig bis<input className="hub-input" type="date" name="expiry" defaultValue={row.expires_on || ''} /></label>
            <button className="hub-secondary-button" disabled={busy}>Änderung speichern</button>
          </form>
          <ResourceSharing row={row} userId={userId} members={members} grants={grants} reload={reload} onError={onError} />
          <AiSuggestion row={row} busy={busy} run={run} providers={providers} />
          <button type="button" disabled={busy} className="min-h-[44px] text-sm text-red-600" onClick={() => { if (window.confirm(pages.length > 1 ? `«${row.title}» mit allen ${pages.length} Seiten löschen?` : `«${row.title}» löschen?`)) run(() => family.remove(row)) }}>Löschen</button>
        </div>
      </details>}
    </div>
  </article>
}
