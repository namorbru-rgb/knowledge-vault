// Draws a picture for a saved link that has none of its own. No secrets and no database here.
export const MODEL = 'openai/gpt-image-2.5-flare'

const LOOKS = [
  'cinematic photograph, natural light, shallow depth of field',
  'bold editorial paper collage, tactile, magazine cover quality',
  'detailed miniature diorama, macro photograph, warm studio light',
  'painterly illustration, visible brushwork, rich unusual colours',
  'playful 3D render, soft materials, strong shadows',
  'aerial or unusual angle photograph, striking composition',
]
const PLACES = ['a workshop bench', 'a rainy city street at night', 'a sunlit kitchen', 'a harbour', 'a greenhouse', 'an old library', 'a desert road',
  'a market stall', 'a snowy village', 'underwater', 'a theatre stage', 'a train station', 'a flower meadow at noon', 'a plain studio with one strong colour']
export function pictureTitle(title) {
  return String(title || '').replace(/^[\d.+ ]*\d{4} · /, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim().slice(0, 200)
}
function numberOf(text) { let n = 7; for (const c of String(text)) n = (n * 31 + c.charCodeAt(0)) >>> 0; return n }
/** The same entry always gets the same look, neighbours get different ones. */
export function picturePrompt(title, id) {
  const n = numberOf(id)
  return `Pinterest-worthy picture for a saved article titled: "${pictureTitle(title)}" (German).
Turn its core idea into ONE concrete, surprising real-world scene or metaphor with recognisable objects, people at work or places that a person understands at a glance.
Style: ${LOOKS[n % LOOKS.length]}.
If the title suggests no setting of its own, use ${PLACES[Math.floor(n / LOOKS.length) % PLACES.length]}.
Fill the whole frame, one clear subject, vivid but tasteful.
Avoid: sunsets over mountains, anatomy cutaways, text, letters, numbers, logos, brand marks, interface icons, glowing brains, circuit boards, humanoid robots, code on screens, real or famous people.`
}
export async function drawPicture({ title, id, key, model = MODEL, options = {}, fetcher = fetch }) {
  const response = await fetcher('https://openrouter.ai/api/v1/images', {
    method: 'POST', signal: AbortSignal.timeout(100_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, prompt: picturePrompt(title, id), aspect_ratio: '4:5', output_format: 'webp', output_compression: 45, quality: 'low', ...options }),
  })
  if (!response.ok) return { failed: response.status, reason: (await response.text()).slice(0, 300) }
  const answer = await response.json(), image = answer?.data?.[0]?.b64_json
  if (!image) return { failed: 502, reason: 'no image' }
  return { bytes: Uint8Array.from(atob(image), c => c.charCodeAt(0)), type: answer.data[0].media_type || 'image/webp', cost: answer.usage?.cost ?? null }
}
/** Width and height from the file's own header, or null. */
export function sizeOf(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b[0] === 0x89 && b[1] === 0x50 && b.length > 24) return [view.getUint32(16), view.getUint32(20)]
  if (b[0] === 0xff && b[1] === 0xd8) for (let at = 2; at + 9 < b.length && b[at] === 0xff;) {
    const mark = b[at + 1]
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return [view.getUint16(at + 7), view.getUint16(at + 5)]
    at += 2 + view.getUint16(at + 2)
  }
  return null
}
/** Bytes per pixel. A logo or a line of text on an empty background needs very few. */
export function density(bytes) { const size = sizeOf(bytes); return size && size[0] * size[1] ? bytes.length / (size[0] * size[1]) : null }
export function isPlain(bytes) { const d = density(bytes); return d !== null && d < 0.05 }
/** Does paid work once per entry and at most `most` times a day per person. The claim is written first and counted
 *  after writing, so requests side by side stay within the limit. A failed attempt gives its claim back. */
export async function claimed(store, { user_id, id }, work, most = 60) {
  const folder = `${user_id}/preview-claims`, claim = `${folder}/${id}`
  const { error } = await store.upload(claim, new Uint8Array([1]), { contentType: 'application/octet-stream', upsert: false })
  if (error) return
  const { data, error: unknown } = await store.list(folder, { limit: most + 1, sortBy: { column: 'created_at', order: 'desc' } })
  const today = (data || []).filter(file => Date.now() - Date.parse(file.created_at || '') < 86400_000).length
  const made = !unknown && today <= most ? await work().catch(() => null) : null
  if (made && 'bytes' in made) return made
  await store.remove([claim])
}
