// Wissen: Suche, Einzelansicht, Bilder und das Merken neuer Einträge.
import { supabase as sb } from './supabase'
import { api } from './api'

export const TOPICS = ['Rezepte', 'Gesundheit', 'Basteln', 'Garten & Natur', 'Bewegung', 'Haut & Haare', 'Kinder', 'Haushalt', 'Seele & Schlaf', 'Geld & Recht']
const HUES = { Rezepte: 28, Gesundheit: 158, Basteln: 268, 'Garten & Natur': 98, Bewegung: 205, 'Haut & Haare': 340, Kinder: 48, Haushalt: 190, 'Seele & Schlaf': 235, 'Geld & Recht': 218 }
export const topicHue = topics => HUES[topics?.[0]] ?? 160

async function call(fn, args) {
  const { data, error } = await sb.rpc(fn, args)
  if (error) throw new Error('Dein Wissen konnte nicht geladen werden. Bitte nochmals versuchen.')
  return data
}
export const library = {
  list: ({ query = '', topic = null, owner = null, offset = 0 } = {}) =>
    call('kv_library', { p_query: query, p_topic: topic, p_owner: owner, p_limit: 30, p_offset: offset }),
  item: (type, id) => call('kv_library_item', { p_type: type, p_id: id }),
}

const day = iso => (iso ? new Date(iso).toLocaleDateString('de-CH', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
export function sourceName(url) {
  try {
    const host = new URL(url).hostname.replace(/^(www|m|vm)\./, '')
    return { 'facebook.com': 'Facebook', 'fb.watch': 'Facebook', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube', 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok' }[host] || host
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
const KEY = 'kv.previewUrls'
const DAY = 86400
let known
function urls() {
  if (known) return known
  try { known = JSON.parse(localStorage.getItem(KEY)) || {} } catch { known = {} }
  const now = Date.now()
  for (const [path, entry] of Object.entries(known)) if (!(entry?.until > now)) delete known[path]
  return known
}
export function forgetPictures() { known = {}; try { localStorage.removeItem(KEY) } catch {} }
export async function pictures(paths) {
  const cache = urls()
  const missing = [...new Set(paths)].filter(path => path && !cache[path])
  if (missing.length) {
    const { data } = await sb.storage.from('kv-previews').createSignedUrls(missing, DAY)
    for (const row of data || []) if (row.signedUrl) cache[row.path] = { url: row.signedUrl, until: Date.now() + (DAY - 3600) * 1000 }
    try { localStorage.setItem(KEY, JSON.stringify(cache)) } catch {}
  }
  return Object.fromEntries(paths.filter(path => cache[path]).map(path => [path, cache[path].url]))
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
  const existing = await call('kv_find_url', { p_url: url })
  if (existing) return { ...existing, existing: true }
  const row = kind === 'video' ? await api.addVideo(url) : await api.addLink(url)
  if (words) await (kind === 'video' ? api.updateVideo : api.updateLink)(row.id, { notes: words })
  return { type: kind, id: row.id }
}
/** Holt Bild und Titel sofort; klappt es nicht, übernimmt es der Server später. */
export const loadPreview = id => sb.functions.invoke('knowledge-inbox', { body: { action: 'preview', ids: [id] } }).catch(() => null)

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
export async function forget(item) {
  await { video: api.deleteVideo, link: api.deleteLink, photo: api.deletePhoto, note: api.deleteNote }[item.type](item.id)
  if (item.preview_path) await sb.storage.from('kv-previews').remove([item.preview_path])
}

// Einmal-Schlüssel für das Teilen vom iPhone: er kann nur hinzufügen, nie lesen.
export async function createCaptureKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const key = `merk_${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')}`
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  const hash = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
  const { data: { user } } = await sb.auth.getUser()
  const { error } = await sb.from('kv_capture_keys').insert({ key_hash: hash, user_id: user?.id })
  if (error) throw new Error('Der Schlüssel konnte nicht erstellt werden. Bitte nochmals versuchen.')
  return key
}

// Meldet der Bilderwand, dass sich etwas geändert hat.
const listeners = new Set()
export const onLibraryChange = fn => { listeners.add(fn); return () => listeners.delete(fn) }
export const libraryChanged = () => listeners.forEach(fn => fn())
