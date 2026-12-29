// What an assistant can do in the Wissen of the signed-in person: loose search, add a link, add a note.
// Runs in the Edge runtime and in Node tests. `db` is the person's own client, so row security applies.
import { addLink } from '../knowledge-inbox/capture.mjs'
import { publicUrl } from '../knowledge-inbox/preview.mjs'

export const NOTE_MAX = 8000
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i
const MAIN = ['video', 'link', 'photo', 'note']
const FILLERS = new Set(('der die das den dem des ein eine einen einem einer und oder aber für fuer mit ohne von vom zu zum zur im in am an auf aus bei bis über ueber unter nach vor ' +
  'ist sind war hat habe haben wird werden kann können was wie wo wer wann warum welche welcher welches ich du er sie es wir ihr mein meine mir mich dir nicht auch noch nur etwas alle alles gibt ' +
  'the and for with about what how').split(' '))

/** The words that matter, at most five. */
export function searchTerms(query) {
  const words = [...new Set(String(query).toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1))]
  const telling = words.filter(word => !FILLERS.has(word))
  return (telling.length ? telling : words).slice(0, 5)
}
/** Shortens endings («Übungen» finds «Übung») and covers ü/ue and ss/ß. `_` stands for any letter in the database. */
export function spellings(word) {
  // A stem under five letters would match far too much («rück» is also in «zurück»).
  const short = word.replace(/(en|er|em|es|e|n|s)$/, ''), stem = short.replace(/ae|oe|(?<![aeq])ue/g, '_').length > 4 ? short : word
  const open = stem.replace(/[äöü]/g, '_')
  return [...new Set([open, open.replace(/ae|oe|(?<![aeq])ue/g, '_'), open.replace(/ss/g, 'ß'), open.replace(/ß/g, 'ss')])]
}
async function hitsFor(db, pattern, types, pages) {
  const found = []
  for (let page = 0; page < pages; page++) {
    const { data, error } = await db.rpc('kv_mcp_search', { p_query: pattern, p_types: types, p_limit: 50, p_offset: page * 50 })
    if (error) throw Error('Search failed')
    found.push(...data.results)
    if (!data.has_more) break
  }
  return found
}
/** Which video each spoken passage belongs to: own ones in one go, shared ones through the function that checks the release. */
async function videosOf(db, user, passages) {
  const videos = new Map(), ids = [...new Set(passages.map(hit => hit.id))].slice(0, 500)
  for (let at = 0; at < ids.length; at += 100) {
    const { data, error } = await db.from('kv_video_segments').select('id,video_id').eq('user_id', user).in('id', ids.slice(at, at + 100))
    if (error) throw Error('Search failed')
    for (const row of data) videos.set(row.id, row.video_id)
  }
  const shared = ids.filter(id => !videos.has(id))
  for (let at = 0; at < shared.length; at += 25) await Promise.all(shared.slice(at, at + 25).map(async id => {
    const { data } = await db.rpc('kv_mcp_get', { p_type: 'video_segment', p_id: id, p_segment_offset: 0 })
    if (data?.video_id) videos.set(id, data.video_id)
  }))
  return videos
}
/** Entries with any of the words, those with the most words first. What is said in a video counts for the video. */
export async function looseSearch(db, user, query, { types = null, limit = 30, offset = 0 } = {}) {
  const words = searchTerms(query), entries = new Map()
  const main = MAIN.filter(type => !types || types.includes(type))
  const spoken = !types || types.includes('video') || types.includes('video_segment')
  const found = (await Promise.all(words.flatMap(word => spellings(word).flatMap(pattern => [[main, 4], [spoken ? ['video_segment'] : [], 2]].map(async ([kinds, pages]) =>
    kinds.length ? (await hitsFor(db, pattern, kinds, pages)).map(hit => ({ hit, word })) : []))))).flat()
  const videos = await videosOf(db, user, found.filter(({ hit }) => hit.type === 'video_segment').map(({ hit }) => hit))
  for (const { hit, word } of found) {
    const video = hit.type === 'video_segment' && videos.get(hit.id)
    const own = video ? { type: 'video', id: video, title: hit.title, created_at: hit.created_at } : hit, key = `${own.type}:${own.id}`
    const entry = entries.get(key) || entries.set(key, { hit: own, words: new Set(), spoken: null }).get(key)
    if (video) entry.spoken ||= hit.snippet
    else entry.hit = hit
    entry.words.add(word)
  }
  const inTitle = entry => words.filter(word => spellings(word).some(part => new RegExp(part.replace(/_/g, '.'), 'i').test(entry.hit.title || ''))).length
  const ranked = [...entries.values()].map(entry => ({ ...entry, score: entry.words.size * 10 + inTitle(entry) }))
    .sort((a, b) => b.score - a.score || String(b.hit.created_at || '').localeCompare(String(a.hit.created_at || '')))
  const page = ranked.slice(offset, offset + limit)
  const own = await ownIds(db, user, page.map(entry => entry.hit))
  return {
    total: ranked.length, has_more: ranked.length > offset + limit, offset, limit,
    results: page.map(({ hit, words: matched, spoken: said }) => ({ ...hit, ...(said && { spoken: said }), mine: own.has(hit.id),
      matched_words: [...matched], match: matched.size === words.length ? 'alle Wörter' : 'nur ein Teil der Wörter' })),
  }
}
async function ownIds(db, user, hits) {
  const tables = { video: 'kv_videos', video_segment: 'kv_video_segments', link: 'kv_links', photo: 'kv_photos', note: 'kv_notes' }
  const found = await Promise.all(Object.entries(tables).map(async ([type, table]) => {
    const ids = hits.filter(hit => hit.type === type).map(hit => hit.id)
    return ids.length ? (await db.from(table).select('id').eq('user_id', user).in('id', ids)).data || [] : []
  }))
  return new Set(found.flat().map(row => row.id))
}

