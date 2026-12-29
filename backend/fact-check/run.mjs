// Nachtlauf für den Fake-Check: holt offene Einträge aus Wissen, lässt sie von Codex mit einem ChatGPT-Abo im Web
// nachschlagen und gibt die Antwort zurück. Was davon zählt, entscheidet die Function knowledge-check.
// Läuft unter einem eigenen Benutzer, öffnet keinen Zugang und protokolliert weder Inhalte noch Schlüssel.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const env = process.env
export const ARGS = ['exec', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--sandbox', 'read-only', '--web-search', 'live', '--effort', 'low', '--no-subagents',
  // Nur die Websuche: Der Beitrag ist fremder Text und soll nichts auslösen können.
  ...['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'image_generation', 'view_image'].flatMap(name => ['--disable', name]), '--json']

/** Geöffnete Seiten und Fehlertexte aus den Ereignissen von «codex exec --json». */
export function readEvents(output) {
  const opened = new Set(), errors = []
  for (const line of output.split('\n')) {
    let event
    try { event = JSON.parse(line) } catch { continue }
    const { item } = event
    if (item?.type === 'web_search' && typeof item.action?.url === 'string') opened.add(item.action.url)
    if (event.type === 'error' || event.type === 'turn.failed') errors.push(event.message || event.error?.message || '')
  }
  return { opened: [...opened].slice(0, 60), errors: errors.join('\n') }
}
/** Warum der ganze Lauf aufhören muss: Abo aufgebraucht oder Anmeldung abgelaufen. */
export function stopReason(text) {
  if (/usage limit|rate limit|quota|too many requests|\b429\b/i.test(text)) return 'Abo für jetzt aufgebraucht'
  if (/not logged in|log ?in again|sign in again|unauthorized|refresh token|\b401\b/i.test(text)) return 'Anmeldung fehlt oder ist abgelaufen'
  return null
}
function askCodex({ prompt, schema }) {
  const folder = mkdtempSync(join(tmpdir(), 'fact-check-'))
  const file = name => join(folder, name)
  writeFileSync(file('schema.json'), JSON.stringify(schema))
  return new Promise(resolve => {
    const child = spawn(env.CODEX_BIN || 'codex', [...ARGS, '--output-schema', file('schema.json'), '-o', file('answer.json'), '-'],
      { cwd: folder, env: { PATH: env.PATH, HOME: env.HOME, CODEX_HOME: env.CODEX_HOME }, stdio: ['pipe', 'pipe', 'pipe'], timeout: 480_000 })
    let output = '', problems = ''
    child.stdout.setEncoding('utf8').on('data', part => { if (output.length < 20_000_000) output += part })
    child.stderr.setEncoding('utf8').on('data', part => { problems = (problems + part).slice(-5000) })
    child.stdin.on('error', () => {})
    child.on('error', () => resolve({ stop: 'Codex lässt sich nicht starten' }))
    child.on('close', code => {
      const { opened, errors } = readEvents(output)
      let answer = null
      try { if (code === 0) answer = JSON.parse(readFileSync(file('answer.json'), 'utf8')) } catch { /* bleibt leer */ }
      resolve({ answer, opened, stop: answer ? null : stopReason(`${errors}\n${problems}`) })
    })
    child.stdin.end(prompt)
  }).finally(() => rmSync(folder, { recursive: true, force: true }))
}
/** Prüft bis zu `max` Einträge nacheinander. */
export async function work({ call, ask, max, until = Infinity, log = console.log }) {
  let done = 0, failures = 0
  while (done < max && Date.now() < until) {
    const entry = await call({ action: 'next' })
    if (!entry.id) { log('Nichts mehr offen'); break }
    const { answer, opened, stop } = await ask(entry)
    if (stop) { await call({ action: 'release', id: entry.id }); log(`Halt: ${stop}`); return { done, stop } }
    const { level } = answer ? await call({ action: 'save', id: entry.id, answer, opened }) : await call({ action: 'release', id: entry.id, failed: true })
    log(`${entry.id}: ${level ?? 'misslungen'}, noch offen: ${entry.open - 1}`)
    if (level) { done++; failures = 0 } else if (++failures >= 3) { log('Halt: dreimal nacheinander misslungen'); return { done, stop: 'misslungen' } }
  }
  log(`Fertig: ${done} geprüft`)
  return { done }
}
async function main() {
  const key = readFileSync(env.FACT_CHECK_KEY_FILE, 'utf8').trim()
  const call = async body => {
    for (let attempt = 1; ; attempt++) {
      const response = await fetch(env.FACT_CHECK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-fact-check-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) }).catch(() => null)
      if (response?.ok) return response.json()
      await response?.body?.cancel()
      if (attempt >= 3 || (response && response.status < 500)) throw new Error(`Hub antwortet nicht (${response?.status ?? 'keine Verbindung'})`)
      await new Promise(resolve => setTimeout(resolve, 5_000 * attempt))
    }
  }
  const { stop } = await work({ call, ask: askCodex, max: Number(process.argv[2] || env.FACT_CHECK_MAX || 60), until: Date.now() + 4 * 3600_000 })
  // Ein aufgebrauchtes Abo ist normal, die nächste Nacht macht weiter.
  if (stop && stop !== 'Abo für jetzt aufgebraucht') process.exitCode = 1
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main().catch(error => { console.error(error.message); process.exitCode = 1 })
