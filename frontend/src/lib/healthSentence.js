// Macht aus einem gesprochenen oder getippten Satz einzelne Beschwerden.
// Läuft vollständig auf dem Gerät: Gesundheitsangaben gehen an keinen KI-Dienst.
import { bodyRegions, findRegion } from './bodyRegions.js'
import { localCalendarDay } from './symptomPeriod.js'

// «nicht den rechten», «statt links»: welche Seite es gerade nicht ist.
export const negatedSide = /\b(?:nicht|statt|anstatt|kein\w*)(?: (?:der|die|das|den|dem|am|an|im|in|beim|auf|mein\w*)){0,2} (link|recht)(?:s|e[nrsm]?)\b/g

const sensations = [
  [/^(schmerz|schmerz\w*|weh)$/, 'Schmerzen'],
  [/^(verspann|spann|gespannt)/, 'Spannen'],
  [/^(kribb?el|gekribbelt|ameisenlaufen)/, 'Kribbeln'],
  [/^(juck|gejuckt)/, 'Jucken'],
  [/^(brenn|gebrannt)/, 'Brennen'],
  [/^(stech|sticht|stich)/, 'Stechen'],
  [/^(ziehen|zieht|ziehende?[nrs]?)$/, 'Ziehen'],
  [/^(druck|drückt|drücken|drückende?[nrs]?)$/, 'Druck'],
  [/^(poch|puls)/, 'Pochen'],
  [/^(schwell|geschwoll|angeschwoll)/, 'Schwellung'],
  [/^taub/, 'Taubheitsgefühl'],
  [/^(krampf|krämpf|verkrampf)/, 'Krampf'],
  [/^(steif|versteift)/, 'Steifheit'],
  [/^(blutet|bluten|blutung|geblutet)/, 'Blutung'],
  [/^(ausschlag|hautausschlag)/, 'Ausschlag'],
  [/^(wund|wunde)$/, 'Wunde'],
  [/^(gebrochen|bruch|brüche|knochenbruch)$/, 'Bruch'],
  [/^verstauch/, 'Verstauchung'],
  [/^(prellung|geprellt)/, 'Prellung'],
  [/^(verbrannt|verbrennung)/, 'Verbrennung'],
  [/^entzünd/, 'Entzündung'],
]
// Beschwerden, die ohne Körperstelle vollständig sind.
const complaints = [
  [/^(husten|huste|hustet|gehustet)$/, 'Husten'],
  [/^(schnupfen|erkältung|erkältet)$/, 'Schnupfen'],
  [/^(fieber|fiebrig)/, 'Fieber'],
  [/^schwind/, 'Schwindel'],
  [/^(übel|übelkeit)$/, 'Übelkeit'],
  [/^(müde|müdigkeit|erschöpft|erschöpfung|schlapp)$/, 'Müdigkeit'],
  [/^durchfall/, 'Durchfall'],
  [/^verstopf/, 'Verstopfung'],
  [/^(erbrechen|erbrochen|erbricht)$/, 'Erbrechen'],
  [/^(atemnot|kurzatmig)/, 'Atemnot'],
  [/^(migräne)/, 'Migräne'],
  [/^(appetitlos)/, 'Appetitlosigkeit'],
  [/^(schlaflos|schlafprobleme|schlafstörung)/, 'Schlafprobleme'],
  [/^zitter/, 'Zittern'],
]
const fused = { Kopf: 'Kopfschmerzen', Rücken: 'Rückenschmerzen', Bauch: 'Bauchschmerzen', Hals: 'Halsschmerzen', Zahn: 'Zahnschmerzen', Ohr: 'Ohrenschmerzen' }

const numbers = { ein: 1, einem: 1, einer: 1, einen: 1, eine: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, paar: 3 }
const weekdays = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag']
const months = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
const count = '(\\d{1,3}|(?:ein )?paar|einem|einer|einen|eine|ein|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn)'
const lead = '(?:(seit|vor|am|letzten|letzte|schon seit)(?: dem| letztem| letzter| letzten)? )?'

const toNumber = word => Number(word) || numbers[word.replace(/^ein (?=paar)/, '')] || 1
function daysAgo(now, days) { return localCalendarDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)) }
function monthsAgo(now, n) {
  // Der 31. eines Monats fällt sonst in den nächsten (31. März minus 1 Monat).
  const last = new Date(now.getFullYear(), now.getMonth() - n + 1, 0).getDate()
  return localCalendarDay(new Date(now.getFullYear(), now.getMonth() - n, Math.min(now.getDate(), last)))
}
function pastDate(now, day, month, year) {
  const valid = y => { const d = new Date(y, month, day); return d.getMonth() === month && d.getDate() === day ? d : null }
  if (year) { const d = valid(year < 100 ? 2000 + year : year); return d && d <= now ? localCalendarDay(d) : null }
  const d = valid(now.getFullYear())
  if (d && d <= now) return localCalendarDay(d)
  const before = valid(now.getFullYear() - 1)
  return before && localCalendarDay(before)
}

