// Termine aus KAMA-net für den Kalender im Family Hub aufbereiten. Reine Funktionen, damit sie ohne Netz testbar sind.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const ids = value => (Array.isArray(value) ? value : []).filter(id => typeof id === 'string' && UUID.test(id))

/** Verknüpfung aus app_metadata. Dieses Feld kann nur der Server ändern, nie die Person selbst. */
export function readLink(metadata) {
  const link = { users: ids(metadata?.kama_calendar?.users), employees: ids(metadata?.kama_calendar?.employees) }
  return link.users.length || link.employees.length ? link : null
}

/** Wessen Termine das Konto mitlesen darf, ebenfalls aus app_metadata. Private Titel nur mit ausdrücklicher Freigabe. */
export function readShared(metadata) {
  return (Array.isArray(metadata?.kama_calendar_shared) ? metadata.kama_calendar_shared : [])
    .filter(share => ids([share?.owner]).length).slice(0, 5)
    .map(share => ({ owner: share.owner, privateTitles: share.private_titles === true }))
}
const isPrivate = row => row.is_private === true || ['private', 'privat'].includes(String(row.entry_type || '').toLowerCase())

const zurich = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich', dateStyle: 'short', timeStyle: 'short' })
const local = value => zurich.format(new Date(value)).split(' ')

export function toEntries(rows, details, { owner = '', privateTitles = true } = {}) {
  const inside = new Map(details.map(d => [d.entry_id, d]))
  const seen = new Set()
  return rows.flatMap(row => {
    if (['cancelled', 'storniert'].includes(row.status)) return []
    const title = !privateTitles && isPrivate(row) ? 'Privat' : (inside.get(row.id)?.title || row.title || 'Termin').trim()
    // KAMA-net hängt den Ort eingelesener Kalender als Zeile «Ort: …» an. Die übrige Beschreibung bleibt dort.
    const place = String(!privateTitles && isPrivate(row) ? '' : inside.get(row.id)?.description || row.description || '').match(/(?:^|\n)Ort: *(.+)/)?.[1].trim().slice(0, 200) ?? ''
    // Derselbe Termin kann über zwei Wege nach KAMA-net gekommen sein.
    const same = `${new Date(row.start_time).getTime()}|${title.toLowerCase()}`
    if (seen.has(same)) return []
    seen.add(same)
    const [day, time] = local(row.start_time)
    const end = row.end_time && new Date(row.end_time) > new Date(row.start_time) ? row.end_time : null
    const allDay = time === '00:00' && (!end || local(end)[1] === '00:00')
    // Das Ende um Mitternacht gehört noch zum Vortag.
    const last = end ? local(new Date(end).getTime() - 1)[0] : day
    return [{ id: row.id, owner, title, place, day, last_day: last, time: allDay ? '' : time, end_time: allDay || !end ? '' : local(end)[1] }]
  })
}
