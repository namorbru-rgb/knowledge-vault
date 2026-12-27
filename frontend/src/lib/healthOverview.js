// Reine Auswertung der vorhandenen Einträge für die Übersicht einer Person.
import { localCalendarDay } from './symptomPeriod.js'
import { regionGroup } from './bodyRegions.js'

const appointmentKinds = ['visit', 'examination', 'hospital', 'reminder']
// Woraus sich ablesen lässt, wie es jemandem geht.
const stateKinds = ['note', 'symptom', 'visit', 'hospital', 'examination']

const byNewest = (a, b) => new Date(b.occurred_at) - new Date(a.occurred_at)
export const entryDay = row => row.details?.period?.from_date || localCalendarDay(new Date(row.occurred_at))
export const daysSince = (day, now = new Date()) =>
  Math.round((new Date(`${localCalendarDay(now)}T12:00`) - new Date(`${day}T12:00`)) / 86400000)
export const isOngoing = row => row.kind === 'symptom' && row.details?.period?.ongoing === true
export const isOpenCase = row => row.kind === 'case' && row.details?.status !== 'closed'
const isTask = row => row.kind === 'reminder' && row.details?.todo === true

export function healthOverview(rows, refs = [], now = new Date()) {
  const today = localCalendarDay(now)
  const cases = rows.filter(r => r.kind === 'case').sort((a, b) => isOpenCase(b) - isOpenCase(a) || byNewest(a, b))
  const past = rows.filter(r => entryDay(r) <= today)
  // Beim Verlauf zählt der Beginn, beim aktuellen Stand auch, was seither andauert.
  const latest = past.filter(r => stateKinds.includes(r.kind)).sort((a, b) =>
    entryDay(b).localeCompare(entryDay(a)) || new Date(b.created_at || 0) - new Date(a.created_at || 0))[0] || null
  const upcoming = rows.filter(r => appointmentKinds.includes(r.kind) && !isTask(r) && entryDay(r) >= today)
    .sort((a, b) => -byNewest(a, b))
  const tasks = rows.filter(r => isTask(r) && !r.details.done).sort((a, b) => -byNewest(a, b))
  const items = row => {
    const documents = refs.filter(ref => ref.resource_id === row.id).map(ref => ref.document_id)
    return rows.filter(r => r.id !== row.id && (r.details?.case_id === row.id || documents.includes(r.id))).sort(byNewest)
  }
  return {
    latest, upcoming, tasks,
    current: rows.filter(isOngoing).sort(byNewest),
    cases: cases.map(row => ({ row, items: items(row) })),
    timeline: past.filter(r => r.kind !== 'medication' && !(isTask(r) && !r.details.done)).sort((a, b) =>
      entryDay(b).localeCompare(entryDay(a)) || byNewest(a, b)),
  }
}

// Offener Vorfall an derselben Körperstelle, nur wenn er eindeutig ist.
export function matchingCase(cases, region) {
  const group = regionGroup(region)
  if (!group) return null
  const hits = cases.filter(c => isOpenCase(c) && regionGroup(c.details?.body_region) === group)
  return hits.length === 1 ? hits[0] : null
}

// Punkte für die Körperfigur: laufende Beschwerden und offene Vorfälle je Stelle.
export function bodySpots(rows) {
  const spots = new Map()
  for (const row of rows) {
    const region = row.details?.body_region
    if (!region || !(isOngoing(row) || isOpenCase(row))) continue
    const key = `${region}|${row.details.side || ''}`
    const spot = spots.get(key) || { key, region, side: row.details.side || null, rows: [] }
    spot.rows.push(row); spots.set(key, spot)
  }
  return [...spots.values()]
}

export function endedPeriod(row, now = new Date()) {
  const today = localCalendarDay(now)
  return { ...row.details, period: { ...row.details.period, to_date: today, to_time: null, ongoing: false }, end_at: now.toISOString() }
}
