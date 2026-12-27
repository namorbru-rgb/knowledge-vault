import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { readId, readMessage, readTranscript, transcribeMessages } from './puk.mjs'

// Gespräch mit Puk, der persönlichen KI eines einzelnen Kontos. Puk kann handeln, darum gilt:
// Nur Konten mit einer Zeile in fh_puk_access kommen durch, geprüft bei jeder Anfrage. Familienmitgliedschaft genügt nicht.
// Die Brücke auf dem Server holt Fragen selbst ab (kein offener Zugang dort) und weist sich mit ihrem Schlüssel aus.
const url = Deno.env.get('SUPABASE_URL')!
const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const ai = (Deno.env.get('ORCHESTER_OPENROUTER_KEY') || Deno.env.get('OPENROUTER_API_KEY') || '').trim()
const origins = new Set(['https://namorbru-rgb.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173'])
const HOLD = 25_000, HOUR = 3600_000, LIMIT = 60

const sha256 = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('')

async function transcribe(audio: string) {
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(40_000), headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ai}` },
    // Nur Anbieter ohne Speicherung und ohne Training mit den Daten.
    body: JSON.stringify({ model: 'google/gemini-3.8-flash', max_tokens: 2000, temperature: 0, response_format: { type: 'json_object' }, provider: { data_collection: 'deny', zdr: true, allow_fallbacks: false }, messages: transcribeMessages(audio) }),
  })
  if (!response.ok) { await response.body?.cancel(); return null }
  return readTranscript((await response.json())?.choices?.[0]?.message?.content ?? '')
}

// Wartet kurz auf eine neue Frage, damit die Brücke nicht ständig anfragen muss.
async function bridge(key: string, body: Record<string, unknown>, signal: AbortSignal) {
  const hash = await sha256(key)
  if (body.op === 'answer') {
    const id = readId(body.id)
    if (!id) return { status: 400, body: { error: 'Unknown message' } }
    const { data, error } = await service.rpc('fh_puk_answer', { p_hash: hash, p_id: id, p_answer: typeof body.answer === 'string' ? body.answer : '' })
    if (error) throw error
    return { status: data ? 200 : 404, body: { ok: data } }
  }
  for (const end = Date.now() + HOLD; !signal.aborted;) {
    const { data, error } = await service.rpc('fh_puk_claim', { p_hash: hash })
    if (error) throw error
    if (!data) return { status: 401, body: { error: 'Unknown bridge' } }
    if (data.id || Date.now() > end) return { status: 200, body: data }
    await new Promise(resolve => setTimeout(resolve, 1000))
  }
  return { status: 200, body: {} }
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || ''
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS' }
  if (origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)
  let stage = 'request'
  try {
    if (Number(req.headers.get('content-length') || 0) > 5_000_000) return reply({ error: 'Request too large' }, 413)
    const bridgeKey = req.headers.get('x-puk-bridge')
    if (bridgeKey) {
      stage = 'bridge'
      const result = await bridge(bridgeKey, (await req.json().catch(() => null)) || {}, req.signal)
      return reply(result.body, result.status)
    }

    stage = 'session'
    const bearer = req.headers.get('authorization') || '', apikey = req.headers.get('apikey') || ''
    if (!bearer.startsWith('Bearer ') || !apikey) return reply({ error: 'Personal session required' }, 401)
    const { data: { user } } = await service.auth.getUser(bearer.slice(7))
    if (!user) return reply({ error: 'Personal session required' }, 401)
    const db = createClient(url, apikey, { global: { headers: { Authorization: bearer } }, auth: { persistSession: false, autoRefreshToken: false } })
    const [live, member, access] = await Promise.all([
      db.rpc('fh_session_active'), db.from('fh_members').select('user_id').eq('user_id', user.id).limit(1),
      service.from('fh_puk_access').select('seen_at').eq('user_id', user.id).maybeSingle(),
    ])
    if (!live.data) return reply({ error: 'Session revoked' }, 401)
    if (access.error) throw access.error
    const body = await req.json().catch(() => null)
    const allowed = !!member.data?.length && !!access.data
    if (!allowed) return body?.op === 'state' ? reply({ allowed: false }) : reply({ error: 'Not allowed' }, 403)

    if (body?.op === 'state') {
      stage = 'state'
      const { data, error } = await service.from('fh_puk_messages').select('id,question,answer,status,created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(30)
      if (error) throw error
      return reply({ allowed: true, online: Date.now() - Date.parse(access.data!.seen_at || '1970-01-01') < 90_000, messages: data.reverse() })
    }
    if (body?.op === 'clear') {
      stage = 'clear'
      const { error } = await service.from('fh_puk_messages').delete().eq('user_id', user.id).in('status', ['done', 'failed'])
      if (error) throw error
      return reply({ ok: true })
    }
    if (body?.op !== 'send') return reply({ error: 'Unknown operation' }, 400)

    stage = 'input'
    const message = readMessage(body)
    if (!message) return reply({ error: 'Message required' }, 400)
    const recent = await service.from('fh_puk_messages').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', new Date(Date.now() - HOUR).toISOString())
    if (recent.error) throw recent.error
    if ((recent.count ?? 0) >= LIMIT) return reply({ error: 'Try later', stage: 'limit' }, 429)
    let question = message.text ?? ''
    if (message.audio) {
      stage = 'hearing'
      const heard = ai ? await transcribe(message.audio) : null
      if (heard === null) return reply({ error: 'Request failed', stage }, 502)
      if (!heard) return reply({ error: 'Nothing heard', stage: 'silence' }, 422)
      question = heard
    }
    stage = 'save'
    // Gespräche älter als 30 Tage werden nicht aufbewahrt.
    await service.from('fh_puk_messages').delete().eq('user_id', user.id).lt('created_at', new Date(Date.now() - 720 * HOUR).toISOString())
    const { error } = await service.from('fh_puk_messages').insert({ id: message.id, user_id: user.id, question })
    // Dieselbe Nachricht nochmals gesendet: nicht doppelt ausführen.
    if (error && error.code !== '23505') throw error
    return reply({ id: message.id, question })
  } catch {
    // Nur die Stufe, nie den Inhalt.
    console.error('family-puk:', stage)
    return reply({ error: 'Request failed', stage }, 502)
  }
})