// Ersetzt erkannte Zeitangaben durch Platzhalter, damit Punkte in Daten keine Satzgrenze sind.
function takeTimes(text, now) {
  const times = []
  const put = (from, since) => { if (!from) return null; times.push({ from, since: !!since }); return ` §t${times.length - 1} ` }
  const isSince = word => !!word && word.includes('seit')
  const rules = [
    [new RegExp(`${lead}(\\d{1,2})\\. ?(${months.join('|')})(?: (\\d{4}))?(?![a-zäöü])`, 'g'),
      (m, w, d, mo, y) => put(pastDate(now, +d, months.indexOf(mo), y && +y), isSince(w))],
    [new RegExp(`${lead}(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2})?(?!\\d)`, 'g'),
      (m, w, d, mo, y) => put(pastDate(now, +d, +mo - 1, y && +y), isSince(w))],
    [new RegExp(`(seit|vor) (?:etwa |ungefähr |rund |gut |über )?${count} (tag|woche|monat|jahr)(?:en|n|e)?(?![a-zäöü])`, 'g'),
      (m, w, n, unit) => put(unit === 'tag' ? daysAgo(now, toNumber(n)) : unit === 'woche' ? daysAgo(now, 7 * toNumber(n))
        : monthsAgo(now, toNumber(n) * (unit === 'jahr' ? 12 : 1)), w === 'seit')],
    [new RegExp(`${lead}(${weekdays.join('|')})(?:abend|morgen|nacht)?(?![a-zäöü])`, 'g'),
      (m, w, day) => put(daysAgo(now, ((now.getDay() - weekdays.indexOf(day) + 6) % 7) + 1), isSince(w))],
    [/(?:(seit) )?(vorgestern|gestern|heute|letzter nacht|letzte nacht)(?: (?:morgen|früh|mittag|nachmittag|abend|nacht))?(?![a-zäöü])/g,
      (m, w, day) => put(daysAgo(now, day === 'vorgestern' ? 2 : day === 'heute' ? 0 : 1), w)],
  ]
  for (const [pattern, handler] of rules) text = text.replace(pattern, (...args) => handler(...args) ?? args[0])
  return { text, times }
}

function takeStrength(text) {
  const levels = []
  const put = (value, before) => { levels.push({ value, before }); return ` §i${levels.length - 1} ` }
  text = text
    .replace(/(?:stärke )?(?<![\d.,])(10|\d) ?(?:von|\/) ?(?:10|zehn)(?!\d)/g, (m, n) => put(+n, false))
    .replace(/(?:nicht (?:so |sehr |mehr so )(?:stark|schlimm|fest))(?![a-zäöü])/g, () => put(2, false))
    .replace(/(?:ein bisschen|bisschen|ein wenig|etwas|leicht)(?![a-zäöü])/g, () => put(2, false))
    .replace(/(?:leichte|schwache)[nrsm]?(?![a-zäöü])/g, () => put(2, true))
    .replace(/(?:mittelstark|mässig)(e[nrsm]?)?(?![a-zäöü])/g, (m, e) => put(5, !!e))
    .replace(/(?:(?:sehr|extrem|ganz|richtig|recht) )?(?:stark|heftig|schlimm|fest)(e[nrsm]?)?(?![a-zäöü])/g,
      (m, e) => put(/^(sehr|extrem)/.test(m) ? 9 : 8, !!e))
  return { text, levels }
}

const fold = value => value.toLowerCase().replace(/ß/g, 'ss')
// «Lucia» und «Luzia», «Katharina» und «Katarina» schreibt die Spracherkennung unterschiedlich.
const foldName = value => fold(value).replace(/c/g, 'z').replace(/th/g, 't').replace(/s$/, '')

export function findPerson(text, persons = []) {
  const words = fold(text).split(/[^a-zäöüéè]+/).filter(Boolean)
  const named = persons.filter(p => words.some(w => foldName(w) === foldName(p.name.split(' ')[0])))
  return named.length === 1 ? named[0].id : null
}

function buildTitle({ region, sensation, side }, temperature) {
  if (sensation === 'Fieber' && temperature) return `Fieber ${temperature} °C`
  if (!region) return sensation
  const name = sensation === 'Schmerzen' && fused[region] ? fused[region] : `${sensation} ${bodyRegions[region].phrase}`
  return side ? `${name} (${side})` : name
}

