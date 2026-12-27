// Verweise auf Einträge in 1Password. Der Hub kennt nur, wo ein Eintrag liegt, nie seinen Inhalt.
const id = /^[a-z0-9]{1,64}$/i
const host = /^[a-z0-9-]+\.1password\.(com|eu|ca)$/i

/** Kennungen aus «Privaten Link kopieren». Alles andere ergibt null, auch öffentliche Teilen-Links. */
function parts(text) {
  let url
  try { url = new URL(String(text ?? '').trim()) } catch { return null }
  if (url.protocol !== 'https:' || url.host !== 'start.1password.com' || url.pathname !== '/open/i') return null
  const [a, v, i, h] = ['a', 'v', 'i', 'h'].map(key => url.searchParams.get(key) || '')
  return [a, v, i].every(x => id.test(x)) && host.test(h) ? { a, v, i, h } : null
}

/**
 * Prüft den eingefügten Link und behält nur die vier Kennungen. Leer ergibt null.
 * Die Meldung wiederholt die Eingabe nicht: es könnte versehentlich ein Passwort sein.
 */
export function parseItemLink(text) {
  if (!String(text ?? '').trim()) return null
  const found = parts(text)
  if (!found) throw new Error('Das ist kein privater 1Password-Link. Es wurde nichts gespeichert. Bitte hier nie ein Passwort eingeben.')
  return `https://start.1password.com/open/i?${new URLSearchParams(found)}`
}

/** Adresse, die den Eintrag direkt in der 1Password-App öffnet, oder null bei einem ungültigen Link. */
export function appLink(link) {
  const found = parts(link)
  return found && `onepassword://open/i?${new URLSearchParams(found)}`
}
export const openApp = 'onepassword://'
