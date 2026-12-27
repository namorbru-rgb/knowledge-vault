// Versteht Berichtigungen der Körperseite («der linke, nicht der rechte») auf dem Gerät, ohne KI.
import { findRegion, regionGroup } from './bodyRegions.js'
import { findPerson, negatedSide, parseHealthSentence } from './healthSentence.js'
import { isOngoing, isOpenCase } from './healthOverview.js'

const sideOf = stem => (stem === 'link' ? 'links' : 'rechts')
const other = side => (side === 'links' ? 'rechts' : 'links')

export function sideChange(row, side) {
  return { title: row.title.replace(/\b(links|rechts)\b/, side), details: { ...row.details, side } }
}
// Zum Vorfall gehören auch die verbundenen Einträge an derselben Körperstelle.
export function sideTargets(row, rows, side) {
  const group = regionGroup(row.details?.body_region)
  return [row, ...rows.filter(r => row.kind === 'case' && r.details?.case_id === row.id && regionGroup(r.details?.body_region) === group)]
    .filter(r => r.details?.side !== side)
}

// Liefert { row, side, targets } oder null, wenn der Satz keine eindeutige Berichtigung ist.
export function findCorrection(said, { rows, persons = [], personId, savedIds = [], canEdit = () => true }) {
  const text = said.toLowerCase().replace(/ß/g, 'ss').replace(/[^a-zäöü ]+/g, ' ').replace(/\s+/g, ' ').trim()
  const wrong = new Set([...text.matchAll(negatedSide)].map(m => sideOf(m[1])))
  const right = new Set([...text.replace(negatedSide, ' ').matchAll(/\b(link|recht)(?:s|e[nrsm]?)\b/g)].map(m => sideOf(m[1])))
  const side = right.size === 1 ? [...right][0] : !right.size && wrong.size === 1 ? other([...wrong][0]) : null
  if (!side) return null
  const correcting = wrong.size > 0 || /\b(falsch\w*|verwechselt|korrig\w*|berichtig\w*|stimmt nicht|sondern)\b/.test(text)
  const words = text.split(' ')
  const region = words.map(findRegion).find(Boolean) || null
  const parsed = parseHealthSentence(said, { persons })
  // Eine neue Beschwerde bleibt eine neue Beschwerde. Ein Bruch ist es nur, wenn er noch nicht erfasst ist.
  if (parsed.entries.some(e => !e.title.startsWith('Bruch'))) return null
  const mine = rows.filter(r => r.person_id === (findPerson(said, persons) || personId) && canEdit(r))
  let row
  if (region) {
    const near = mine.filter(r => regionGroup(r.details?.body_region) === regionGroup(region))
    const cases = near.filter(isOpenCase), hits = cases.length ? cases : near.filter(isOngoing)
    if (hits.length !== 1) return null
    row = hits[0]
    if (parsed.entries.length && !correcting && !/bruch|broch/i.test(row.title)) return null
  } else {
    if (!correcting && words.length > 3) return null
    row = savedIds.map(id => mine.find(r => r.id === id)).filter(r => r?.details?.body_region).at(-1)
    if (!row) {
      const cases = mine.filter(r => isOpenCase(r) && r.details?.body_region)
      row = correcting && cases.length === 1 ? cases[0] : null
    }
  }
  return row ? { row, side, targets: sideTargets(row, mine, side) } : null
}
