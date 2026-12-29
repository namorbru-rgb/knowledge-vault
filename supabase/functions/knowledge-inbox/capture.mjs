// Saves a link that an iPhone shortcut sends from the share sheet:
//   GET ?k=<personal key>&u=<shared content, last and as it is>
// Runs in the Edge runtime and in Node tests; the database client is passed in.
import { findUrl, isFacebook, isPost, kindOf } from './preview.mjs'

export const KEY = /^merk_[A-Za-z0-9_-]{32,64}$/

async function sha256(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
}
/** Stored with a word in front: the older backend looks up bare SHA-256 values in the same
 *  table and grants reading, so no input there can ever match a sharing key. */
export const keyHash = async key => `capture:${await sha256(key)}`

/** Same content, other share parameters: counts as the same entry (as in frontend/src/lib/urlKey.js). */
export function urlKey(url) {
  const social = /^https?:\/\/([a-z0-9-]+\.)*(facebook\.com\/(share|reel)\/|instagram\.com\/|tiktok\.com\/|fb\.watch\/|(x|twitter)\.com\/[^/?#]+\/status\/)/i.test(url)
  return (social ? url.split('?')[0] : url.split('#')[0].replace(/[?&](utm_[a-z]+|fbclid|mibextid|si)=[^&]*/gi, '')).replace(/^https?:\/\/(www\.|m\.)?/i, '').replace(/[/?&]+$/, '')
}

/** Key and shared link. The link stands unencoded at the end, so its own `&` belong to it. */
export function readRequest(address) {
  const query = address.slice(address.indexOf('?') + 1)
  const at = query.search(/(^|&)u=/)
  const key = new URLSearchParams(at < 0 ? query : query.slice(0, at)).get('k') || ''
  const raw = at < 0 ? '' : query.slice(query.indexOf('u=', at) + 2)
  // A readable address keeps its own escapes such as %20; only a line break ends it.
  const plain = raw.search(/https?:\/\//i)
  if (plain >= 0) return { key, link: findUrl(raw.slice(plain).split(/%0[ad]/i)[0]) }
  let text = raw
  try { text = decodeURIComponent(raw) } catch { /* keep it as it came */ }
  return { key, link: findUrl(text) }
}

/** Saves a link for one person unless it is there already: `{ entry }`, `{ existing }` or `{ failed }`. */
export async function addLink(db, user, link) {
  const same = urlKey(link), pattern = `%${same.split(/[?&]/)[0].replace(/[\\%_]/g, '\\$&')}%`
  const saved = await Promise.all(['kv_videos', 'kv_links'].map(table => db.from(table).select('id,url').eq('user_id', user).ilike('url', pattern)))
  if (saved.some(result => result.error)) return { failed: true }
  const [video, page] = saved.map(result => result.data.find(row => urlKey(row.url) === same))
  if (video || page) return { existing: { type: video ? 'video' : 'link', id: (video || page).id } }

  const type = kindOf(link)
  const row = { user_id: user, url: link, title: link, created_at: new Date().toISOString() }
  // The link service would only find the sign-in page of X or Facebook and spoil author and text with it.
  const added = await db.from(type === 'video' ? 'kv_videos' : 'kv_links').insert(type === 'video' ? { ...row, transcript_status: 'pending' } : { ...row, status: isPost(link) || isFacebook(link) ? 'done' : 'pending' }).select('id').single()
  return added.error ? { failed: true } : { entry: { type, id: added.data.id, url: link } }
}

/** Returns the message for the person, and the new entry if one was added. */
export async function capture(service, address) {
  const { key, link } = readRequest(address)
  const wrong = { status: 401, message: 'Dieser Teilen-Knopf gilt nicht mehr. Richte ihn im Family Hub unter Mehr neu ein.' }
  const failed = { status: 500, message: 'Speichern hat nicht geklappt. Bitte nochmals versuchen.' }
  if (!KEY.test(key)) return wrong
  const owner = await service.from('kv_api_keys').select('user_id').eq('key_hash', await keyHash(key)).maybeSingle()
  if (owner.error) return failed
  if (!owner.data) return wrong
  const user = owner.data.user_id
  const member = await service.from('fh_members').select('display_name').eq('user_id', user).limit(1).maybeSingle()
  if (member.error) return failed
  if (!member.data) return wrong
  if (!link) return { status: 400, message: 'Es kam kein Link an. Teile den Beitrag oder die Seite selbst.' }

  const added = await addLink(service, user, link)
  if (added.failed) return failed
  if (added.existing) return { status: 200, message: 'Das hast du schon gemerkt.' }
  return { status: 200, message: `Gemerkt bei ${member.data.display_name}.`, entry: added.entry }
}
