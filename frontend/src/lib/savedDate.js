// Wann ein Eintrag gespeichert wurde. Beim übernommenen Linkarchiv zählt das Datum von damals, nicht der Tag der Übernahme:
// «Quelle · Linkarchiv · K-1234abcd · Archiviert am 09.12.2026».
const ARCHIVE = /^[^\n]* · Linkarchiv · K-[0-9a-f]{8}\b/
export const archiveLine = item => (ARCHIVE.test(item.excerpt || '') ? item.excerpt : null)
export function savedOn(item) {
  const archive = archiveLine(item)
  if (archive) return archive.match(/\d{2}\.\d{2}\.\d{4}/)?.[0] || 'Datum offen'
  return item.created_at ? new Date(item.created_at).toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
}
/** Zeitpunkt zum Sortieren. Ohne bekanntes Datum 0, also ganz am Schluss. */
export function savedAt(item) {
  const archive = archiveLine(item)
  if (!archive) return Date.parse(item.created_at) || 0
  const [, day, month, year] = archive.match(/(\d{2})\.(\d{2})\.(\d{4})/) || []
  return year ? new Date(+year, month - 1, +day).getTime() : 0
}
