// Wissen: wertet gespeicherte Links aus (Skill «wissens-link»). Aufruf nur durch den Cron
// family-hub-insights mit dessen Geheimnis; Inhalte und Antworten werden nicht protokolliert.
import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { analyseRequest, checkRequest, isPause, MODEL, readAnalysis, readCheck, readPost, xPostId } from './insight.mjs'

const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const key = (Deno.env.get('ORCHESTER_OPENROUTER_KEY') || Deno.env.get('OPENROUTER_API_KEY') || '').trim()
type Job = { mode: 'analyse' | 'check'; type: string; id: string; url: string; post?: string; claims: { aussage: string }[] }
class Problem extends Error { constructor(public code: string, public pause = false, public cost = 0) { super(code) } }

async function sha256(text: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('')
}
async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await service.rpc(name, args)
  if (error) throw new Problem('DB_' + error.code)
  return data
}
async function ask(request: unknown) {
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(140_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: JSON.stringify(request),
  }).catch(error => { throw new Problem(error?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK') })
  const text = await response.text()
  if (!response.ok) throw new Problem('PROVIDER_' + response.status, isPause(response.status, text))
  let body
  try { body = JSON.parse(text) } catch { throw new Problem('PROVIDER_BODY') }
  if (body.error) throw new Problem('PROVIDER_' + (Number(body.error.code) || 502), isPause(Number(body.error.code), String(body.error.message)))
  const choice = body.choices?.[0], cost = Number(body.usage?.cost) || 0
  if (choice?.finish_reason === 'length') throw new Problem('TOO_LONG', false, cost)
  return { output: choice?.message?.content ?? '', annotations: choice?.message?.annotations, cost }
}
async function run(job: Job) {
  try {
    if (job.mode === 'check') {
      const { output, annotations, cost } = await ask(checkRequest(job.claims))
      const claims = readCheck(output, annotations, job.claims)
      if (!claims) throw new Problem('ANSWER', false, cost)
      await rpc('kv_insight_save_check', { p_type: job.type, p_id: job.id, p_claims: claims, p_cost: cost })
      return
    }
    const post = xPostId(job.url)
    if (post) job.post = await fetch(`https://api.fxtwitter.com/status/${post}`, { signal: AbortSignal.timeout(10_000) }).then(r => (r.ok ? r.json() : null)).then(readPost).catch(() => '')
    const request = analyseRequest(job)
    if (!request) { await rpc('kv_insight_save', { p_type: job.type, p_id: job.id, p_result: null, p_transcript: null, p_model: null, p_cost: 0 }); return }
    const { output, cost } = await ask(request)
    const read = readAnalysis(output)
    if (!read) throw new Problem('ANSWER', false, cost)
    await rpc('kv_insight_save', { p_type: job.type, p_id: job.id, p_result: read.result, p_transcript: read.transcript, p_model: MODEL, p_cost: cost })
  } catch (error) {
    const problem = error instanceof Problem ? error : new Problem('UNKNOWN')
    await rpc('kv_insight_fail', { p_type: job.type, p_id: job.id, p_mode: job.mode, p_code: problem.code, p_pause: problem.pause, p_cost: problem.cost }).catch(() => undefined)
  }
}

Deno.serve(async req => {
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  if (req.method !== 'POST') return reply({ error: 'Not allowed' }, 405)
  try {
    const { data: secrets, error } = await service.rpc('fh_push_runtime')
    const given = req.headers.get('x-cron-token')
    if (error || !given || !secrets?.family_hub_cron || await sha256(given) !== await sha256(secrets.family_hub_cron)) return reply({ error: 'Unauthorized' }, 401)
    if (!key) return reply({ error: 'No provider key' }, 503)
    const jobs = await rpc('kv_insight_claim', { p_limit: 3 }) as Job[]
    const work = Promise.all(jobs.map(run))
    const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime
    if (runtime) runtime.waitUntil(work); else await work
    return reply({ started: jobs.length })
  } catch { return reply({ error: 'Service unavailable' }, 500) }
})
