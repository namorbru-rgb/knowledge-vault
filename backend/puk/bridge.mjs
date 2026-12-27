// Brücke zwischen Family Hub und Puk (OpenClaw), läuft als Dienst neben Puks Container.
// Sie holt Fragen über HTTPS ab, öffnet selbst keinen Zugang und protokolliert keine Inhalte.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const env = process.env
const RULES = {
  ask: 'Auskunft gibst du sofort. Alles, was etwas auslöst oder ändert (Nachrichten, Zahlungen, Einträge, Dateien, Server), bereitest du nur vor und lässt es dir von Roman in Telegram bestätigen, bevor du es ausführst. Eine Bestätigung im Family Hub genügt dafür nicht.',
  full: 'Es gelten dieselben Rechte und Regeln wie bei Romans Nachrichten in Telegram.',
}
export const prompt = (question, mode = 'ask') => `[Family Hub, Sprach-Assistent. Diese Nachricht stammt aus Romans angemeldetem Hub-Konto, gesprochen oder getippt.]
${RULES[mode] ?? RULES.ask}
Deine Antwort wird vorgelesen: Deutsch ohne ß, in ganzen Sätzen, so kurz wie möglich, ohne Markdown, Listen, Links oder Kennungen. Sende die Antwort nicht zusätzlich über einen anderen Kanal.

${question}`

// Liest den Antworttext aus der Ausgabe von «openclaw agent --json». Kein Rückfall auf Rohtext: der könnte Internes enthalten.
export function readAnswer(output) {
  const start = output.search(/^\s*\{/m)
  let run
  try { run = JSON.parse(output.slice(start)) } catch { return '' }
  const payloads = run?.result?.payloads ?? run?.payloads
  return (Array.isArray(payloads) ? payloads : []).filter(p => typeof p?.text === 'string' && !p.isError && !p.isReasoning).map(p => p.text.trim()).filter(Boolean).join('\n\n')
}

function askPuk(question) {
  return new Promise(resolve => {
    const child = spawn('docker', ['exec', '-i', env.PUK_CONTAINER || 'openclaw-2ai3-openclaw-1', env.PUK_BIN || '/data/.openclaw/bin/openclaw',
      'agent', '--agent', 'main', '--session-key', env.PUK_SESSION || 'agent:main:family-hub', '--message-file', '-', '--json', '--timeout', '300'], { stdio: ['pipe', 'pipe', 'ignore'], timeout: 600_000 })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', part => { if (output.length < 2_000_000) output += part })
    child.stdin.on('error', () => {})
    child.on('error', () => resolve(''))
    child.on('close', code => {
      const answer = code === 0 ? readAnswer(output) : ''
      console.log(`Antwort: ${answer ? 'ja' : 'nein'}, Ende ${code}`)
      resolve(answer)
    })
    child.stdin.end(prompt(question, env.PUK_MODE))
  })
}

async function run() {
  const key = readFileSync(env.PUK_KEY_FILE, 'utf8').trim()
  const call = async body => {
    const response = await fetch(env.PUK_HUB_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-puk-bridge': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) })
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Hub ${response.status}`) }
    return response.json()
  }
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
  console.log('Brücke läuft')
  for (let wait = 5_000; ;) {
    try {
      const { id, question } = await call({ op: 'next' })
      wait = 5_000
      if (!id) continue
      const answer = await askPuk(question)
      // Die Antwort darf bei einer kurzen Störung nicht verloren gehen.
      for (let i = 0; i < 6; i++) { try { await call({ op: 'answer', id, answer }); break } catch (error) { console.error(error.message); await pause(5_000) } }
    } catch (error) {
      console.error(error.message); await pause(wait); wait = Math.min(wait * 2, 300_000)
    }
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await run()
