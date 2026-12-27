import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { audioMessage, buildPrompt, MODEL, readAnswer, readFailure, readLimit, readRequest } from './chat.mjs'
import { buildCalendarPrompt, readCalendarAnswer } from './calendar.mjs'

// Gesundheits-Chat des Family Hub, bewusst getrennt vom Firmen-Atlas: keine Firmenwerkzeuge, kein Verlauf auf dem Server,
// keine Inhalte im Protokoll. Alle Datenbankzugriffe laufen mit der Anmeldung der Person, nie mit dem Dienstschlüssel.
const url = Deno.env.get('SUPABASE_URL')!
const key = (Deno.env.get('ORCHESTER_OPENROUTER_KEY') || Deno.env.get('OPENROUTER_API_KEY') || '').trim()
const origins = new Set(['https://namorbru-rgb.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173'])
const quota = new Map<string, { count: number; start: number }>()
const LIMIT = 60

async function ask(messages: unknown[], explain = false) {
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(40_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    // Nur Anbieter ohne Speicherung und ohne Training mit den Daten.
    body: JSON.stringify({ model: MODEL, max_tokens: 2500, temperature: 0, response_format: { type: 'json_object' }, provider: { data_collection: 'deny', zdr: true, allow_fallbacks: false }, messages }),
  })
  if (!response.ok) {
    const reason = await response.text().catch(() => '')
    // Den Grund nur bei der Funktionskontrolle protokollieren, er könnte sonst Eingaben enthalten.
    if (explain) console.error('family-chat check:', reason.slice(0, 300))
    return { status: response.status, output: '', ...readFailure(response.status, reason) }
  }
  return { status: 200, stage: 'answer', resets: null, output: (await response.json())?.choices?.[0]?.message?.content ?? '' }
}

// Kostenlose Abfrage, ob das Limit des Schlüssels noch etwas zulässt. Gibt nur Ja/Nein und den Zeitpunkt heraus.
let limit: { at: number; result: Promise<{ ready: boolean; resets: string | null } | null> } | null = null
async function readStatus() {
  const response = await fetch('https://openrouter.ai/api/v1/key', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8_000) }).catch(() => null)
  if (!response?.ok) { await response?.body?.cancel(); return null }
  return readLimit((await response.json())?.data)
}

