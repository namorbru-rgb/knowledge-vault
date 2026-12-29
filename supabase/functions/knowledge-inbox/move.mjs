// Moves a saved link or video to another person of the same family, and takes it back for a while.
// Only rows, transcript lines and stored files change their owner; date, title, text and notes stay.
// Runs in the Edge runtime and in Node tests; the database client is passed in.
import { urlKey } from './capture.mjs'
import { ownersFor } from './speech.mjs'

const TABLES = { video: 'kv_videos', link: 'kv_links' }
export const UNDO_MS = 3600_000

const encode = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
const decode = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const signer = secret => crypto.subtle.importKey('raw', new TextEncoder().encode(`kv-move:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
/** The receipt lets only the mover take back exactly these entries. The app holds it, nobody can alter it. */
async function sealed(receipt, secret) {
  const body = new TextEncoder().encode(JSON.stringify(receipt))
  return `${encode(body)}.${encode(new Uint8Array(await crypto.subtle.sign('HMAC', await signer(secret), body)))}`
}
async function opened(text, secret) {
  try {
    const [body, sign] = String(text).split('.').map(decode)
    return await crypto.subtle.verify('HMAC', await signer(secret), sign, body) ? JSON.parse(new TextDecoder().decode(body)) : null
  } catch { return null }
}
const ok = ({ data, error }) => { if (error) throw error; return data }

async function moveFile(store, from, to) {
  // What was left behind at the target would block the move.
  await store.remove([to])
  ok(await store.move(from, to))
}
/** Hands one entry with everything that belongs to it from one person to the other, or changes nothing. */
async function handOver(service, { type, row, from, to, patch }) {
  const table = TABLES[type], undo = []
  const media = service.storage.from('kv-media'), previews = service.storage.from('kv-previews')
  const preview = row.preview_path ? `${to}/${type}/${row.id}` : null
  try {
    const before = { user_id: from, ...Object.fromEntries(Object.keys(patch).map(name => [name, row[name]])), ...(preview && { preview_path: row.preview_path }) }
    const changed = ok(await service.from(table).update({ user_id: to, ...patch, ...(preview && { preview_path: preview }) }).eq('id', row.id).eq('user_id', from).select('id'))
    if (!changed.length) return false
    undo.push(async () => ok(await service.from(table).update(before).eq('id', row.id).eq('user_id', to)))
    if (type === 'video') {
      undo.push(async () => ok(await service.from('kv_video_segments').update({ user_id: from }).eq('video_id', row.id)))
      ok(await service.from('kv_video_segments').update({ user_id: to }).eq('video_id', row.id))
    }
    const files = []
    for (const folder of ['previews', 'translations']) {
      const found = ok(await media.list(`${from}/${folder}`, { limit: 100, search: row.id }))
      files.push(...found.filter(file => file.name.startsWith(row.id)).map(file => [media, `${from}/${folder}/${file.name}`, `${to}/${folder}/${file.name}`]))
    }
    if (preview) files.push([previews, row.preview_path, preview])
    for (const [store, source, target] of files) {
      await moveFile(store, source, target)
      undo.push(() => moveFile(store, target, source))
    }
    return true
  } catch (problem) {
    for (const step of undo.reverse()) await step().catch(() => undefined)
    throw problem
  }
}
/** All of them or none. */
async function handOverAll(service, entries) {
  const done = []
  try { for (const entry of entries) if (await handOver(service, entry)) done.push(entry) }
  catch (problem) {
    for (const { type, row, from, to, patch } of done.reverse()) {
      const now = { ...row, ...patch, ...(row.preview_path && { preview_path: `${to}/${type}/${row.id}` }) }
      await handOver(service, { type, row: now, from: to, to: from, patch: Object.fromEntries(Object.keys(patch).map(name => [name, row[name]])) }).catch(() => undefined)
    }
    throw problem
  }
  return done
}
/** Every entry of this person for the same link; the wall shows them as one. */
async function sameLink(service, owner, url) {
  const key = urlKey(url), pattern = `%${key.split(/[?&]/)[0].replace(/[\\%_]/g, '\\$&')}%`
  const found = await Promise.all(Object.entries(TABLES).map(async ([type, table]) =>
    ok(await service.from(table).select('*').eq('user_id', owner).ilike('url', pattern)).filter(row => urlKey(row.url) === key).map(row => ({ type, row }))))
  return found.flat()
}

/** Takes the mover's note out of the other person's entries again, unless it was changed since. */
async function withoutAdded(service, owner, added) {
  for (const { type, id, was, notes } of added) ok(await service.from(TABLES[type]).update({ notes: was }).eq('id', id).eq('user_id', owner).eq('notes', notes))
}
/** `{ receipt, already }`, or `{ refused }` when it is not the caller's entry or not a family member. */
export async function move(service, { from, to, type, id, secret, now = Date.now() }) {
  if (!TABLES[type] || from === to) return { refused: 400 }
  const members = ok(await service.from('fh_members').select('user_id,family_id').in('user_id', [from, to]))
  if (!ownersFor(from, [to], members).includes(to)) return { refused: 403 }
  const [row] = ok(await service.from(TABLES[type]).select('*').eq('id', id).eq('user_id', from))
  if (!row) return { refused: 404 }
  const [mine, theirs] = await Promise.all([sameLink(service, from, row.url), sameLink(service, to, row.url)])
  // The wall shows only one entry per link, whichever it is, so both people's notes must stand in all of them.
  const notesOf = list => [...new Set(list.map(entry => entry.row.notes?.trim()).filter(Boolean))]
  const joined = (own, others) => {
    const more = others.filter(text => !(own || '').includes(text)).join('\n\n')
    return more ? [own, more].filter(Boolean).join('\n\n') : null
  }
  const hers = notesOf(theirs), his = notesOf(mine)
  const entries = (mine.some(entry => entry.row.id === id) ? mine : [...mine, { type, row }]).map(entry => {
    // People and categories are the mover's own lists.
    const patch = { person_id: null, category_id: null }
    const notes = joined(entry.row.notes, hers)
    if (notes) patch.notes = notes
    return { ...entry, from, to, patch }
  })
  const added = theirs.flatMap(({ type: kind, row: one }) => { const notes = joined(one.notes, his); return notes ? [{ type: kind, id: one.id, was: one.notes ?? null, notes }] : [] })
  let done = []
  try {
    for (const note of added) ok(await service.from(TABLES[note.type]).update({ notes: note.notes }).eq('id', note.id).eq('user_id', to))
    done = await handOverAll(service, entries)
  } finally { if (!done.length) await withoutAdded(service, to, added).catch(() => undefined) }
  if (!done.length) return { refused: 404 }
  const items = done.map(entry => ({ type: entry.type, id: entry.row.id, back: Object.fromEntries(Object.keys(entry.patch).map(name => [name, entry.row[name] ?? null])), notes: entry.patch.notes }))
  return { receipt: await sealed({ from, to, until: now + UNDO_MS, items, added }, secret), already: theirs.length > 0 }
}
/** Gives back what the receipt names, as long as the other person still has it. */
export async function takeBack(service, { user, receipt: text, secret, now = Date.now() }) {
  const receipt = await opened(text, secret)
  if (!receipt || receipt.from !== user) return { refused: 403 }
  if (receipt.until < now) return { refused: 410 }
  const entries = []
  for (const { type, id, back, notes } of receipt.items) {
    const [row] = ok(await service.from(TABLES[type]).select('*').eq('id', id).eq('user_id', receipt.to))
    if (!row) continue
    const patch = { ...back }
    // A note written since then stays.
    if ('notes' in patch && row.notes !== notes) delete patch.notes
    entries.push({ type, row, from: receipt.to, to: user, patch })
  }
  if (!(await handOverAll(service, entries)).length) return { refused: 404 }
  await withoutAdded(service, receipt.to, receipt.added)
  return { ok: true }
}
