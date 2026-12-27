// Übersetzt einen verstandenen Eintrag (Chat oder Satzerkennung) in das Format der Datenbank.
import { buildSymptomPeriod } from './symptomPeriod.js'

const localIso = (day, time) => {
  const at = new Date(`${day}T${time}`)
  if (Number.isNaN(at.getTime())) throw new Error('Bitte ein gültiges Datum wählen.')
  return at.toISOString()
}
function period(entry, now) {
  const untilMode = entry.ongoing ? 'ongoing' : entry.to_date && entry.to_date !== entry.from_date ? 'date' : 'same'
  return buildSymptomPeriod({ fromDate: entry.from_date, untilMode, untilDate: entry.to_date || '' }, now)
}

export function entryRecord(entry, said = '', now = new Date()) {
  const kind = entry.kind || 'symptom'
  const details = { notes: entry.notes || '', body_region: entry.body_region || null, side: entry.side || null, case_id: entry.case_id || null }
  if (said && said !== entry.title) details.said = said
  if (kind === 'symptom') {
    const { occurred_at, details: range } = period(entry, now)
    return { kind, title: entry.title, occurred_at, intensity: entry.intensity ?? null, details: { ...details, ...range } }
  }
  if (kind === 'reminder') details.todo = true
  if (!entry.time) details.all_day = true
  // Ganztägiges liegt wie im Kalender auf 08:00, damit keine Erinnerung um Mitternacht kommt.
  return { kind, title: entry.title, occurred_at: localIso(entry.from_date, entry.time || '08:00'), intensity: null, details }
}

export function entryChange(row, change, now = new Date()) {
  const patch = { details: { ...row.details } }
  if (change.title) patch.title = change.title
  if (change.intensity !== undefined) patch.intensity = change.intensity
  if (change.notes) patch.details.notes = [row.details?.notes, change.notes].filter(Boolean).join('\n')
  if (row.kind === 'symptom' && (change.from_date || change.to_date || change.ongoing !== undefined)) {
    const old = row.details.period
    const range = period({
      from_date: change.from_date || old.from_date, to_date: change.to_date || (change.ongoing === false && old.ongoing ? null : old.to_date),
      ongoing: change.to_date ? false : change.ongoing ?? old.ongoing,
    }, now)
    delete patch.details.end_at
    patch.occurred_at = range.occurred_at
    Object.assign(patch.details, range.details)
  }
  return patch
}
