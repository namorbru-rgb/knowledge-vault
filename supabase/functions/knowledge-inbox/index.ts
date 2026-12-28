// Wissen: saves links from the iPhone share sheet and fetches lasting previews.
//   sweep    cron secret      – next entries without a picture, or the given ids
//   preview  personal session – the caller's own, just saved entries
//   GET      sharing key      – add one link from the iPhone share sheet (write-only key)
import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { capture } from './capture.mjs'
import { fetchPreview } from './preview.mjs'

const base = Deno.env.get('SUPABASE_URL')!
const service = createClient(base, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const origins = new Set(['https://namorbru-rgb.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173'])
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const validIds = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.length > 0 && ids.length <= 8 && ids.every(id => typeof id === 'string' && uuid.test(id))
type Entry = { type: string; id: string; user_id: string; url: string }

/** What the link service saved as a title when it only saw a sign-in page. */
const PLACEHOLDER = /^(x|facebook|instagram|bei facebook anmelden|log in(to)? facebook)$/i

async function sha256(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
}
async function complete(entry: Entry) {
  const found = await fetchPreview(entry.url)
  let path: string | null = null
  if (found.picture) {
    const target = `${entry.user_id}/${entry.type}/${entry.id}`
    const { error } = await service.storage.from('kv-previews').upload(target, found.picture.bytes, { contentType: found.picture.type, upsert: true, cacheControl: '31536000' })
    if (!error) path = target
  }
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
async function visibleOwners(user: string) {
  const { data: shares, error } = await service.from('fh_knowledge_shares').select('owner_id').eq('recipient_id', user)
  if (error) throw error
  return [user, ...(shares || []).map(s => s.owner_id)]
}
/** `owners` limits whose entries are read; only the server's own job leaves it out. */
async function currentPictures(ids: string[], owners?: string[]) {
  const found = { videos: service.from('kv_videos').select('id,url,title,description,thumbnail_url').in('id', ids), links: service.from('kv_links').select('id,url,title,description').in('id', ids) }
  const [videos, links] = await Promise.all(owners ? [found.videos.in('user_id', owners), found.links.in('user_id', owners)] : [found.videos, found.links])
  if (videos.error || links.error) throw videos.error || links.error
  const rows = [...videos.data.map(row => ({ ...row, video: true })), ...links.data.map(row => ({ ...row, video: false, thumbnail_url: null }))]
  return await Promise.all(rows.map(async row => {
    if (pictureLasts(row.thumbnail_url) > 3600) return { id: row.id, picture: row.thumbnail_url }
    const found = await fetchPreview(row.url).catch(() => null)
    const picture = found?.picture ? found.image : null
    if (found) {
      const patch: Record<string, string> = {}
      if (row.video && picture) patch.thumbnail_url = picture
      if (found.title && (!row.title || row.title === row.url || PLACEHOLDER.test(row.title))) patch.title = found.title
      if (found.description && !row.description) patch.description = found.description
      // Entries with their own title keep it and get no foreign text beside it.
      if (!row.video && !patch.title) delete patch.description
      if (Object.keys(patch).length) await service.from(row.video ? 'kv_videos' : 'kv_links').update(patch).eq('id', row.id)
    }
    return { id: row.id, picture, title: found?.title || null }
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
  if (entry.type === 'video' && found.picture && found.image) patch.thumbnail_url = found.image
  if (Object.keys(patch).length) await service.from(entry.type === 'video' ? 'kv_videos' : 'kv_links').update(patch).eq('id', entry.id).eq('title', entry.url)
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
      if (entry) runLater(describe(entry))
      return say(message, status)
    } catch { return say('Speichern hat nicht geklappt. Bitte nochmals versuchen.', 500) }
  }
  if (req.method !== 'POST' || (origin && !origins.has(origin))) return reply({ error: 'Forbidden' }, 403)
  try {
    const raw = await req.text()
    if (raw.length > 20000) return reply({ error: 'Too large' }, 413)
    const input = JSON.parse(raw)

    if (input.action === 'sweep') {
      const { data: secrets, error } = await service.rpc('fh_push_runtime')
      const given = req.headers.get('x-cron-token')
      if (error || !given || !secrets?.family_hub_cron || await sha256(given) !== await sha256(secrets.family_hub_cron)) return reply({ error: 'Unauthorized' }, 401)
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

    if (input.action === 'preview') {
      const auth = req.headers.get('authorization') || ''
      if (!auth.startsWith('Bearer ')) return reply({ error: 'Unauthorized' }, 401)
      const { data: verified, error } = await service.auth.getUser(auth.slice(7))
      if (error || !verified.user) return reply({ error: 'Unauthorized' }, 401)
      const personal = createClient(base, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } })
      const { data: active, error: sessionError } = await personal.rpc('fh_session_active')
      if (sessionError || !active) return reply({ error: 'Session expired' }, 401)
      if (!validIds(input.ids)) return reply({ error: 'Invalid selection' }, 400)
      try { return reply({ results: await process({ p_limit: 8, p_user: verified.user.id, p_ids: input.ids }) }) }
      catch (problem) {
        if ((problem as { code?: string })?.code !== 'PGRST202') throw problem
        return reply({ results: await currentPictures(input.ids, await visibleOwners(verified.user.id)) })
      }
    }
    return reply({ error: 'Unknown action' }, 400)
  } catch { return reply({ error: 'Service unavailable' }, 500) }
})
