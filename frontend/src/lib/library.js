// Wissen: Suche, Einzelansicht, Bilder und das Merken neuer Einträge.
import { supabase as sb } from './supabase'
import { api } from './api'
import { before } from './libraryBefore'
import { urlKey } from './urlKey'
import { forgetLevels } from './factCheck'
import { forgetShapes } from './pictureShape'

export const TOPICS = ['Rezepte', 'Gesundheit', 'Basteln', 'Garten & Natur', 'Bewegung', 'Haut & Haare', 'Kinder', 'Haushalt', 'Seele & Schlaf', 'Geld & Recht']
const HUES = { Rezepte: 28, Gesundheit: 158, Basteln: 268, 'Garten & Natur': 98, Bewegung: 205, 'Haut & Haare': 340, Kinder: 48, Haushalt: 190, 'Seele & Schlaf': 235, 'Geld & Recht': 218 }
export const topicHue = topics => HUES[topics?.[0]] ?? 160

const failed = () => new Error('Dein Wissen konnte nicht geladen werden. Bitte nochmals versuchen.')
let installed = null // Ist die Datenbank-Erweiterung da? Wird bei jedem Start neu geprüft.
const nothing = { items: [], topics: [], total: 0, has_more: false, fuzzy: false }
/** Nutzt die Erweiterung, sonst die bisherige Datenbank. `notShared` gilt, wenn die Person ihr Wissen nicht teilt. */
async function call(fn, args, fallback, notShared) {
  if (installed !== false) {
    const { data, error } = await sb.rpc(fn, args)
    if (!error) { installed = true; return data }
    if (notShared && error.message === 'Not shared') return notShared
    if (error.code !== 'PGRST202') throw failed()
    installed = false
  }
  try { return await fallback() } catch { throw failed() }
}
let translated = 0
/** Übersetzt, was seit dem letzten Mal dazugekommen ist. Transkripte entstehen erst einige Zeit nach dem Teilen. */
function translateNew() {
  if (Date.now() - translated < 600_000) return
  translated = Date.now()
  void sb.functions.invoke('knowledge-inbox', { body: { action: 'heard' } }).catch(() => {})
}
export const library = {
  list: ({ query = '', topic = null, owner = null, offset = 0 } = {}) => translateNew() ||
    call('kv_library', { p_query: query, p_topic: topic, p_owner: owner, p_limit: 30, p_offset: offset }, () => before.list(query, offset, owner), owner && nothing),
  item: (type, id) => call('kv_library_item', { p_type: type, p_id: id }, () => before.item(type, id)),
}

