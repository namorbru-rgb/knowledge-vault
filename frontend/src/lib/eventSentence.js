// Versteht einfache Terminsätze ohne KI: «Zahnarzt am Dienstag um 14 Uhr».
import { dayKey } from './calendar.js'
import { findPerson } from './healthSentence.js'

const weekdays = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag']
const months = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
const words = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf']
const number = `(\\d{1,2}|ein|eine|einem|einer|${words.slice(1).join('|')})`
const toNumber = word => (/^\d+$/.test(word) ? Number(word) : /^ein/.test(word) ? 1 : words.indexOf(word))
const end = '(?![a-zäöü\\d])', start = '(?<![a-zäöü\\d])'
const pad = n => String(n).padStart(2, '0')

function nextDate(now, date, month, year) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const valid = y => { const at = new Date(y, month, date); return at.getMonth() === month && at.getDate() === date ? at : null }
  if (year) return valid(year < 100 ? 2000 + year : year)
  const at = valid(now.getFullYear())
  return at && at >= today ? at : valid(now.getFullYear() + 1)
}

export function parseEventSentence(input, { now = new Date(), persons = [] } = {}) {
  let rest = String(input || '').replace(/\s+/g, ' ').trim()
    // «Samstagmorgen» ist Samstag früh, nicht morgen.
    .replace(new RegExp(`(${weekdays.join('|')})(morgen|vormittag|mittag|nachmittag|abend)`, 'gi'), '$1 $2')
  const take = (pattern, read) => {
    const found = rest.match(new RegExp(start + pattern + end, 'i'))
    if (!found) return null
    const value = read(...found.slice(1).map(part => part?.toLowerCase()))
    if (value === null) return null
    rest = `${rest.slice(0, found.index)} ${rest.slice(found.index + found[0].length)}`
    return value
  }
  const first = (...attempts) => { for (const attempt of attempts) { const value = attempt(); if (value !== null) return value } return null }
  const inDays = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)

  const date = first(
    () => take(`(?:am )?(?:(?:${weekdays.join('|')}),? )?(?:den |dem )?(\\d{1,2})\\. ?(${months.join('|')})(?: (\\d{4}))?`, (d, m, y) => nextDate(now, +d, months.indexOf(m), +y)),
    () => take(`(?:am )?(?:(?:${weekdays.join('|')}),? )?(?:den |dem )?(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2})?`, (d, m, y) => nextDate(now, +d, +m - 1, +y)),
    () => take(`morgen,? (?:${weekdays.join('|')})`, () => inDays(1)),
    () => take(`(?:am |den )?(?:(?:nächste[nr]?|kommende[nr]?|diese[nr]?) )?(${weekdays.join('|')})`, name => inDays((weekdays.indexOf(name) - now.getDay() + 6) % 7 + 1)),
    () => take('übermorgen', () => inDays(2)),
    () => take('morgen(?= (?:früh|vormittag|mittag|nachmittag|abend))', () => inDays(1)),
    () => take('(?<!am )(?<!jeden )morgen', () => inDays(1)),
    () => take('heute', () => inDays(0)),
    () => take(`in ${number} (tag|woche)(?:en|n)?`, (n, unit) => inDays(toNumber(n) * (unit === 'tag' ? 1 : 7))),
  )
  const part = take('(?:am )?(früh|morgens?|vormittags?|mittags?|nachmittags?|abends?)', word => word)
  const late = /nachmittag|abend/.test(part || ''), early = /früh|morgen|vormittag/.test(part || '')
  const clock = (hour, minute = 0) => {
    if (hour > 23 || minute > 59) return null
    // Kein Arzt und kein Elternabend beginnt um drei Uhr nachts.
    if (hour > 0 && hour < 12 && (late || (hour < 7 && !early))) hour += 12
    return `${pad(hour)}:${pad(minute)}`
  }
  const range = take(`(?:von )?${number}(?:[:.](\\d{2}))?(?: uhr)? bis ${number}(?:[:.](\\d{2}))?(?: uhr)?`, (a, b, c, d) => {
    const from = clock(toNumber(a), +(b || 0)), until = clock(toNumber(c), +(d || 0))
    return from && until > from ? [from, until] : null
  })
  const time = range?.[0] ?? first(
    () => take(`(?:um |ab )?halb ${number}`, h => clock((toNumber(h) + 11) % 12 || 12, 30)),
    () => take(`(?:um |ab )?viertel (vor|nach) ${number}`, (side, h) => clock(toNumber(h) - (side === 'vor' ? 1 : 0), side === 'vor' ? 45 : 15)),
    () => take(`(?:um |ab )?(\\d{1,2})[:.](\\d{2})(?: uhr)?`, (h, m) => clock(+h, +m)),
    () => take(`(?:um |ab )?${number} uhr(?: (\\d{2}))?`, (h, m) => clock(toNumber(h), +(m || 0))),
    () => take(`(?:um|ab) ${number}`, h => clock(toNumber(h))),
  )
  const title = rest.replace(/\s+([,.;!?])/g, '$1').replace(/\s+/g, ' ')
    .replace(/^[\s,.;:]+|[\s,.;:!?]+$/g, '')
    .replace(/^(?:(?:bitte|ich|wir|habe|haben|hab|einen|ein|neuer|neuen|termin(?= (?:beim?|zum|zur|mit|für))|beim|zum|zur|trag|trage)\s+)+/i, '')
    .replace(/(?:\s+(?:um|am|ab|von|den|ein|eintragen))+$/i, '').trim()
  const label = (title || String(input || '').trim()).slice(0, 200)
  return {
    title: label.charAt(0).toUpperCase() + label.slice(1),
    kind: /(arzt|ärztin|praxis|physio|therapie)/i.test(label) ? 'visit' : 'reminder',
    person_id: findPerson(rest, persons), day: date ? dayKey(date) : null, time, end_time: range?.[1] ?? null, notes: '',
  }
}
