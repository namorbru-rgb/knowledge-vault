// Seitenverhältnis der Bilder: einmal gemessen und gemerkt, damit Karten beim Laden nicht springen.
const KEY = 'kv.pictureShapes'
let known
const shapes = () => { if (!known) try { known = JSON.parse(localStorage.getItem(KEY)) || {} } catch { known = {} } return known }
let saving
function keep(key, shape) {
  shapes()[key] = shape
  clearTimeout(saving)
  saving = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(known)) } catch {} }, 500)
}
export function forgetShapes() { known = {}; clearTimeout(saving); try { localStorage.removeItem(KEY) } catch {} }

const measuring = new Map()
const measure = url => {
  if (!measuring.has(url)) measuring.set(url, new Promise(done => {
    const image = new Image()
    image.referrerPolicy = 'no-referrer'
    image.onload = () => done(image.naturalWidth < 140 ? 0 : image.naturalWidth / image.naturalHeight) // Winzige Bilder sind Platzhalter oder Symbole.
    image.onerror = () => done(0)
    image.src = url
  }).then(shape => { measuring.delete(url); return shape }))
  return measuring.get(url)
}
/** Breite durch Höhe, oder 0, wenn sich das Bild nicht zeigen lässt. Extreme Formate werden begrenzt. */
export async function shapeOf(key, url) {
  if (shapes()[key]) return shapes()[key]
  const shape = await measure(url)
  if (shape) keep(key, Math.round(Math.min(2.4, Math.max(.56, shape)) * 1000) / 1000)
  return shape && shapes()[key]
}

/** Standbild eines YouTube-Videos. Es liegt offen bei YouTube und braucht keine Abfrage. */
export function youtubeStill(raw) {
  try {
    const url = new URL(raw), host = url.hostname.replace(/^(www|m|music)\./, '')
    const id = host === 'youtu.be' ? url.pathname.slice(1) : host === 'youtube.com' ? url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)/)?.[1] : null
    return /^[\w-]{11}$/.test(id || '') ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null
  } catch { return null }
}
export const WIDE = 16 / 9
