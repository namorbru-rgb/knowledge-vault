// Der Kalender liest vorhandene Einträge; er speichert keine eigene Kopie.
export const calendarKinds = ['reminder', 'visit', 'examination', 'hospital']
const pad = n => String(n).padStart(2, '0')
export const dayKey = value => { const d = new Date(value); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }

export function calendarEntries(resources) {
  const entries = []
  for (const row of resources) {
    if (calendarKinds.includes(row.kind)) {
      const at = new Date(row.occurred_at)
      const allDay = row.details?.all_day === true
      entries.push({ id: row.id, day: dayKey(at), time: allDay ? '' : `${pad(at.getHours())}:${pad(at.getMinutes())}`, title: row.title, type: row.kind, row })
    } else if (row.kind === 'document' && row.expires_on) {
      entries.push({ id: `${row.id}:expiry`, day: row.expires_on, time: '', title: `${row.title} läuft ab`, type: 'expiry', row })
    } else if (row.kind === 'contract' && row.expires_on) {
      entries.push({ id: `${row.id}:expiry`, day: row.expires_on, time: '', title: `Frist: ${row.title}`, type: 'expiry', row })
    }
  }
  return entries.sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title))
}

// Sechs Wochen ab Montag; feste Höhe, damit die Seite beim Blättern nicht springt.
export function monthDays(year, month) {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(year, month, 1 - offset + i)
    return { key: dayKey(d), number: d.getDate(), inMonth: d.getMonth() === month }
  })
}

// Ganztägige Termine liegen auf 08:00, damit die Erinnerung nicht um Mitternacht kommt.
export function eventStart(day, time) {
  const at = new Date(`${day}T${time || '08:00'}`)
  if (Number.isNaN(at.getTime())) throw new Error('Bitte ein gültiges Datum wählen.')
  return at.toISOString()
}
