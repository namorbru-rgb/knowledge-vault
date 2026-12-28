import { family } from './family'
import { supabase } from './supabase'

// Verkleinerte Vorschauen, nur im Arbeitsspeicher. Die Datei kommt über die Anmeldung der Person,
// die sie sehen darf; es entsteht keine Bildadresse und nichts bleibt auf dem Gerät.
const cache = new Map()
let queue = Promise.resolve()
let session = 0
supabase.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') { session++; cache.clear() } })

async function shrink(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(1, 720 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.8)
  } finally { URL.revokeObjectURL(url) }
}

// Nacheinander, damit das Handy nicht viele grosse Fotos gleichzeitig entpackt.
export function thumbnail(page, own) {
  if (!cache.has(page.id)) {
    const started = session
    const job = queue.then(async () => {
      if (started !== session) throw new Error('Abgemeldet.')
      return shrink(await family.documentFile(page, own))
    })
    queue = job.catch(() => {})
    job.catch(() => { if (cache.get(page.id) === job) cache.delete(page.id) })
    cache.set(page.id, job)
  }
  return cache.get(page.id)
}
