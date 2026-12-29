// Wissen: fact check of saved links and videos (rules in check.mjs).
//   levels  personal session – bars of all visible entries; checks new ones in the background
//   detail  personal session – claims, verdicts and sources of one visible entry
//   check   personal session – check one visible entry now
//   bulk    cron secret      – check the given entries (`dry` only tells, `force` checks again)
import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { check, due, FOLDER, LEVELS, material, ownersFor, readPost, states, xPostId } from './check.mjs'

const base = Deno.env.get('SUPABASE_URL')!
const service = createClient(base, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const store = service.storage.from('kv-media')
const key = (Deno.env.get('ORCHESTER_OPENROUTER_KEY') || Deno.env.get('OPENROUTER_API_KEY') || '').trim()
const origins = new Set(['https://namorbru-rgb.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173'])
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Checks a day that people and new entries may start together; `bulk` does not count. */
const DAILY = 60, STARTS = 'fact-check-starts'
type Row = { id: string; user_id: string; url: string; title: string | null; description: string | null; summary?: string | null; main_text?: string | null; created_at: string; transcript_status?: string; video: boolean }
type State = { state: string; at: number }

async function sha256(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
}
function runLater(work: Promise<unknown>) {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
  if (runtime) runtime.waitUntil(work.catch(() => undefined))
}
async function visibleOwners(user: string) {
  const { data: shares, error } = await service.from('fh_knowledge_shares').select('owner_id').eq('recipient_id', user)
  if (error) throw error
  const others = (shares || []).map(share => share.owner_id)
  if (!others.length) return [user]
  const { data: members, error: unknown } = await service.from('fh_members').select('user_id,family_id').in('user_id', [user, ...others])
  if (unknown) throw unknown
  return ownersFor(user, others, members || [])
}
async function known(): Promise<Map<string, State>> {
  const names = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await store.list(FOLDER, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } })
    if (error) throw error
    names.push(...data)
    if (data.length < 1000) return states(names)
  }
}
const VIDEO = 'id,user_id,url,title,description,created_at,transcript_status', LINK = 'id,user_id,url,title,description,summary,main_text,created_at'
/** `owners` limits whose entries are read; only the server's own job leaves it out. */
async function read(ids: string[], owners?: string[]): Promise<Row[]> {
  const found = await Promise.all([['kv_videos', VIDEO], ['kv_links', LINK]].map(([table, columns]) => {
    const query = service.from(table).select(columns).in('id', ids)
    return owners ? query.in('user_id', owners) : query
  }))
  const failed = found.find(result => result.error)
  if (failed) throw failed.error
  return found.flatMap((result, i) => (result.data as unknown as Row[]).map(row => ({ ...row, video: i === 0 })))
}
async function idsOf(owners: string[]) {
  const ids = new Set<string>()
  for (const table of ['kv_videos', 'kv_links']) for (let from = 0; ; from += 1000) {
    const { data, error } = await service.from(table).select('id').in('user_id', owners).order('id').range(from, from + 999)
    if (error) throw error
    data.forEach(row => ids.add(row.id))
    if (data.length < 1000) break
  }
  return ids
}
async function contentOf(row: Row) {
  let spoken = '', post = ''
  if (row.video) {
    const { data, error } = await service.from('kv_video_segments').select('text').eq('video_id', row.id).order('start_time').order('id').limit(1000)
    if (error) throw error
    spoken = data.map(line => line.text.split('\n— Original (')[0].trim()).join(' ')
  } else if (xPostId(row.url)) {
    post = await fetch(`https://api.fxtwitter.com/status/${xPostId(row.url)}`, { signal: AbortSignal.timeout(10_000) }).then(r => (r.ok ? r.json() : null)).then(readPost).catch(() => '')
  }
  const titleOnly = !spoken && !post && !row.description && !row.main_text
  return { content: material(row, { spoken, post }), heard: !row.video || !!spoken, titleOnly }
}
const file = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const how = (upsert: boolean) => ({ contentType: 'application/json', upsert })
/** Checks one entry and keeps the result. The claim comes first, so nothing is paid twice. */
async function run(row: Row, before?: State) {
  const path = (state: string) => `${FOLDER}/${row.id}.${state}`
  if (before?.state === 'run') await store.remove([path('run')])
  if ((await store.upload(path('run'), file({}), how(false))).error) return { id: row.id, status: 'busy' }
  try {
    const { content, heard, titleOnly } = await contentOf(row)
    const result = await check(content, { key })
    const { error } = await store.upload(path(result.level), file({ ...result, heard, titleOnly, checked_at: new Date().toISOString() }), how(true))
    if (error) throw error
    await store.remove(['run', 'failed', ...LEVELS].filter(state => state !== result.level).map(path))
    return { id: row.id, status: 'checked', title: row.title, ...result, heard, titleOnly }
  } catch (problem) {
    await store.upload(path('failed'), file({}), how(true))
    await store.remove([path('run')])
    return { id: row.id, status: 'failed', code: (problem as { status?: number }).status ?? 0, reason: (problem as { reason?: string }).reason }
  }
}
/** Writes the start down first and counts afterwards, so requests side by side stay within the limit. */
async function allowed(id: string) {
  await store.upload(`${STARTS}/${id}`, file({}), how(false))
  const { data, error } = await store.list(STARTS, { limit: DAILY + 1, sortBy: { column: 'created_at', order: 'desc' } })
  return !error && data.filter(entry => Date.now() - Date.parse(entry.created_at || '') < 86400_000).length <= DAILY
}
/** New entries, once their title and transcript had time to arrive. */
async function checkNew(owners: string[], all: Map<string, State>) {
  const since = new Date(Date.now() - 3 * 86400_000).toISOString()
  const found = await Promise.all(['kv_videos', 'kv_links'].map(table => service.from(table).select('id').in('user_id', owners).gte('created_at', since).order('created_at', { ascending: false }).limit(500)))
  const open = found.flatMap(result => (result.data || []).map(row => row.id)).filter(id => due(all.get(id))).slice(0, 200)
  if (!open.length) return
  const ready = (await read(open, owners)).filter(row => {
    const age = Date.now() - Date.parse(row.created_at)
    return age > 300_000 && (!row.video || ['done', 'error'].includes(row.transcript_status || '') || age > 6 * 3600_000)
  })
  await Promise.all(ready.slice(0, 4).map(async row => { if (await allowed(row.id)) await run(row, all.get(row.id)) }))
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
  if (req.method !== 'POST' || (origin && !origins.has(origin))) return reply({ error: 'Forbidden' }, 403)
  try {
    const raw = await req.text()
    if (raw.length > 5000) return reply({ error: 'Too large' }, 413)
    const input = JSON.parse(raw)
    if (input.action === 'bulk') {
      const { data: secrets, error } = await service.rpc('fh_push_runtime')
      const given = req.headers.get('x-cron-token')
      if (error || !given || !secrets?.family_hub_cron || await sha256(given) !== await sha256(secrets.family_hub_cron)) return reply({ error: 'Unauthorized' }, 401)
      if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > 8 || !input.ids.every((id: unknown) => typeof id === 'string' && uuid.test(id))) return reply({ error: 'Invalid selection' }, 400)
      const all = await known(), rows = await read(input.ids)
      return reply({ results: await Promise.all(rows.map(async row => {
        if (input.dry) return await contentOf(row).then(({ content }) => check(content, { key, options: input.options })).then(result => ({ id: row.id, title: row.title, ...result })).catch(problem => ({ id: row.id, status: 'failed', code: problem.status, reason: problem.reason }))
        return due(all.get(row.id), { force: input.force === true, asked: true }) ? await run(row, all.get(row.id)) : { id: row.id, status: 'exists' }
      })) })
    }
    if (!['levels', 'detail', 'check'].includes(input.action)) return reply({ error: 'Unknown action' }, 400)
    const auth = req.headers.get('authorization') || ''
    if (!auth.startsWith('Bearer ')) return reply({ error: 'Unauthorized' }, 401)
    const { data: verified, error } = await service.auth.getUser(auth.slice(7))
    if (error || !verified.user) return reply({ error: 'Unauthorized' }, 401)
    const personal = createClient(base, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } })
    const { data: active, error: sessionError } = await personal.rpc('fh_session_active')
    if (sessionError || !active) return reply({ error: 'Session expired' }, 401)
    const owners = await visibleOwners(verified.user.id)
    if (input.action === 'levels') {
      const [all, visible] = await Promise.all([known(), idsOf(owners)])
      runLater(checkNew(owners, all))
      return reply({ levels: Object.fromEntries([...all].filter(([id, { state }]) => LEVELS.includes(state) && visible.has(id)).map(([id, { state }]) => [id, state])) })
    }
    if (typeof input.id !== 'string' || !uuid.test(input.id)) return reply({ error: 'Invalid selection' }, 400)
    const [row] = await read([input.id], owners)
    if (!row) return reply({ error: 'Not found' }, 404)
    const all = await known(), before = all.get(row.id)
    if (input.action === 'check' && due(before, { asked: true })) {
      if (!await allowed(row.id)) return reply({ error: 'Enough for today' }, 429)
      // Goes on when the app is closed meanwhile.
      const work = run(row, before)
      runLater(work)
      const made = await Promise.race([work, new Promise<{ status: string }>(done => setTimeout(() => done({ status: 'busy' }), 100_000))])
      if (made.status === 'failed') return reply({ error: 'Check failed' }, 502)
      return reply(made.status === 'busy' ? { running: true } : { result: made })
    }
    if (!before || before.state === 'failed') return reply({ result: null })
    if (before.state === 'run') return reply(due(before) ? { result: null } : { running: true })
    const { data: kept, error: unread } = await store.download(`${FOLDER}/${row.id}.${before.state}`)
    if (unread) throw unread
    return reply({ result: JSON.parse(await kept.text()) })
  } catch { return reply({ error: 'Service unavailable' }, 500) }
})