const FULL = 200000
/** One entry with all its pages, for tools that ask only once. Returns null when it is not visible. */
export async function wholeEntry(db, type, id) {
  const read = async from => {
    const { data, error } = await db.rpc('kv_mcp_get', { p_type: type, p_id: id, p_segment_offset: from })
    if (error) throw Error('Read failed')
    return data
  }
  const item = await read(0)
  if (!item) return null
  const spoken = [...(item.transcript_segments || [])]
  for (let more = item.transcript_has_more; more && spoken.length < 5000;) {
    const next = await read(spoken.length)
    if (!next?.transcript_segments?.length) break
    spoken.push(...next.transcript_segments)
    more = next.transcript_has_more
  }
  const text = [item.description, item.summary, item.main_text, item.content, item.text, item.ocr_text, item.notes, spoken.map(part => part.text).join('\n')].filter(Boolean).join('\n\n')
  return {
    title: item.title || item.video_title || item.filename || String(item.content || '').split('\n')[0] || 'Ohne Titel', url: item.url || item.video_url || null, saved: item.created_at,
    text: text.length > FULL ? `${text.slice(0, FULL)}\n\n[Gekürzt. Der Rest steht in get_knowledge_item.]` : text,
  }
}

function readText(value, needed) {
  if (value === undefined || value === null || value === '') { if (needed) throw Error('Invalid text'); return '' }
  if (typeof value !== 'string' || value.length > NOTE_MAX) throw Error('Invalid text')
  const text = value.replace(/\0/g, '').trim()
  if (needed && !text) throw Error('Invalid text')
  return text
}
function readUrl(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (text.length > 2000 || !/^https?:\/\/[^\s<>"]+$/i.test(text) || !publicUrl(text)) throw Error('Invalid url')
  return text
}
/** So that everyone sees later which words came from an assistant. */
const signed = text => `${text}\n— Aus dem KI-Chat, ${new Date().toLocaleDateString('de-CH', { timeZone: 'Europe/Zurich', day: 'numeric', month: 'numeric', year: 'numeric' })}`

/** Adds text below the existing notes. If someone writes at the same moment, their text stays and this tries again. */
async function append(db, user, type, id, text) {
  const table = type === 'video' ? 'kv_videos' : 'kv_links'
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: row, error } = await db.from(table).select('id,notes').eq('id', id).eq('user_id', user).maybeSingle()
    if (error) throw Error('Write failed')
    if (!row) return false
    const change = db.from(table).update({ notes: row.notes ? `${row.notes}\n\n${signed(text)}` : signed(text) }).eq('id', id).eq('user_id', user)
    // The condition travels in the address, so of long notes only the end is compared.
    const same = row.notes === null ? change.is('notes', null) : row.notes.length <= 1000 ? change.eq('notes', row.notes)
      : change.like('notes', `%${row.notes.slice(-500).replace(/[\\%_]/g, '\\$&')}`)
    const { data, error: refused } = await same.select('id')
    if (refused) throw Error('Write failed')
    if (data.length) return true
  }
  throw Error('Write failed')
}
export async function saveLink(db, user, args) {
  const url = readUrl(args.url), note = readText(args.note, false)
  const made = await addLink(db, user, url)
  if (made.failed) throw Error('Write failed')
  const { type, id } = made.entry || made.existing
  let noted = false
  // The link is saved already; a failing note must not look like a failed link.
  if (note) try { noted = await append(db, user, type, id, note) } catch { /* told below */ }
  return { saved: !!made.entry, already_there: !!made.existing, type, id, url, ...(note && { note_added: noted }),
    detail: `${made.entry ? 'Gemerkt.' : 'Das war schon gemerkt.'}${note && !noted ? ' Die Notiz konnte nicht gespeichert werden.' : ''}` }
}
export async function addNote(db, user, args) {
  const text = readText(args.text, true)
  if (args.id !== undefined || args.type !== undefined) {
    if (!['link', 'video'].includes(args.type) || typeof args.id !== 'string' || !UUID.test(args.id)) throw Error('Invalid item')
    const done = await append(db, user, args.type, args.id, text)
    return done ? { saved: true, type: args.type, id: args.id, detail: 'Notiz ergänzt.' }
      : { saved: false, detail: 'Dieser Eintrag gehört nicht zum eigenen Wissen. Ohne type und id entsteht eine eigene Notiz.' }
  }
  const { data, error } = await db.from('kv_notes').insert({ user_id: user, content: signed(text), created_at: new Date().toISOString() }).select('id').single()
  if (error) throw Error('Write failed')
  return { saved: true, type: 'note', id: data.id, detail: 'Notiz gespeichert.' }
}
/** Opens the app with the words filled in; nothing is stored until the person taps «Merken». */
export function entryLink(app, args) {
  const url = args.url === undefined || args.url === '' ? '' : readUrl(args.url), text = readText(args.text, false)
  if ((!url && !text) || text.length > 1500) throw Error('Invalid text')
  const words = [url, text].filter(Boolean).join('\n')
  return `${app}#merken=${encodeURIComponent(words).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`
}