const day = iso => (iso ? new Date(iso).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
export { archiveLine, savedOn } from './savedDate'
export function sourceName(url) {
  try {
    const host = new URL(url).hostname.replace(/^(www|m|vm)\./, '')
    return { 'facebook.com': 'Facebook', 'fb.watch': 'Facebook', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok', 'x.com': 'X', 'twitter.com': 'X', 'github.com': 'GitHub' }[host] || host
  } catch { return '' }
}
export function titleOf(item) {
  if (item.title) return item.title
  if (item.type === 'photo') return `Foto vom ${day(item.created_at)}`
  if (item.type === 'note') return 'Notiz'
  const source = sourceName(item.url)
  return item.type === 'video' ? `${source}-Video vom ${day(item.created_at)}` : source
}

// Signierte Bildadressen gelten einen Tag und werden gemerkt, damit der Browser Bilder nicht neu lädt.
const KEY = 'kv.previewUrls.4' // Neue Nummer: sucht Bilder nochmals, die früher nicht zu finden waren.
const DAY = 86400
let known
function urls() {
  if (!known) {
    try { known = JSON.parse(localStorage.getItem(KEY)) || {} } catch { known = {} }
    // Beim Start nochmals nach allem suchen, was letztes Mal kein Bild hatte.
    for (const [path, entry] of Object.entries(known)) if (!entry?.url) delete known[path]
  }
  const now = Date.now()
  for (const [path, entry] of Object.entries(known)) if (!(entry?.until > now)) delete known[path]
  return known
}
export function forgetPicture(key) { if (urls()[key]?.url) { delete known[key]; try { localStorage.setItem(KEY, JSON.stringify(known)) } catch {} } }
/** Das Bild wird gerade gezeichnet. */
export const stillDrawing = key => !!known?.[key]?.soon
export function forgetPictures() { forgetShapes(); known = {}; try { localStorage.removeItem(KEY) } catch {} }
/** Woher das Bild eines Eintrags kommt; null, wenn es keines gibt. */
export const pictureKey = item => item.preview_path || (item.type === 'photo' && item.mine ? `photo:${item.id}` : item.live_picture ? `live:${item.id}` : null)
const waiting = new Map()
/** Wie lange eine fremde Bildadresse gilt: bei Facebook steht es darin (`oe`), sonst eine Woche. Geht sie früher kaputt, holt `forgetPicture` sie neu. */
const lasts = url => { const until = url.match(/[?&]oe=([0-9a-f]{8})/i)?.[1]; return Math.min(6 * DAY, until ? Math.max(60, parseInt(until, 16) - Date.now() / 1000 - 600) : 6 * DAY) }
/** Liefert Adressen zu `pictureKey`. `onPart` meldet Bilder, sobald sie da sind. */
export async function pictures(keys, onPart) {
  const cache = urls()
  const wanted = [...new Set(keys.filter(Boolean))]
  const result = () => Object.fromEntries(wanted.filter(key => cache[key]?.url).map(key => [key, cache[key].url]))
  const store = (key, url, seconds, soon) => { cache[key] = { url, until: Date.now() + seconds * 1000, ...(soon && { soon }) } }
  const fetchPart = (part, work) => {
    const job = work(part).catch(() => {}).then(() => { part.forEach(key => waiting.delete(key)); try { localStorage.setItem(KEY, JSON.stringify(cache)) } catch {} })
    part.forEach(key => waiting.set(key, job))
  }
  const missing = wanted.filter(key => !cache[key] && !waiting.has(key))
  const kept = missing.filter(key => !/^(photo|live):/.test(key)), photos = missing.filter(key => key.startsWith('photo:')), live = missing.filter(key => key.startsWith('live:'))
  if (kept.length) fetchPart(kept, async part => {
    const { data } = await sb.storage.from('kv-previews').createSignedUrls(part, DAY)
    for (const row of data || []) if (row.signedUrl) store(row.path, row.signedUrl, DAY - 3600)
  })
  if (photos.length) fetchPart(photos, async part => {
    const { data: rows } = await sb.from('kv_photos').select('id,storage_path').in('id', part.map(key => key.slice(6)))
    const { data } = await sb.storage.from('kv-media').createSignedUrls((rows || []).map(row => row.storage_path), 3600)
    for (const row of data || []) if (row.signedUrl) store(`photo:${rows.find(r => r.storage_path === row.path).id}`, row.signedUrl, 3300)
  })
  for (let i = 0; i < live.length; i += 8) fetchPart(live.slice(i, i + 8), async part => {
    const { data } = await loadPreview(part.map(key => key.slice(5)))
    // Ohne Bild (z. B. nur nach Anmeldung sichtbar) erst in einer Stunde wieder versuchen; eben Geteiltes wird noch gezeichnet.
    for (const row of data?.results || []) store(`live:${row.id}`, row.picture || '', row.picture ? lasts(row.picture) : row.soon ? 20 : 3600, !row.picture && row.soon)
  })
  const jobs = new Set(wanted.map(key => waiting.get(key)).filter(Boolean))
  if (onPart) { onPart(result()); jobs.forEach(job => job.then(() => onPart(result()))) }
  await Promise.all(jobs)
  return result()
}
export async function photoUrl(path) {
  const { data } = await sb.storage.from('kv-media').createSignedUrl(path, 3600)
  return data?.signedUrl || ''
}

// Gleiche Regeln wie `kindOf` in supabase/functions/knowledge-inbox/preview.mjs (Test: tests/library.test.mjs).
const VIDEO = [
  [/(^|\.)facebook\.com$/, /^\/(share\/[rv]\/|reel\/|watch\b|[^/]+\/videos\/|videos\/)/],
  [/^fb\.watch$/, /^\/./], [/^youtu\.be$/, /^\/./],
  [/(^|\.)youtube\.com$/, /^\/(watch|shorts\/|live\/)/],
  [/(^|\.)instagram\.com$/, /^\/([^/]+\/)?(reel|reels|tv)\//],
  [/(^|\.)tiktok\.com$/, /^\/./],
]
/** Zerlegt eingefügten Text in Link und eigene Worte. */
export function readInput(text) {
  const match = text.match(/https?:\/\/[^\s<>"']+/i)?.[0]
  const url = match?.replace(/[).,;!?]+$/, '')
  if (!url) return { kind: 'note', url: null, words: text.trim() }
  let kind = 'link'
  try {
    const u = new URL(url)
    if (VIDEO.some(([host, path]) => host.test(u.hostname) && path.test(u.pathname))) kind = 'video'
  } catch { return { kind: 'note', url: null, words: text.trim() } }
  return { kind, url, words: text.replace(url, '').trim() }
}

/** Speichert einen Link oder eine Notiz. Doppelte Links werden erkannt. */
export async function remember(text) {
  const { kind, url, words } = readInput(text)
  if (kind === 'note') return { type: 'note', id: (await api.addNote(words, {})).id }
  const existing = await call('kv_find_url', { p_url: url }, () => before.find(url))
  if (existing) return { ...existing, existing: true }
  const row = kind === 'video' ? await api.addVideo(url) : await api.addLink(url)
  if (words) await (kind === 'video' ? api.updateVideo : api.updateLink)(row.id, { notes: words })
  return { type: kind, id: row.id }
}
/** Holt Bild und Titel sofort; klappt es nicht, übernimmt es der Server später. */
export const loadPreview = ids => sb.functions.invoke('knowledge-inbox', { body: { action: 'preview', ids } }).catch(() => ({ data: null }))

export async function rememberPhoto(file) {
  const form = new FormData()
  form.append('photo', file)
  return { type: 'photo', id: (await api.uploadPhoto(form)).id }
}
export async function change(item, patch) {
  const table = { video: 'kv_videos', link: 'kv_links', photo: 'kv_photos', note: 'kv_notes' }[item.type]
  const { data: { user } } = await sb.auth.getUser()
  const { error } = await sb.from(table).update(patch).eq('id', item.id).eq('user_id', user?.id)
  if (error) throw new Error('Speichern hat nicht geklappt. Bitte nochmals versuchen.')
}
/** Löscht den Eintrag und weitere eigene Einträge zum selben Link, die die Bilderwand zusammenfasst. */
export async function forget(item) {
  if (item.url) {
    const { data: { user } } = await sb.auth.getUser()
    // Nur bis zum ersten Parameter vorfiltern: dazwischen entfernte Angaben stehen noch in der gespeicherten Adresse.
    const key = urlKey(item.url), pattern = `%${key.split(/[?&]/)[0].replace(/[\\%_]/g, '\\$&')}%`
    const same = await Promise.all([['kv_videos', api.deleteVideo], ['kv_links', api.deleteLink]].map(async ([table, remove]) => {
      const { data, error } = await sb.from(table).select('id,url').eq('user_id', user?.id).ilike('url', pattern)
      if (error) throw new Error(error.message)
      return data.filter(row => row.id !== item.id && urlKey(row.url) === key).map(row => () => remove(row.id))
    }))
    for (const remove of same.flat()) await remove()
  }
  await { video: api.deleteVideo, link: api.deleteLink, photo: api.deletePhoto, note: api.deleteNote }[item.type](item.id)
  if (item.preview_path) await sb.storage.from('kv-previews').remove([item.preview_path])
}

async function moving(body) {
  const { data, error } = await sb.functions.invoke('knowledge-inbox', { body })
  if (!error && data) return data
  throw Object.assign(new Error(), { status: error?.context?.status })
}
/** Zuletzt Verschobenes, für die Leiste mit «Rückgängig» in der Bilderwand. */
export const lastMove = { now: null }
/** Gibt einen eigenen Link samt Bild, Text, Transkript und Datum an jemanden aus der Familie. */
export async function handTo(item, person) {
  const made = await moving({ action: 'move', type: item.type, id: item.id, to: person.id })
    .catch(() => { throw new Error('Verschieben hat nicht geklappt. Bitte nochmals versuchen.') })
  forgetPicture(pictureKey(item))
  lastMove.now = { item, person, ...made, at: Date.now() }
  return lastMove.now
}
export async function takeBack(move) {
  await moving({ action: 'takeback', receipt: move.receipt }).catch(({ status }) => { throw new Error(
    status === 410 ? `Zurückholen geht nur eine Stunde lang. ${move.person.name} kann den Eintrag zurückgeben.`
      : status === 404 ? `${move.person.name} hat den Eintrag nicht mehr.` : 'Zurückholen hat nicht geklappt. Bitte nochmals versuchen.') })
  forgetPicture(pictureKey(move.item))
}
export const canMove = item => item.mine && ['video', 'link'].includes(item.type)

// Persönlicher Schlüssel für das Teilen vom iPhone: er kann nur hinzufügen, nie lesen.
// Gespeichert ist nur sein Hash, mit «capture:» davor: so gilt er nie als alter Lese-Schlüssel.
const SHARE = 'Teilen vom iPhone'
export const shareKeys = {
  exists: async () => {
    const { data, error } = await sb.from('kv_api_keys').select('id').eq('name', SHARE).limit(1)
    if (error) throw new Error('Das konnte nicht geladen werden. Bitte nochmals versuchen.')
    return data.length > 0
  },
  create: async () => {
    const bytes = crypto.getRandomValues(new Uint8Array(32))
    const key = `merk_${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')}`
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
    const key_hash = 'capture:' + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
    const { data: { user } } = await sb.auth.getUser()
    const { error } = await sb.from('kv_api_keys').insert({ key_hash, name: SHARE, user_id: user?.id })
    if (error) throw new Error('Die Einrichtung konnte nicht gestartet werden. Bitte nochmals versuchen.')
    return key
  },
  removeAll: async () => {
    const { data: { user } } = await sb.auth.getUser()
    const { error } = await sb.from('kv_api_keys').delete().eq('name', SHARE).eq('user_id', user?.id)
    if (error) throw new Error('Ausschalten hat nicht geklappt. Bitte nochmals versuchen.')
  },
}

// Meldet der Bilderwand, dass sich etwas geändert hat.
const listeners = new Set()
export const onLibraryChange = fn => { listeners.add(fn); return () => listeners.delete(fn) }
/** Zwischenspeicher verwerfen, ohne die Liste neu aufzubauen: für Änderungen, die sie selbst nachführt. */
export const libraryTouched = () => before.reset()
export const libraryChanged = () => { before.reset(); listeners.forEach(fn => fn()) }
/** Meldet die Rückkehr zur App: in der Zwischenzeit kann über «Teilen» etwas dazugekommen sein. */
export function onLibraryReturn(fn) {
  const back = () => { if (document.visibilityState === 'visible') { before.reset(); fn() } }
  document.addEventListener('visibilitychange', back)
  return () => document.removeEventListener('visibilitychange', back)
}

/** Beim Wechsel des Kontos darf nichts vom vorherigen sichtbar bleiben. */
export let accountEpoch = 0
export function accountChanged() { accountEpoch += 1; lastMove.now = null; forgetPictures(); forgetLevels(); waiting.clear(); before.reset() }