// Funktionskontrolle mit einem erfundenen Satz, höchstens einmal je Minute. Berührt keine Daten.
// Mit ?audio=1 eine künstliche Aufnahme, die einen erfundenen Vorfall berichtigt.
const SAMPLE = 'https://raw.githubusercontent.com/namorbru-rgb/knowledge-vault/main/tests/fixtures/chat-voice.wav'
const checks = new Map<string, { at: number; result: Promise<Record<string, unknown>> }>()
async function voiceTest() {
  const context = { persons: [{ id: 't', name: 'Test' }], person: 'Test', personId: 't', cases: [{ id: 'c', title: 'Handbruch', person_id: 't' }], entries: [], today: '2026-01-10' }
  const started = Date.now()
  const sample = await fetch(SAMPLE, { signal: AbortSignal.timeout(8_000) }).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null)
  if (!sample) return { ok: false, stage: 'sample' }
  const data = btoa(Array.from(new Uint8Array(sample), byte => String.fromCharCode(byte)).join(''))
  const { status, output, stage } = await ask([{ role: 'system', content: buildPrompt(context) }, audioMessage(data)], true)
    .catch(() => ({ status: 0, output: '', stage: 'provider_0' }))
  const answer = status === 200 ? readAnswer(output, context) : null
  return { ok: answer?.create.length === 0 && answer.change[0]?.side === 'links', stage, ms: Date.now() - started, answer }
}
async function selfTest() {
  if (!key) return { ok: false, stage: 'key' }
  const context = { persons: [{ id: 't', name: 'Test' }], person: 'Test', personId: 't', cases: [], entries: [], today: '2026-01-10' }
  const started = Date.now()
  const { status, output, stage } = await ask([{ role: 'system', content: buildPrompt(context) }, { role: 'user', content: 'Seit gestern Spannen im Rücken, der Unterrücken schmerzt ein bisschen und kein Fieber.' }], true)
    .catch(() => ({ status: 0, output: '', stage: 'provider_0' }))
  const answer = status === 200 ? readAnswer(output, context) : null
  return { ok: answer?.create.length === 2, stage, ms: Date.now() - started, answer }
}
// Mit ?calendar=1 ein erfundener Terminsatz.
async function calendarTest() {
  const context = { persons: [{ id: 't', name: 'Test' }], person: 'Test', personId: 't', today: '2026-01-10' }
  const started = Date.now()
  const { status, output, stage } = await ask([{ role: 'system', content: buildCalendarPrompt(context) }, { role: 'user', content: 'Zahnarzt am Dienstag um 14 Uhr und am Freitag halb acht Elternabend' }], true)
    .catch(() => ({ status: 0, output: '', stage: 'provider_0' }))
  const answer = status === 200 ? readCalendarAnswer(output, context) : null
  return { ok: answer?.events.map(e => `${e.day} ${e.time}`).join() === '2026-01-13 14:00,2026-01-16 19:30', stage, ms: Date.now() - started, answer }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || ''
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS' }
  if (origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method === 'GET' && new URL(req.url).searchParams.has('status')) {
    if (!limit || Date.now() - limit.at > 30_000) limit = { at: Date.now(), result: readStatus() }
    return reply((await limit.result) ?? { ready: null, resets: null })
  }
  if (req.method === 'GET') {
    const wanted = new URL(req.url).searchParams, kind = wanted.has('audio') ? 'audio' : wanted.has('calendar') ? 'calendar' : 'text'
    if (Date.now() - (checks.get(kind)?.at ?? 0) > 60_000) checks.set(kind, { at: Date.now(), result: kind === 'audio' ? voiceTest() : kind === 'calendar' ? calendarTest() : selfTest() })
    const result = await checks.get(kind)!.result
    return reply(result, result.ok ? 200 : 503)
  }
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)
  let stage = 'request'
  try {
    const bearer = req.headers.get('authorization') || '', apikey = req.headers.get('apikey') || ''
    if (!bearer.startsWith('Bearer ') || !apikey) return reply({ error: 'Personal session required' }, 401)
    const db = createClient(url, apikey, { global: { headers: { Authorization: bearer } }, auth: { persistSession: false, autoRefreshToken: false } })
    stage = 'session'
    const { data: { user } } = await db.auth.getUser(bearer.slice(7))
    if (!user) return reply({ error: 'Personal session required' }, 401)
    const [live, members, profiles] = await Promise.all([
      db.rpc('fh_session_active'), db.from('fh_members').select('user_id').eq('user_id', user.id).limit(1), db.rpc('fh_selectable_profiles'),
    ])
    if (!live.data) return reply({ error: 'Session revoked' }, 401)
    if (!members.data?.length || !profiles.data?.length) return reply({ error: 'Family members only' }, 403)

    stage = 'input'
    if (Number(req.headers.get('content-length') || 0) > 5_000_000) return reply({ error: 'Request too large' }, 413)
    const body = await req.json().catch(() => null)
    const input = readRequest(body)
    // Der Kalender nutzt denselben Weg mit eigenem Auftrag. Gesundheitsangaben gehen dabei nicht mit.
    const calendar = body?.mode === 'calendar'
    if (!input) return reply({ error: 'Message required' }, 400)
    const persons = profiles.data as Array<{ id: string; name: string }>
    const person = persons.find(p => p.id === input.personId)
    if (!person) return reply({ error: 'Unknown profile' }, 400)
    if (!key) return reply({ error: 'Chat unavailable', stage: 'key' }, 503)

    const now = Date.now()
    for (const [id, value] of quota) if (now - value.start > 3600_000) quota.delete(id)
    const used = quota.get(user.id) || { count: 0, start: now }
    if (used.count >= LIMIT) return reply({ error: 'Try later' }, 429)
    used.count++; quota.set(user.id, used)

    stage = 'context'
    // Das Modell erhält nur Namen und Titel offener Vorfälle, keine früheren Einträge.
    const { data: rows } = calendar ? { data: [] } : await db.from('fh_resources').select('id,title,person_id,details').eq('kind', 'case').in('person_id', persons.map(p => p.id)).order('occurred_at', { ascending: false }).limit(30)
    const cases = (rows || []).filter(r => r.details?.status !== 'closed')
    const today = input.today || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date())
    const context = { persons, person: person.name, personId: person.id, cases, entries: input.entries, today }
    const messages: Array<Record<string, unknown>> = [{ role: 'system', content: calendar ? buildCalendarPrompt(context) : buildPrompt(context) }, ...input.messages]
    if (input.audio) messages.push(audioMessage(input.audio))

    stage = 'provider'
    const result = await ask(messages)
    if (result.status !== 200) {
      console.error('family-chat:', result.stage)
      return reply({ error: 'Request failed', stage: result.stage, resets: result.resets }, 502)
    }
    stage = 'answer'
    const answer = calendar ? readCalendarAnswer(result.output, context) : readAnswer(result.output, context)
    if (!answer) throw new Error(stage)
    return reply(answer)
  } catch {
    // Nur die Stufe, nie den Inhalt.
    console.error('family-chat:', stage)
    return reply({ error: 'Request failed', stage }, 502)
  }
})