export function parseHealthSentence(input, { now = new Date(), persons = [] } = {}) {
  const said = String(input || '').trim()
  if (!said) return { personId: null, entries: [] }
  const personId = findPerson(said, persons)
  let text = ` ${fold(said).replace(/\s+/g, ' ')} `
    .replace(/(ich )?weiss (es )?nicht|keine ahnung/g, ' ')
    .replace(negatedSide, ' ')
    .replace(/unter(?:er|en|em|e) rücken/g, 'unterrücken')
    .replace(/schlecht (?:geschlafen|schlafen)|schl(?:afe|äft) schlecht|nicht (?:gut )?geschlafen/g, 'schlafprobleme')
    .replace(/(?:mir|ihm|ihr) (?:ist|war) (§?\w+ )?schlecht/g, '$1 übel')
  const timed = takeTimes(text, now)
  const leveled = takeStrength(timed.text)
  let temperature = null
  text = leveled.text.replace(/(?<![\d.,])(3[5-9]|4[0-2])(?:[.,](\d))?(?: ?°(?: ?c)?| grad)?(?=[^\d])/g, (m, a, b) => {
    if (!/fieber|fiebrig|temperatur|°|grad/.test(leveled.text)) return m
    temperature = `${a}${b ? `,${b}` : ''}`
    return ' '
  })
  const tokens = text.replace(/[,.;:!?\n]+| und | sowie | ausserdem | dazu | aber /g, ' | ').split(/\s+/).filter(Boolean)

  const groups = []
  let current = null, level = null, side = null, leadTime = null, pending = null
  const fresh = () => { current = { region: null, sensation: null }; groups.push(current); return current }
  const setSensation = (name, index, standalone) => {
    if (!current || current.sensation || current.closed || (standalone && current.region)) fresh()
    current.sensation = name; current.standalone = !!standalone; current.regionFirst = !!current.region
    if (level !== null) { current.intensity = level; level = null }
    if (pending) { current.time = pending; leadTime ||= pending; pending = null }
    // «kein Fieber», «tut nicht weh», «hustet nicht mehr»
    const before = tokens.slice(Math.max(0, index - 3), index)
    const near = before.slice(before.lastIndexOf('|') + 1)
    if (near.some(w => /^(kein|keine|keinen|keinerlei|nicht|ohne|nie)$/.test(w)) || tokens[index + 1] === 'nicht') current.negated = true
  }
  const setRegion = name => {
    if (!current || current.region || current.closed || current.standalone) fresh()
    current.region = name
    if (side) { current.side = side; side = null }
  }

  tokens.forEach((word, index) => {
    if (word === '|') { if (current) current.closed = true; return }
    const mark = word.match(/^§([ti])(\d+)$/)
    if (mark?.[1] === 't') {
      const time = timed.times[+mark[2]]
      if (current && !current.closed && current.sensation) current.time ||= time
      else pending = !pending || time.since ? time : pending
      return
    }
    if (mark) {
      const { value, before } = leveled.levels[+mark[2]]
      if (!before && current && !current.closed && current.sensation && current.intensity === undefined) current.intensity = value
      else level = value
      return
    }
    const sideWord = word.match(/^(link|recht)(s|e|en|er|es|em)$/)
    if (sideWord) {
      const value = sideWord[1] === 'link' ? 'links' : 'rechts'
      if (sideWord[2] === 's' && current?.region && !current.closed) current.side = value
      else side = value
      return
    }
    const whole = complaints.find(([p]) => p.test(word))
    if (whole) return setSensation(whole[1], index, true)
    const compound = word.match(/^(.+)(?:schmerz(?:en)?|weh)$/)
    if (compound && findRegion(compound[1])) {
      if (!current || current.region || current.sensation || current.closed) fresh()
      setRegion(findRegion(compound[1])); return setSensation('Schmerzen', index)
    }
    const fracture = word.match(/^(.+)(?:bruch|brüche)$/)
    const broken = fracture && findRegion(fracture[1])
    if (broken) {
      if (!current || current.region || current.sensation || current.closed) fresh()
      setRegion(broken); return setSensation('Bruch', index)
    }
    const feel = sensations.find(([p]) => p.test(word))
    if (feel) return setSensation(feel[1], index)
    const region = /(arzt|ärztin|termin)$/.test(word) ? null : findRegion(word)
    if (region) setRegion(region)
  })

  leadTime ||= pending
  // «Schmerzen im Rücken und in der Hüfte», «Rücken und Hüfte schmerzen»
  groups.forEach((group, i) => {
    if (group.sensation) return
    const next = groups.slice(i + 1).find(g => g.sensation), previous = groups.slice(0, i).reverse().find(g => g.sensation)
    const donor = next?.regionFirst && !next.standalone ? next : previous && !previous.standalone ? previous : next && !next.standalone ? next : null
    if (!donor) return
    group.sensation = donor.sensation; group.negated = donor.negated
    group.intensity ??= donor.intensity; group.time ||= donor.time
    if (donor === previous && !previous.region) previous.merged = true
  })

  const allTimes = groups.map(g => g.time).filter(Boolean)
  const shared = leadTime || (allTimes.length === 1 ? allTimes[0] : null)
  const today = localCalendarDay(now)
  const seen = new Set()
  const entries = groups.filter(g => g.sensation && !g.negated && !g.merged).map(g => {
    const time = g.time || shared || { from: today, since: true }
    return {
      title: buildTitle(g, temperature), body_region: g.region, side: g.side || null,
      intensity: g.intensity ?? null,
      from_date: time.from, ongoing: time.since || time.from === today,
    }
  }).filter(e => { if (seen.has(e.title)) return false; seen.add(e.title); return true })
  return { personId, entries, said }
}
