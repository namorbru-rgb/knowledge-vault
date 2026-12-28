// Regeln für Dokumente: Kategorien und mehrere Seiten je Dokument.
export const categories = ['Ausweis', 'Führerausweis', 'Krankenkassenkarte', 'Arztbericht', 'Labor', 'CT / MRT', 'Krankenkassenrechnung', 'Steuerunterlagen', 'Rezept', 'Andere']
const medical = ['Arztbericht', 'Labor', 'CT / MRT', 'Krankenkassenrechnung', 'Rezept']
export const fileTypes = 'application/pdf,image/jpeg,image/png,image/webp'
export const isMedical = row => medical.includes(row.details?.category)
export const isPicture = page => page.mime_type?.startsWith('image/') === true
export const pagesOf = row => row.pages || [row]

// Jede weitere Seite ist eine eigene, private Datei, die mit details.page_of auf die erste zeigt.
// Hier werden sie zu einem Dokument mit `pages`. Ist die erste Seite nicht sichtbar, bleibt die Seite für sich.
export function foldPages(rows) {
  const first = new Map(rows.filter(r => r.kind === 'document' && !r.details?.page_of).map(r => [r.id, r]))
  const more = new Map()
  const rest = rows.filter(row => {
    const main = row.kind === 'document' && first.get(row.details?.page_of)
    if (!main || main.owner_id !== row.owner_id || main.person_id !== row.person_id) return true
    more.set(main.id, [...(more.get(main.id) || []), row])
    return false
  })
  return rest.map(row => (row.kind !== 'document' ? row : { ...row, pages: [row, ...(more.get(row.id) || [])
    .sort((a, b) => (a.details.page || 0) - (b.details.page || 0) || String(a.created_at).localeCompare(String(b.created_at)))] }))
}
export const nextPage = row => Math.max(1, ...pagesOf(row).map(p => p.details?.page || 1)) + 1

// Ausweise gehören nicht in die Gesundheit, ausser sie sind dort ausdrücklich zugeordnet.
export const belongsToHealth = (row, refs = []) => row.kind !== 'document' || isMedical(row)
  || !!row.details?.case_id || refs.some(ref => ref.document_id === row.id)

// Einzeln erfasste Vorder- und Rückseite: nur vorschlagen, wenn das Paar eindeutig ist.
const isBack = row => /rückseite|hinten|\bback\b/i.test(row.title)
export function backSideOf(row, documents) {
  if (isBack(row)) return null
  const single = documents.filter(d => pagesOf(d).length === 1 && d.owner_id === row.owner_id
    && d.person_id === row.person_id && d.details?.category === row.details?.category)
  if (!single.some(d => d.id === row.id)) return null
  const backs = single.filter(isBack)
  return backs.length === 1 && single.length === 2 ? backs[0] : null
}
export const withoutSide = title => title.replace(/[\s\-–:,(]*(front|vorder)(seite)?\)?\s*$/i, '').trim() || title
