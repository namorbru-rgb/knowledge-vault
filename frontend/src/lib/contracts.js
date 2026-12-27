// Verträge, Versicherungen, laufende Kosten und Steuerfristen: fh_resources mit kind 'contract'.
export const categories = {
  insurance: 'Versicherung', contract: 'Vertrag oder Abo', finance: 'Miete, Kredit, Konto', tax: 'Steuern', accounting: 'Buchhaltung',
}
export const intervals = { monthly: 'monatlich', quarterly: 'pro Quartal', half_yearly: 'halbjährlich', yearly: 'jährlich', once: 'einmalig' }
const months = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 }

/** Betrag aus Schweizer Schreibweise: 1'250.50, 1’250,50 oder 1250. Leer ergibt null. */
export function parseAmount(text) {
  const raw = String(text ?? '').replace(/chf|fr\.?|['’\s]|\.?[–-]+$/gi, '')
  if (!raw) return null
  const plain = /^\d+,\d{1,2}$/.test(raw) ? raw.replace(',', '.') : raw
  if (!/^\d+(\.\d{1,2})?$/.test(plain) || Number(plain) > 100000000) throw new Error('Bitte einen Betrag wie 1250.50 eingeben.')
  return Number(plain)
}
export const money = value => `CHF ${Number(value).toLocaleString('de-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Laufende Kosten pro Jahr; einmalige Beträge zählen nicht dazu. */
export function yearlyCost(rows) {
  return rows.reduce((sum, { details }) => sum + (months[details?.interval] ? (Number(details.amount) || 0) * 12 / months[details.interval] : 0), 0)
}

/**
 * Nächste Frist nach dem Rhythmus. Der 31. bleibt am Monatsende statt in den Folgemonat zu rutschen.
 * dayOfMonth ist der ursprüngliche Tag, damit aus dem 31. nach dem Februar nicht für immer der 28. wird.
 */
export function nextDeadline(day, interval, today, dayOfMonth) {
  const step = months[interval]
  if (!day || !step) return null
  const [y, m, d] = day.split('-').map(Number)
  for (let n = 1; ; n++) {
    const index = y * 12 + m - 1 + n * step, year = Math.floor(index / 12), month = index % 12
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
    const next = `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(dayOfMonth || d, last)).padStart(2, '0')}`
    if (next > today) return next
  }
}
export const daysUntil = (day, today) => Math.round((Date.parse(day) - Date.parse(today)) / 86400000)
export function deadlineText(day, today) {
  const n = daysUntil(day, today)
  if (n < 0) return n === -1 ? 'seit gestern überfällig' : `seit ${-n} Tagen überfällig`
  return n === 0 ? 'heute' : n === 1 ? 'morgen' : `in ${n} Tagen`
}
/** Verträge, an die heute oder gestern erinnert wurde (30, 7 und 1 Tag vorher). */
export const remindedContracts = (rows, today) => rows
  .filter(r => r.kind === 'contract' && r.expires_on && r.details?.notify !== false && [30, 29, 7, 6, 1, 0].includes(daysUntil(r.expires_on, today)))
  .sort(byDeadline)
/** Mit Frist zuerst, die nächste oben; danach alphabetisch. */
export const byDeadline = (a, b) => (a.expires_on || '9999').localeCompare(b.expires_on || '9999') || a.title.localeCompare(b.title)
