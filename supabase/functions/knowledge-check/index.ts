// Wissen: fact check of saved links and videos (rules in check.mjs).
//   levels  personal session – bars of all visible entries; checks new ones in the background
//   detail  personal session – claims, verdicts and sources of one visible entry
//   check   personal session – check one visible entry now
//   next    nightly run      – the next unchecked entry as a ready question (key in x-fact-check-key)
//   save    nightly run      – its answer; `release` gives an entry back, with `failed` for a day's pause
//   bulk    cron secret      – check the given entries (`dry` only tells, `force` checks again)
import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { check, due, FOLDER, judgeNight, LEVELS, material, NIGHT_SCHEMA, nightPrompt, ownersFor, readPost, states, xPostId } from './check.mjs'

const base = Deno.env.get('SUPABASE_URL')!
const service = createClient(base, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const store = service.storage.from('kv-media')
const key = (Deno.env.get('ORCHESTER_OPENROUTER_KEY') || Deno.env.get('OPENROUTER_API_KEY') || '').trim()
const origins = new Set(['https://namorbru-rgb.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173'])
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** Checks a day that people and new entries may start together; `bulk` does not count. */
const DAILY = 60, STARTS = 'fact-check-starts'
/** Holds a file since the nightly run saved its first result. From then on it takes the new entries too, without the paid search. */
const NIGHT = 'fact-check-night'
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
const pathOf = (id: string, state: string) => `${FOLDER}/${id}.${state}`
async function keep(id: string, result: { level: string; [more: string]: unknown }) {
  const { error } = await store.upload(pathOf(id, result.level), file({ ...result, checked_at: new Date().toISOString() }), how(true))
  if (error) throw error
  await store.remove(['run', 'failed', ...LEVELS].filter(state => state !== result.level).map(state => pathOf(id, state)))
}
/** Checks one entry and keeps the result. The claim comes first, so nothing is paid twice. */
async function run(row: Row, before?: State) {
  const path = (state: string) => pathOf(row.id, state)
  if (before?.state === 'run') await store.remove([path('run')])
  if ((await store.upload(path('run'), file({}), how(false))).error) return { id: row.id, status: 'busy' }
  try {
    const { content, heard, titleOnly } = await contentOf(row)
    const result = await check(content, { key })
    await keep(row.id, { ...result, heard, titleOnly })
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
/** Title and transcript had time to arrive. */
const settled = (row: { created_at: string; transcript_status?: string }, video: boolean) => {
  const age = Date.now() - Date.parse(row.created_at)
  return age > 300_000 && (!video || ['done', 'error'].includes(row.transcript_status || '') || age > 6 * 3600_000)
}
/** The newest unchecked entry, claimed for the nightly run. Entries without readable text are settled here. */
async function nextEntry(owners: string[]) {
  const all = await known(), open: { id: string; created_at: string }[] = []
  for (const [table, columns] of [['kv_videos', 'id,created_at,transcript_status'], ['kv_links', 'id,created_at']]) for (let from = 0; ; from += 1000) {
    const { data, error } = await service.from(table).select(columns).in('user_id', owners).order('id').range(from, from + 999)
    if (error) throw error
    const rows = data as unknown as { id: string; created_at: string; transcript_status?: string }[]
    open.push(...rows.filter(row => due(all.get(row.id)) && settled(row, table === 'kv_videos')))
    if (rows.length < 1000) break
  }
  open.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
  for (const { id } of open.slice(0, 25)) {
    const [row] = await read([id], owners)
    if (!row) continue
    if (all.has(id)) await store.remove([pathOf(id, 'run'), pathOf(id, 'failed')])
    if ((await store.upload(pathOf(id, 'run'), file({}), how(false))).error) continue
    const { content } = await contentOf(row)
    if (content) return { id, prompt: nightPrompt(content), schema: NIGHT_SCHEMA, open: open.length }
    await keep(id, { level: 'unread', claims: [], fazit: '' })
  }
  return { id: null, open: open.length }
}
async function night(user: string, input: { action: string; id?: unknown; answer?: unknown; opened?: unknown; failed?: unknown }) {
  const owners = await visibleOwners(user)
  if (input.action === 'next') return { body: await nextEntry(owners) }
  if (typeof input.id !== 'string' || !uuid.test(input.id)) return { status: 400, body: { error: 'Invalid selection' } }
  const [row] = await read([input.id], owners)
  // Only an entry that was handed out takes an answer.
  if (!row || (await known()).get(row.id)?.state !== 'run') return { status: 409, body: { error: 'Not claimed' } }
  if (input.action === 'save') {
    const result = await judgeNight(input.answer, input.opened)
    if (result) {
      const { heard, titleOnly } = await contentOf(row)
      await keep(row.id, { ...result, heard, titleOnly, by: 'night' })
      await store.upload(`${NIGHT}/on`, file({}), how(true))
      return { body: { level: result.level } }
    }
  }
  if (input.action === 'save' || input.failed === true) await store.upload(pathOf(row.id, 'failed'), file({}), how(true))
  await store.remove([pathOf(row.id, 'run')])
  return { body: { level: null } }
}
/** New entries with the paid search, until the nightly run has taken over. */
async function checkNew(owners: string[], all: Map<string, State>) {
  const { data: taken, error } = await store.list(NIGHT, { limit: 1 })
  if (error || taken.length) return
  const since = new Date(Date.now() - 3 * 86400_000).toISOString()
  const found = await Promise.all(['kv_videos', 'kv_links'].map(table => service.from(table).select('id').in('user_id', owners).gte('created_at', since).order('created_at', { ascending: false }).limit(500)))
  const open = found.flatMap(result => (result.data || []).map(row => row.id)).filter(id => due(all.get(id))).slice(0, 200)
  if (!open.length) return
  const ready = (await read(open, owners)).filter(row => settled(row, row.video))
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
    const nightKey = req.headers.get('x-fact-check-key')
    if (raw.length > (nightKey ? 40_000 : 5000)) return reply({ error: 'Too large' }, 413)
    const input = JSON.parse(raw)
    if (nightKey) {
      // Kept as `check:<SHA-256>`: no other door of the hub knows this key, and it opens nothing but this.
      const { data: holder, error } = await service.from('kv_api_keys').select('user_id').eq('key_hash', `check:${await sha256(nightKey)}`).maybeSingle()
      if (error) throw error
      if (!holder) return reply({ error: 'Unauthorized' }, 401)
      if (!['next', 'save', 'release'].includes(input.action)) return reply({ error: 'Unknown action' }, 400)
      const { body, status } = await night(holder.user_id, input) as { body: unknown; status?: number }
      return reply(body, status)
    }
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
