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
      entries.push({ id: row.id, day: dayKey(at), time: allDay ? '' : `${pad(at.getHours())}:${pad(at.getMinutes())}`, until: allDay ? '' : row.details?.end_time || '', place: row.details?.place || row.details?.notes || '', title: row.title, type: row.kind, row })
    } else if (row.kind === 'document' && row.expires_on) {
      entries.push({ id: `${row.id}:expiry`, day: row.expires_on, time: '', title: `${row.title} läuft ab`, type: 'expiry', row })
    } else if (row.kind === 'contract' && row.expires_on) {
      entries.push({ id: `${row.id}:expiry`, day: row.expires_on, time: '', title: `Frist: ${row.title}`, type: 'expiry', row })
    }
  }
  return inOrder(entries)
}

// Sechs Wochen ab Montag; feste Höhe, damit die Seite beim Blättern nicht springt.
export function monthDays(year, month) {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(year, month, 1 - offset + i)
    return { key: dayKey(d), number: d.getDate(), inMonth: d.getMonth() === month }
  })
}

// Nur die Wochen, die zum Monat gehören. So bleibt darunter Platz für den gewählten Tag.
export const monthWeeks = (year, month) => {
  const days = monthDays(year, month)
  return [0, 1, 2, 3, 4, 5].map(i => days.slice(i * 7, i * 7 + 7)).filter(week => week.some(d => d.inMonth))
}

// Farbe je Person, dazu feste Farben für KAMA-net und Ablaufdaten.
const personColors = ['#2f8f78', '#e2555f', '#e3a23b', '#8b6fd0', '#d0689f', '#7a8f3c']
export function entryColor(entry, persons) {
  if (entry.type === 'company') return '#55a3da'
  if (entry.type === 'expiry') return '#b7791f'
  const index = persons.findIndex(p => p.id === entry.row?.person_id)
  return index < 0 ? '#8a9a95' : personColors[index % personColors.length]
}

// Ganztägige Termine liegen auf 08:00, damit die Erinnerung nicht um Mitternacht kommt.
export function eventStart(day, time) {
  const at = new Date(`${day}T${time || '08:00'}`)
  if (Number.isNaN(at.getTime())) throw new Error('Bitte ein gültiges Datum wählen.')
  return at.toISOString()
}

// Termine aus KAMA-net werden nur angezeigt. Mehrtägige stehen an jedem Tag.
export function companyEntries(list) {
  return list.flatMap(item => {
    const entries = []
    for (const at = new Date(`${item.day}T12:00`); entries.length < 62; at.setDate(at.getDate() + 1)) {
      const day = dayKey(at)
      if (entries.length && day > item.last_day) break
      entries.push({ id: `kama:${item.id}:${day}`, day, time: day === item.day ? item.time : '', until: item.day === item.last_day ? item.end_time : '', title: item.title, type: 'company', owner: item.owner || '', place: item.place || '' })
    }
    return entries
  })
}
export const inOrder = entries => [...entries].sort((a, b) => a.day.localeCompare(b.day) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title))
