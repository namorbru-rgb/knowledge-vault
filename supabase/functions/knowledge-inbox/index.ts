// Wissen: saves links from the iPhone share sheet and fetches lasting previews.
//   sweep    cron secret      – next entries without a picture, or the given ids
//   illustrate cron secret   – draw a picture for the given entries that have none of their own
//   translate cron secret    – put the given foreign-language entries into German
//   speech   cron secret      – put the transcripts of the given videos into German
//   heard, transcript  personal session – search and read what is said in the visible videos
//   handover cron secret     – the same as move and takeback, for `from`
//   move, takeback    personal session – hand an own entry to a family member, and undo that
//   preview  personal session – the caller's own, just saved entries
//   GET      sharing key      – add one link from the iPhone share sheet (write-only key)
import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { capture } from './capture.mjs'
import { claimed, density, drawPicture, isPlain, pictureTitle } from './illustrate.mjs'
import { move, takeBack } from './move.mjs'
import { fetchPreview, isFacebook, isPost } from './preview.mjs'
import { heardIn, ownersFor, searchWords, speechMayBeForeign, translateSpeech, withOriginal, wordPattern } from './speech.mjs'
import { mayBeForeign, translate, translateOnce } from './translate.mjs'

const base = Deno.env.get('SUPABASE_URL')!
const service = createClient(base, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const origins = new Set(['https://namorbru-rgb.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173'])
const aiKey = (Deno.env.get('ORCHESTER_OPENROUTER_KEY') || Deno.env.get('OPENROUTER_API_KEY') || '').trim()
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const validIds = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.length > 0 && ids.length <= 8 && ids.every(id => typeof id === 'string' && uuid.test(id))
type Entry = { type: string; id: string; user_id: string; url: string }

/** What the link service saved as a title when it only saw a sign-in page. */
const PLACEHOLDER = /^(x|facebook|instagram|bei facebook anmelden|log in(to)? facebook)$/i

async function sha256(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
}
async function keep(entry: Entry, picture: { bytes: Uint8Array; type: string }) {
  const target = `${entry.user_id}/${entry.type}/${entry.id}`
  const { error } = await service.storage.from('kv-previews').upload(target, picture.bytes, { contentType: picture.type, upsert: true, cacheControl: '31536000' })
  return error ? null : target
}
async function complete(entry: Entry) {
  const found = await fetchPreview(entry.url)
  const row = (await readRows([entry.id])).find(one => one.video === (entry.type === 'video'))
  let picture: { bytes: Uint8Array; type: string } | null = found.picture
  if (row && (!picture || looksEmpty(row, picture.bytes))) {
    const { data } = await service.storage.from('kv-media').download(drawnPath(row))
    if (data) picture = { bytes: new Uint8Array(await data.arrayBuffer()), type: data.type }
    else runLater(drawNew(titled(row, found.title)).then(async made => {
      const path = made && await keep(entry, made)
      if (path) await service.rpc('kv_preview_save', { p_type: entry.type, p_id: entry.id, p_path: path, p_title: null, p_description: null })
    }))
  }
  const path = picture ? await keep(entry, picture) : null
  if (path || found.title || found.description) {
    const { error } = await service.rpc('kv_preview_save', { p_type: entry.type, p_id: entry.id, p_path: path, p_title: found.title, p_description: found.description })
    if (error) return 'failed'
  }
  return path ? 'updated' : 'unavailable'
}
async function process(args: Record<string, unknown>) {
  const { data, error } = await service.rpc('kv_preview_claim', args)
  if (error) throw error
  return await Promise.all((data as Entry[] || []).map(async entry => ({ id: entry.id, status: await complete(entry).catch(() => 'failed') })))
}
/** Seconds until a signed Facebook/Instagram picture address expires (`oe` is hexadecimal). */
function pictureLasts(address: string | null) {
  const oe = address?.match(/[?&]oe=([0-9a-f]{8})/i)?.[1]
  return address ? (oe ? parseInt(oe, 16) - Date.now() / 1000 : 86400) : 0
}
// Until the library migration is installed there is no lasting picture store.
// Then the app gets the provider's current address for entries this person may see.
/** The person and whoever shares their Wissen with them, as long as both belong to the same family. */
async function visibleOwners(user: string) {
  const { data: shares, error } = await service.from('fh_knowledge_shares').select('owner_id').eq('recipient_id', user)
  if (error) throw error
  const others = (shares || []).map(share => share.owner_id)
  if (!others.length) return [user]
  const { data: members, error: unknown } = await service.from('fh_members').select('user_id,family_id').in('user_id', [user, ...others])
  if (unknown) throw unknown
  return ownersFor(user, others, members || [])
}
type Row = { id: string; user_id: string; url: string; title: string | null; description: string | null; summary?: string | null; created_at: string | null; thumbnail_url: string | null; video: boolean }
/** `owners` limits whose entries are read; only the server's own job leaves it out. */
async function readRows(ids: string[], owners?: string[]): Promise<Row[]> {
  const found = { videos: service.from('kv_videos').select('id,user_id,url,title,description,created_at,thumbnail_url').in('id', ids), links: service.from('kv_links').select('id,user_id,url,title,description,summary,created_at').in('id', ids) }
  const [videos, links] = await Promise.all(owners ? [found.videos.in('user_id', owners), found.links.in('user_id', owners)] : [found.videos, found.links])
  if (videos.error || links.error) throw videos.error || links.error
  return [...videos.data.map(row => ({ ...row, video: true })), ...links.data.map(row => ({ ...row, video: false, thumbnail_url: null }))]
}
// Drawn pictures lie beside the owner's photos and are only reachable through short-lived signed addresses.
const drawnPath = (row: Row) => `${row.user_id}/previews/${row.id}`
async function drawnPictures(rows: Row[], seconds: number) {
  if (!rows.length) return new Map<string, string>()
  const { data } = await service.storage.from('kv-media').createSignedUrls(rows.map(drawnPath), seconds)
  return new Map((data || []).flatMap((entry, i) => (entry.signedUrl && !entry.error ? [[rows[i].id, entry.signedUrl] as [string, string]] : [])))
}
/** Saved a moment ago: its picture is probably still being drawn. */
const isNew = (row: Row) => !!row.created_at && Date.now() - Date.parse(row.created_at) < 600_000
const titled = (row: Row, title: string | null) => ({ ...row, title: row.title && row.title !== row.url ? row.title : title })
const needsNoLookup = (row: Row) => isPost(row.url) && !!row.title && row.title !== row.url && !PLACEHOLDER.test(row.title)
/** Only a logo or a line of text on an empty background. A picture from a Facebook post is always content. */
const looksEmpty = (row: Row, bytes: Uint8Array) => !isFacebook(row.url) && isPlain(bytes)
async function draw(row: Row, how: { model?: string; options?: Record<string, unknown> } = {}) {
  const made = await drawPicture({ title: row.title, id: row.id, key: aiKey, model: how.model, options: how.options }).catch(problem => ({ failed: 0, reason: String(problem) }))
  if (!('bytes' in made)) return made
  const { error } = await service.storage.from('kv-media').upload(drawnPath(row), made.bytes, { contentType: made.type, upsert: true, cacheControl: '31536000' })
  return error ? { failed: 500, reason: 'not stored' } : made
}
/** Draws what has no picture of its own, or only a logo on an empty background. `dry` only tells. */
async function illustrate(rows: Row[], how: { dry?: boolean; force?: boolean; model?: string; options?: Record<string, unknown> } = {}) {
  const drawn = how.force ? new Map() : await drawnPictures(rows, 600)
  return await Promise.all(rows.map(async row => {
    if (drawn.has(row.id)) return { id: row.id, status: 'exists', look: drawn.get(row.id) }
    const own = needsNoLookup(row) ? null : (await fetchPreview(row.url).catch(() => null))?.picture
    if (own && !looksEmpty(row, own.bytes) && !how.force) return { id: row.id, status: 'own', density: density(own.bytes) }
    if (!pictureTitle(row.title)) return { id: row.id, status: 'untitled' }
    if (how.dry) return { id: row.id, status: own ? 'plain' : 'missing', density: own && density(own.bytes) }
    const made = await draw(row, how)
    return 'bytes' in made ? { id: row.id, status: 'drawn', cost: made.cost, size: made.bytes.length } : { id: row.id, status: 'failed', ...made }
  }))
}
/** New entries without a picture get one by themselves, at most 60 a day per person. */
async function drawNew(row: Row) {
  if (/ · Linkarchiv · /.test(row.summary || '') || !row.created_at || Date.now() - Date.parse(row.created_at) > 3 * 86400_000) return
  if (!pictureTitle(row.title)) return
  return await claimed(service.storage.from('kv-media'), row, () => draw(row))
}
async function saveTranslation(row: Row, patch: Record<string, string>) {
  if (!patch.title) return false
  // Someone may have changed the title meanwhile; then theirs stays.
  const { data, error } = await service.from(row.video ? 'kv_videos' : 'kv_links').update(patch).eq('id', row.id).eq('title', row.title).select('id')
  return !error && data.length > 0
}
const worded = (row: Row) => !!row.title && !PLACEHOLDER.test(row.title) && (row.title !== row.url || !!row.description) && mayBeForeign(row.title === row.url ? { ...row, title: '' } : row)
async function toGerman(row: Row) {
  if (!worded(row)) return
  const patch = await translateOnce(service.storage.from('kv-media'), row, () => translate(row, { key: aiKey }))
  if (patch) await saveTranslation(row, patch)
}
/** Recent entries of these people. The workers write titles some time after sharing, so this looks again. */
async function translateNew(owners: string[]) {
  const since = new Date(Date.now() - 3 * 86400_000).toISOString()
  const found = await Promise.all(['kv_videos', 'kv_links'].map(table => service.from(table).select('id').in('user_id', owners).gte('created_at', since).order('created_at', { ascending: false }).limit(40)))
  const ids = found.flatMap(result => (result.data || []).map(row => row.id))
  if (ids.length) for (const row of await readRows(ids)) if (!/ · Linkarchiv · /.test(row.summary || '')) await toGerman(row).catch(() => undefined)
}
type Line = { id: string; video_id: string; user_id: string; start_time: number; text: string }
const TRANSLATED = '%— Original (%'
/** Translates what is said in one video. `dry` only shows it. */
async function speechToGerman(video: string, how: { dry?: boolean } = {}) {
  const [{ data: about }, { data, error }] = await Promise.all([service.from('kv_videos').select('title').eq('id', video).single(),
    service.from('kv_video_segments').select('id,video_id,user_id,start_time,text').eq('video_id', video).not('text', 'like', TRANSLATED).order('start_time').order('id').limit(1000)])
  const lines = (data || []) as Line[], texts = lines.map(line => line.text)
  if (error || !about) return { id: video, status: 'failed' }
  if (!speechMayBeForeign(texts)) return { id: video, status: 'skipped' }
  let cost = 0
  const work = async () => { const made = await translateSpeech(about.title || '', texts, { key: aiKey }); if ('cost' in made) cost = made.cost as number; return made }
  const patch = how.dry ? ((await work()) as { patch?: unknown }).patch : await translateOnce(service.storage.from('kv-media'), { id: video, user_id: lines[0].user_id, title: 'speech', description: texts.join('\n') }, work)
  const made = patch as { language?: string; lines?: string[] } | null
  if (!made) return { id: video, status: 'failed' }
  if (!made.language) return { id: video, status: 'german', cost }
  if (how.dry) return { id: video, status: 'foreign', cost, ...made }
  let saved = 0
  for (let at = 0; at < lines.length; at += 20) saved += (await Promise.all(lines.slice(at, at + 20).map(async (line, i) => {
    const text = withOriginal(made.lines![at + i], made.language!, line.text)
    return !text || !(await service.from('kv_video_segments').update({ text }).eq('id', line.id).eq('text', line.text)).error
  }))).filter(Boolean).length
  return { id: video, status: saved === lines.length ? 'translated' : 'failed', cost, language: made.language }
}
/** Transcripts arrive minutes or hours after sharing; this looks for recent ones. */
async function speechNew(owners: string[]) {
  const since = new Date(Date.now() - 3 * 86400_000).toISOString()
  const { data } = await service.from('kv_video_segments').select('video_id').in('user_id', owners).gte('created_at', since).not('text', 'like', TRANSLATED).order('created_at', { ascending: false }).limit(1000)
  for (const video of [...new Set((data || []).map(row => row.video_id))].slice(0, 20)) await speechToGerman(video).catch(() => undefined)
}
/** What is said in the videos this person may see. */
async function heard(query: string, owners: string[]) {
  const words = searchWords(query)
  const found = await Promise.all(words.map(word => service.from('kv_video_segments').select('id,video_id,start_time,text').in('user_id', owners).filter('text', 'imatch', wordPattern(word)).order('start_time').limit(1000)))
  const failed = found.find(result => result.error)
  if (failed) throw failed.error
  return heardIn([...new Map(found.flatMap(result => result.data || []).map(row => [row.id, row])).values()], words)
}
async function currentPictures(ids: string[], owners?: string[]) {
  const rows = await readRows(ids, owners), drawn = await drawnPictures(rows, 7 * 86400)
  return await Promise.all(rows.map(async row => {
    if (drawn.has(row.id)) return { id: row.id, picture: drawn.get(row.id)! }
    if (pictureLasts(row.thumbnail_url) > 3600) return { id: row.id, picture: row.thumbnail_url }
    if (needsNoLookup(row)) { runLater(drawNew(row)); return { id: row.id, picture: null, soon: isNew(row) } }
    const found = await fetchPreview(row.url).catch(() => null)
    const picture = found?.picture ? found.image : null
    if (found && (!found.picture || looksEmpty(row, found.picture.bytes))) runLater(drawNew(titled(row, found.title)))
    if (found) {
      const patch: Record<string, string> = {}
      if (row.video && picture) patch.thumbnail_url = picture
      if (found.title && (!row.title || row.title === row.url || PLACEHOLDER.test(row.title))) patch.title = found.title
      if (found.description && !row.description) patch.description = found.description
      // Entries with their own title keep it and get no foreign text beside it.
      if (!row.video && !patch.title) delete patch.description
      if (Object.keys(patch).length) await service.from(row.video ? 'kv_videos' : 'kv_links').update(patch).eq('id', row.id)
    }
    return { id: row.id, picture, title: found?.title || null, soon: !picture && isNew(row) }
  }))
}
// Title, text and picture for an entry that was just shared.
async function describe(entry: { type: string; id: string; url: string }) {
  try { await process({ p_limit: 1, p_ids: [entry.id] }); return }
  catch (problem) { if ((problem as { code?: string })?.code !== 'PGRST202') throw problem }
  const found = await fetchPreview(entry.url)
  const patch: Record<string, string> = {}
  if (found.title) patch.title = found.title
  if (found.description) patch.description = found.description
  const row = (await readRows([entry.id]))[0]
  if (row && (!found.picture || looksEmpty(row, found.picture.bytes))) runLater(drawNew(titled(row, found.title)))
  if (entry.type === 'video' && found.picture && found.image) patch.thumbnail_url = found.image
  if (Object.keys(patch).length) await service.from(entry.type === 'video' ? 'kv_videos' : 'kv_links').update(patch).eq('id', entry.id).eq('title', entry.url)
}
/** Moves an entry of this person, or takes a move back. */
async function handOver(user: string, input: Record<string, unknown>) {
  const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  if (!input.receipt && !validIds([input.id, input.to])) return { body: { error: 'Invalid selection' }, status: 400 }
  const made = input.receipt ? await takeBack(service, { user, receipt: input.receipt, secret })
    : await move(service, { from: user, to: input.to as string, type: String(input.type), id: input.id as string, secret })
  return 'refused' in made ? { body: { error: 'Refused' }, status: made.refused as number } : { body: made, status: 200 }
}
function runLater(work: Promise<unknown>) {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
  if (runtime) runtime.waitUntil(work.catch(() => undefined))
}

Deno.serve(async req => {
  const origin = req.headers.get('origin') || ''
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS',
  }
  if (origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method === 'GET') {
    const say = (message: string, status: number) => new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })
    if (req.url.length > 8000) return say('Der Link ist zu lang.', 414)
    try {
      const { message, status, entry } = await capture(service, req.url)
      if (entry) runLater(describe(entry).catch(() => undefined).then(async () => { for (const row of await readRows([entry.id])) await toGerman(row) }))
      return say(message, status)
    } catch { return say('Speichern hat nicht geklappt. Bitte nochmals versuchen.', 500) }
  }
  if (req.method !== 'POST' || (origin && !origins.has(origin))) return reply({ error: 'Forbidden' }, 403)
  try {
    const raw = await req.text()
    // A receipt for a move may carry long notes.
    if (raw.length > (raw.includes('"receipt"') ? 200_000 : 20_000)) return reply({ error: 'Too large' }, 413)
    const input = JSON.parse(raw)

    if (['sweep', 'illustrate', 'translate', 'speech', 'handover'].includes(input.action)) {
      const { data: secrets, error } = await service.rpc('fh_push_runtime')
      const given = req.headers.get('x-cron-token')
      if (error || !given || !secrets?.family_hub_cron || await sha256(given) !== await sha256(secrets.family_hub_cron)) return reply({ error: 'Unauthorized' }, 401)
      if (input.action === 'handover') {
        if (!validIds([input.from])) return reply({ error: 'Invalid selection' }, 400)
        const { body, status } = await handOver(input.from, input)
        return reply(body, status)
      }
      if (input.action === 'illustrate') {
        if (!validIds(input.ids)) return reply({ error: 'Invalid selection' }, 400)
        const results = await illustrate(await readRows(input.ids), input)
        const budget = await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${aiKey}` }, signal: AbortSignal.timeout(8000) }).then(r => r.json()).catch(() => null)
        return reply({ results, left: budget?.data?.limit_remaining ?? null, resets: budget?.data?.limit_reset ?? null })
      }
      if (input.action === 'speech') {
        if (!validIds(input.ids)) return reply({ error: 'Invalid selection' }, 400)
        return reply({ results: await Promise.all(input.ids.map((id: string) => speechToGerman(id, input).catch(() => ({ id, status: 'failed' })))) })
      }
      if (input.action === 'translate') {
        if (!validIds(input.ids)) return reply({ error: 'Invalid selection' }, 400)
        return reply({ results: await Promise.all((await readRows(input.ids)).map(async row => {
          if (!worded(row)) return { id: row.id, status: 'skipped' }
          const made = await translate(row, { key: aiKey }).catch(() => ({ failed: 0 }))
          if (!('patch' in made)) return { id: row.id, status: 'failed', ...made }
          const status = !made.patch.title ? 'german' : input.dry ? 'foreign' : await saveTranslation(row, made.patch) ? 'translated' : 'failed'
          return { id: row.id, status, cost: made.cost, title: made.patch.title, was: row.title }
        })) })
      }
      if (validIds(input.ids)) {
        try { return reply({ results: await process({ p_limit: 8, p_ids: input.ids }) }) }
        catch (problem) {
          if ((problem as { code?: string })?.code !== 'PGRST202') throw problem
          return reply({ updated: (await currentPictures(input.ids)).filter(row => row.picture).length })
        }
      }
      const results = await process({ p_limit: 8 })
      return reply({ processed: results.length, updated: results.filter(r => r.status === 'updated').length })
    }

    if (['preview', 'heard', 'transcript', 'move', 'takeback'].includes(input.action)) {
      const auth = req.headers.get('authorization') || ''
      if (!auth.startsWith('Bearer ')) return reply({ error: 'Unauthorized' }, 401)
      const { data: verified, error } = await service.auth.getUser(auth.slice(7))
      if (error || !verified.user) return reply({ error: 'Unauthorized' }, 401)
      const personal = createClient(base, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } })
      const { data: active, error: sessionError } = await personal.rpc('fh_session_active')
      if (sessionError || !active) return reply({ error: 'Session expired' }, 401)
      if (input.action === 'move' || input.action === 'takeback') {
        const { body, status } = await handOver(verified.user.id, input)
        return reply(body, status)
      }
      if (input.action !== 'heard' && !validIds(input.ids)) return reply({ error: 'Invalid selection' }, 400)
      const owners = await visibleOwners(verified.user.id)
      if (input.action === 'heard') {
        // The app asks without words when it starts; then only new entries are translated.
        if (!input.query) { runLater(translateNew(owners).then(() => speechNew(owners))); return reply({ videos: {} }) }
        return reply({ videos: await heard(String(input.query), owners) })
      }
      if (input.action === 'transcript') {
        const { data: video, error: hidden } = await service.from('kv_videos').select('id,transcript_status,transcript_error').eq('id', input.ids[0]).in('user_id', owners).maybeSingle()
        if (hidden || !video) return reply({ error: 'Not found' }, 404)
        const { data: segments, error: unread } = await service.from('kv_video_segments').select('start_time,text').eq('video_id', video.id).order('start_time').order('id').limit(1000)
        if (unread) throw unread
        return reply({ transcript_status: video.transcript_status, transcript_error: video.transcript_error, segments })
      }
      runLater(translateNew(owners))
      try { return reply({ results: await process({ p_limit: 8, p_user: verified.user.id, p_ids: input.ids }) }) }
      catch (problem) {
        if ((problem as { code?: string })?.code !== 'PGRST202') throw problem
        return reply({ results: await currentPictures(input.ids, owners) })
      }
    }
    return reply({ error: 'Unknown action' }, 400)
  } catch { return reply({ error: 'Service unavailable' }, 500) }
})
