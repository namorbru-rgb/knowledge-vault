// Wissen ohne die Datenbank-Erweiterung 20261227130000: liest die bisherigen
// Funktionen und sucht im Browser. Kann weg, sobald die Erweiterung überall läuft.
import { supabase as sb } from './supabase'
import { family } from './family'
import { savedAt } from './savedDate'
import { urlKey } from './urlKey'
import { heardLine } from './original'

const PAGE = 100
export const fold = text => (text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss')
/** «8 Mio. Aufrufe · 60 Reaktionen | Titel» wird zu «Titel»; eine blosse Adresse ist kein Titel. */
export function cleanTitle(title, description, url) {
  let text = (title || '').replace(/^[^|]*(aufrufe|views|reaktionen|reactions)[^|]*\|\s*/i, '').trim()
  if (!text || text === url || /^https?:\/\//i.test(text) || /^(facebook( video)?|watch|videos?|instagram|youtube)$/i.test(text)
    || /^[\d.,\s]+(k|m|b|mio\.?|tsd\.?)?\s*(views|aufrufe|reactions|reaktionen)/i.test(text)) text = (description || '').split('\n').map(line => line.trim()).find(Boolean) || ''
  return text.replace(/(\s*#[^\s#]+)+\s*$/, '').split('\n')[0].trim().slice(0, 200) || null
}
async function feed(offset) {
  const { data, error } = await sb.rpc('fh_knowledge_feed', { p_limit: PAGE, p_offset: offset })
  if (error) throw error
  return data || []
}
let entries = null
async function load() {
  void inbox({ action: 'heard' }) // Übersetzt, was seit dem letzten Mal dazugekommen ist.
  const rows = await feed(0)
  for (let offset = PAGE; rows.length === offset;) {
    const more = (await Promise.all([0, 1, 2, 3, 4].map(n => feed(offset + n * PAGE)))).flat()
    rows.push(...more)
    if (more.length < 5 * PAGE) break
    offset += 5 * PAGE
  }
  const seen = new Set()
  return rows.map(row => ({
    type: row.record_type, id: row.record_id, title: row.record_type === 'photo' ? row.summary || null : row.record_type === 'note' ? row.title.split('\n')[0] : cleanTitle(row.title, row.summary, row.link_url),
    excerpt: row.summary || null, url: row.link_url, preview_path: null, topics: null, created_at: row.created_at, mine: row.mine, owner: row.record_owner, owner_name: row.owner_name,
    live_picture: ['video', 'link'].includes(row.record_type), spoken: null,
  })).sort((a, b) => (b.type === 'video') - (a.type === 'video') || (b.created_at || '').localeCompare(a.created_at || ''))
    .filter(item => { const key = `${item.owner}|${item.url ? urlKey(item.url) : item.id}`; return !seen.has(key) && seen.add(key) })
    .sort((a, b) => savedAt(b) - savedAt(a) || (b.created_at || '').localeCompare(a.created_at || ''))
    .map(item => ({ ...item, haystack: fold(`${item.title || ''} ${item.excerpt || ''}`), heading: fold(item.title) }))
}
const inbox = async body => (await sb.functions.invoke('knowledge-inbox', { body }).catch(() => ({}))).data || {}
const all = () => (entries ||= load().catch(error => { entries = null; throw error }))

/** Gesprochenes aller sichtbaren Videos, dazu die bisherige Volltextsuche (eigener Seitentext von Links, nur ganze Wörter). */
async function spoken(query, words) {
  const [{ videos = {} }, { data }] = await Promise.all([inbox({ action: 'heard', query }), sb.rpc('kv_full_text_search', { p_query: query, p_types: null, p_offset: 0 }).then(r => r, () => ({}))])
  const has = text => words.some(word => fold(text).includes(word))
  const found = new Map((data?.results || []).map(hit => [hit.video_id || hit.id, { words, line: hit.type === 'video_segment' ? { start: hit.start_time, text: heardLine(hit.content, has) } : null }]))
  for (const [id, hit] of Object.entries(videos)) found.set(id, { words: found.has(id) ? words : hit.words, line: { start: hit.start, text: heardLine(hit.text, has) } })
  return found
}
export const before = {
  reset: () => { entries = null },
  list: async (query, offset, owner) => {
    let items = (await all()).filter(item => !owner || item.owner === owner)
    const words = fold(query).split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1)
    if (words.length) {
      const heard = await spoken(query, words)
      const score = item => words.filter(word => item.heading.includes(word)).length
      // Ein Wort darf im Titel stehen und das andere im Video gesagt werden.
      items = items.filter(item => words.every(word => item.haystack.includes(word) || heard.get(item.id)?.words.includes(word)))
        .map(item => (words.every(word => item.haystack.includes(word)) ? item : { ...item, spoken: heard.get(item.id).line }))
        .sort((a, b) => score(b) - score(a))
    }
    return { total: items.length, has_more: items.length > offset + 30, fuzzy: false, topics: [], items: items.slice(offset, offset + 30) }
  },
  find: async url => { const hit = (await all()).find(item => item.mine && item.url && urlKey(item.url) === urlKey(url)); return hit ? { type: hit.type, id: hit.id } : null },
  item: async (type, id) => {
    const item = (await all()).find(entry => entry.id === id && entry.type === type)
    if (!item) return null
    const base = { ...item, description: type === 'note' ? null : item.excerpt, content: item.excerpt, notes: null }
    if (!item.mine && type === 'video') {
      const { segments, transcript_status, transcript_error } = await inbox({ action: 'transcript', ids: [id] })
      return segments ? { ...base, transcript_status, transcript_error, segments: segments.map(s => ({ start: s.start_time, text: s.text })) } : base
    }
    if (!item.mine) return base
    const table = { video: 'kv_videos', link: 'kv_links', photo: 'kv_photos', note: 'kv_notes' }[type]
    const { data, error } = await sb.from(table).select(type === 'video' ? '*, segments:kv_video_segments(start_time,text)' : '*').eq('id', id).eq('user_id', await family.userId()).single()
    if (error) throw error
    if (type === 'note') return { ...base, content: data.content }
    if (type === 'photo') return { ...base, description: data.ocr_text, storage_path: data.storage_path }
    if (type === 'link') return { ...base, notes: data.notes, main_text: data.main_text, description: data.summary || data.description }
    return { ...base, notes: data.notes, description: data.description, transcript_status: data.transcript_status, transcript_error: data.transcript_error,
      segments: (data.segments || []).sort((a, b) => a.start_time - b.start_time).map(s => ({ start: s.start_time, text: s.text })) }
  },
}
