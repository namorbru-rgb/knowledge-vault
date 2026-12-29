// Fake-Check: vier Balken je Eintrag. Geprüft wird in der Function knowledge-check, hier wird nur gezeigt.
import { supabase as sb } from './supabase'

export const RATING = {
  4: { bars: 4, word: 'Stimmt', tone: 'good' },
  3: { bars: 3, word: 'Stimmt grösstenteils', tone: 'good' },
  2: { bars: 2, word: 'Nur teilweise wahr', tone: 'mixed' },
  1: { bars: 1, word: 'Falsch', tone: 'bad' },
  unclear: { bars: 0, word: 'Nicht überprüfbar', tone: 'open' },
  unread: { bars: 0, word: 'Kein Text zum Prüfen', tone: 'open' },
}
export const canCheck = item => ['video', 'link'].includes(item.type)

let known = {}, asked = 0, epoch = 0
const listeners = new Set()
export const levels = () => known
export const onLevels = fn => { listeners.add(fn); return () => listeners.delete(fn) }
const put = next => { known = next; listeners.forEach(fn => fn(known)) }
const call = async body => {
  const { data, error } = await sb.functions.invoke('knowledge-check', { body })
  if (error) throw Object.assign(new Error(), { status: error.context?.status })
  return data || {}
}
/** Holt die Balken aller sichtbaren Einträge. Fehlen sie, zeigt die Wand einfach keine. */
export async function loadLevels() {
  if (Date.now() - asked < 60_000) return
  asked = Date.now()
  const mine = epoch
  try { const { levels: found } = await call({ action: 'levels' }); if (found && mine === epoch) put(found) } catch { if (mine === epoch) asked = 0 }
}
/** `{ result }` oder `{ running: true }`; ohne Prüfung ist `result` null. */
export const loadCheck = id => call({ action: 'detail', id })
export async function checkNow(id) {
  const mine = epoch
  try {
    const made = await call({ action: 'check', id })
    if (made.result && mine === epoch) put({ ...known, [id]: made.result.level })
    return made
  } catch (problem) {
    throw new Error(problem.status === 429 ? 'Für heute sind genug Einträge geprüft. Morgen geht es weiter.' : 'Die Prüfung hat nicht geklappt. Bitte später nochmals versuchen.')
  }
}
/** Beim Wechsel des Kontos darf nichts vom vorherigen sichtbar bleiben. */
export function forgetLevels() { epoch += 1; asked = 0; put({}) }
