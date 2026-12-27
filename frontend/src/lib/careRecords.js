// Unterlagen, die ausserhalb des Hubs in Supabase liegen, für die Anzeige aufbereitet.
import { localCalendarDay } from './symptomPeriod.js'

const OLD_AFTER = 30
const dayOf = value => (/^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : localCalendarDay(new Date(value)))

export function recordState(value, now = new Date()) {
  if (!value) return { label: 'Datum nicht bekannt', old: true }
  const day = dayOf(value)
  const age = Math.round((new Date(`${localCalendarDay(now)}T12:00`) - new Date(`${day}T12:00`)) / 86400000)
  return { label: new Date(`${day}T12:00`).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }), old: age > OLD_AFTER }
}

// Neue Unterlagen erscheinen im Verlauf wie Einträge, lassen sich dort aber nicht ändern.
export const careRows = (records, personId) => (records?.entries || []).map(e => {
  const day = localCalendarDay(new Date(e.occurred_at))
  return {
    id: e.id, person_id: personId, kind: e.kind, title: e.title, occurred_at: e.occurred_at, created_at: e.created_at, intensity: null, external: true,
    details: {
      notes: [e.uncertain ? 'Unsichere Angabe.' : '', e.notes].filter(Boolean).join('\n\n'), source: e.id, source_label: 'Unterlagen in Supabase', body_region: e.body_region || null, all_day: true,
      // Ob eine Beschwerde noch andauert, sagt die Quelle nicht verlässlich.
      ...(e.kind === 'symptom' ? { period: { from_date: day, to_date: null, from_time: null, to_time: null, precision: 'day', ongoing: false } } : {}),
    },
  }
})

const level = status => (/^H/.test(status || '') ? 'hoch' : /^L/.test(status || '') ? 'tief' : '')
export function labGroups(labs = []) {
  const groups = new Map()
  for (const lab of [...labs].sort((a, b) => new Date(b.at) - new Date(a.at))) {
    // Abgelesene Werte bleiben von den geprüften getrennt.
    const key = `${lab.name}|${lab.unit || ''}|${lab.checked}`
    if (!groups.has(key)) groups.set(key, { key, name: lab.name, checked: lab.checked, values: [] })
    groups.get(key).values.push({ text: [lab.value, lab.unit].filter(Boolean).join(' '), level: level(lab.status), reference: lab.reference, at: lab.at })
  }
  return [...groups.values()]
}
