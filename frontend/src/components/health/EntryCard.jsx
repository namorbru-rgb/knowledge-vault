import { useState } from 'react'
import { family, kinds } from '../../lib/family'
import { symptomPeriodLabel } from '../../lib/symptomPeriod'
import ResourceSharing from '../ResourceSharing'

export const kindLabel = row => (row.kind === 'document' ? 'Dokument' : row.details?.as_note ? 'Notiz' : kinds[row.kind] || 'Eintrag')
export function when(row) {
  if (row.kind === 'symptom') return symptomPeriodLabel(row)
  const at = new Date(row.occurred_at)
  // Mitternacht bedeutet: Uhrzeit nicht bekannt.
  const dayOnly = row.details?.all_day || ['case', 'document'].includes(row.kind) || (at.getHours() === 0 && at.getMinutes() === 0)
  return dayOnly ? at.toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })
    : `${at.toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' })}, ${at.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })}`
}

// Eine Zeile im Verlauf; Antippen zeigt Grund, Zugehörigkeit und Bearbeiten.
export default function EntryCard({ row, health, showCase = true }) {
  const [open, setOpen] = useState(false)
  const { cases, members, grants, userId, busy, run, reload, onError, canEdit, canDelete, createCase, openDocument } = health
  const editable = canEdit(row)
  const parent = cases.find(c => c.id === row.details?.case_id)
  return <article className="border-b border-line py-3 last:border-0">
    <button type="button" className="block w-full text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="block text-xs text-muted">{kindLabel(row)} · {when(row)}</span>
      <span className="block break-words font-semibold">{row.title}{row.intensity !== null && row.intensity !== undefined ? ` · ${row.intensity}/10` : ''}</span>
      {!open && row.details?.notes && <span className="line-clamp-2 text-sm text-muted">{row.details.notes}</span>}
      {showCase && parent && <span className="mt-1 inline-block rounded-full bg-elevated px-2 py-0.5 text-xs">{parent.title}</span>}
    </button>
    {open && <div className="mt-3 space-y-3">
      {row.details?.notes && <p className="whitespace-pre-wrap break-words text-sm">{row.details.notes}</p>}
      {row.details?.said && row.details.said !== row.title && <p className="text-sm text-muted">Gesagt: «{row.details.said}»</p>}
      {row.details?.source_label && <p className="text-xs text-muted">Quelle: {row.details.source_label}</p>}
      {row.kind === 'document' && <button type="button" className="hub-button" onClick={() => openDocument(row)}>Öffnen</button>}
      {editable && <>
        {row.kind !== 'case' && <label className="hub-label">Gehört zu
          <select className="hub-input min-h-[44px]" disabled={busy} value={parent?.id || ''} onChange={e => {
            const value = e.target.value
            run(async () => {
              const case_id = value === 'new' ? await createCase(row) : value || null
              await family.update(row.id, { details: { ...row.details, case_id } })
            })
          }}>
            <option value="">Nichts Bestimmtem</option>
            {cases.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
            {row.kind !== 'document' && <option value="new">Neuer Vorfall daraus</option>}
          </select>
        </label>}
        <form className="space-y-2" onSubmit={e => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          run(() => family.update(row.id, { title: data.get('title').trim() || row.title, details: { ...row.details, notes: data.get('notes').trim() } }))
        }}>
          <label className="hub-label">Bezeichnung<input className="hub-input" name="title" maxLength={200} required defaultValue={row.title} /></label>
          <label className="hub-label">Bemerkung<textarea className="hub-input" name="notes" rows={3} defaultValue={row.details?.notes || ''} /></label>
          <button className="hub-button" disabled={busy}>Änderung speichern</button>
        </form>
      </>}
      {!row.external && <ResourceSharing row={row} userId={userId} members={members} grants={grants} reload={reload} onError={onError} />}
      {canDelete(row) && <button type="button" className="min-h-[44px] text-sm text-red-600" disabled={busy}
        onClick={() => { if (window.confirm(`«${row.title}» wirklich löschen?`)) run(() => family.remove(row)) }}>Löschen</button>}
    </div>}
  </article>
}
