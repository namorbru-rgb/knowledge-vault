import { useCallback, useEffect, useRef, useState } from 'react'
import HubIcon from '../components/HubIcon'
import { puk } from '../lib/puk'
import { canRecord, pauseMic, startRecording } from '../lib/recorder'
import { canSpeak, speak, stopSpeaking, unlockVoice } from '../lib/voice'

const QUIET = 'fh_puk_quiet'
const open = message => ['waiting', 'working'].includes(message.status)

export default function VoicePage() {
  const [state, setState] = useState(null) // null | { allowed, online, messages }
  const [step, setStep] = useState('idle') // idle | recording | sending
  const [text, setText] = useState('')
  const [problem, setProblem] = useState('')
  const [quiet, setQuiet] = useState(() => localStorage.getItem(QUIET) === '1')
  const [speaking, setSpeaking] = useState(null)
  const recording = useRef(null), alive = useRef(true), field = useRef(null), end = useRef(null)
  const expected = useRef(new Set()), silent = useRef(quiet), unsent = useRef(null)

  const say = useCallback(message => { 
    setSpeaking(message.id)
    const reopen = pauseMic()
    speak(message.answer, () => { setSpeaking(now => (now === message.id ? null : now)); reopen() })
  }, [])
  const load = useCallback(async () => {
    try {
      const next = await puk.state()
      if (!alive.current) return
      setState(next)
      // Nur Antworten auf Fragen vorlesen, die hier gerade gestellt wurden.
      for (const message of next.messages || []) {
        if (open(message) || !expected.current.delete(message.id)) continue
        if (message.answer && !silent.current) say(message)
      }
    } catch (error) { if (alive.current) setState(old => { if (!old) setProblem(error.message); return old }) }
  }, [say])
  useEffect(() => {
    alive.current = true
    load()
    return () => { alive.current = false; recording.current?.cancel(); stopSpeaking() }
  }, [load])

  const messages = state?.messages || []
  const waiting = messages.some(open)
  useEffect(() => {
    if (!state?.allowed) return
    const timer = setInterval(() => { if (!document.hidden) load() }, waiting ? 1500 : 30_000)
    return () => clearInterval(timer)
  }, [waiting, state?.allowed, load])
  const last = messages.at(-1)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [last?.id, last?.status])

  async function send(message) {
    setStep('sending'); setProblem('')
    const id = crypto.randomUUID()
    try {
      expected.current.add(id)
      await puk.send({ id, ...message })
      unsent.current = null
      setText('')
      await load()
    } catch (error) {
      expected.current.delete(id)
      // Eine Aufnahme geht nicht verloren, nur weil das Netz kurz weg war.
      unsent.current = message.audio && !['silence', 'hearing'].includes(error.stage) ? message : null
      setProblem(error.message)
    } finally { setStep('idle') }
  }
  async function record() {
    stopSpeaking(); setSpeaking(null); setProblem('')
    if (!canRecord()) { field.current?.focus(); return setProblem('Hier geht keine Aufnahme. Nutze das Mikrofon deiner Tastatur.') }
    try {
      recording.current = await startRecording({ onLimit: finish })
      setStep('recording')
    } catch { setProblem('Das Mikrofon ist nicht freigegeben. Du kannst tippen oder das Mikrofon deiner Tastatur nutzen.') }
  }
  async function finish() {
    const active = recording.current
    recording.current = null
    if (!active) return
    setStep('sending')
    const audio = await active.stop().catch(() => null)
    if (audio) return send({ audio })
    setStep('idle'); setProblem('Ich habe nichts gehört. Bitte nochmals.')
  }
  function toggleVoice() {
    const next = !quiet
    silent.current = next; setQuiet(next); localStorage.setItem(QUIET, next ? '1' : '0')
    if (next) { stopSpeaking(); setSpeaking(null) }
  }
  async function clear() {
    if (!window.confirm('Den Verlauf hier löschen? Puk selbst vergisst dadurch nichts.')) return
    try { await puk.clear(); await load() } catch (error) { setProblem(error.message) }
  }

  if (!state) return <div className="hub-page space-y-4"><h1 className="text-2xl font-bold">Puk</h1>
    {problem ? <><p role="alert" className="text-red-600">{problem}</p><button className="hub-button" onClick={() => { setProblem(''); load() }}>Nochmals versuchen</button></> : <p className="text-muted">Verbinde …</p>}</div>
  if (!state.allowed) return <div className="hub-page space-y-4"><h1 className="text-2xl font-bold">Puk</h1><p className="hub-card">Puk ist für dein Konto nicht eingerichtet.</p></div>

  const busy = step === 'sending' || waiting
  return <div className="hub-page flex min-h-[calc(100dvh-9rem)] flex-col gap-4">
    <header className="flex items-center gap-3">
      <div className="min-w-0 flex-1"><h1 className="text-2xl font-bold">Puk</h1>
        <p className="text-sm text-muted"><span aria-hidden="true" className={`mr-2 inline-block h-2 w-2 rounded-full ${state.online ? 'bg-green-600' : 'bg-red-600'}`} />{state.online ? 'Bereit' : 'Gerade nicht erreichbar'}</p></div>
      {canSpeak() && <button type="button" className="min-h-[44px] rounded-full border border-line bg-elevated px-4 text-sm font-medium" aria-pressed={!quiet} onClick={toggleVoice}>{quiet ? 'Stimme aus' : 'Stimme an'}</button>}
    </header>

    <div className="flex-1 space-y-3" role="log" aria-label="Gespräch mit Puk">
      {!messages.length && <p className="py-10 text-center text-muted">Tippe auf Sprechen und frag Puk, was du wissen willst.</p>}
      {messages.map(message => <div key={message.id} className="space-y-2">
        <p className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-2xl bg-blue-600 px-4 py-2.5 text-white">{message.question}</p>
        {open(message) ? <p className="text-sm text-muted">{message.status === 'working' ? 'Puk denkt nach …' : state.online ? 'Geht an Puk …' : 'Wartet, bis Puk wieder erreichbar ist …'}</p>
          : message.answer ? <div><p className="w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-2xl bg-elevated px-4 py-2.5">{message.answer.replace(/\*\*/g, '')}</p>
            {canSpeak() && <button type="button" className="min-h-[44px] text-sm text-blue-600" onClick={() => { if (speaking === message.id) { stopSpeaking(); setSpeaking(null) } else say(message) }}>{speaking === message.id ? 'Stopp' : 'Vorlesen'}</button>}</div>
            : <p className="w-fit max-w-[88%] rounded-2xl bg-elevated px-4 py-2.5 text-red-600">Puk hat nicht geantwortet. Falls du ihm etwas aufgetragen hast, prüf zuerst, ob es schon erledigt ist.</p>}
      </div>)}
      <div ref={end} />
    </div>

    <div className="space-y-3">
      {step === 'recording' && <p className="text-sm font-medium text-red-600" aria-live="polite">Ich höre zu. Tippe auf Fertig, wenn du alles gesagt hast.</p>}
      {step === 'sending' && <p className="text-sm text-muted" aria-live="polite">Wird gesendet …</p>}
      {problem && <div role="alert" className="rounded-xl bg-elevated px-4 py-3 text-sm">{problem}
        {unsent.current && <button type="button" className="ml-2 min-h-[44px] font-semibold text-blue-600" onClick={() => { unlockVoice(); send(unsent.current) }}>Aufnahme nochmals senden</button>}</div>}
      <form className="flex items-stretch gap-2" onSubmit={event => { event.preventDefault(); if (text.trim() && !busy) { unlockVoice(); send({ text: text.trim() }) } }}>
        <textarea ref={field} rows={2} maxLength={4000} value={text} aria-label="Nachricht an Puk" placeholder="Frag Puk" disabled={step !== 'idle'}
          className="hub-input !mt-0 min-w-0 flex-1 resize-none !text-base" onChange={event => setText(event.target.value)} />
        {text.trim() && step !== 'recording'
          ? <button className="hub-button w-20 shrink-0 !px-0" disabled={busy}>Senden</button>
          : <button type="button" disabled={busy} onClick={() => { if (step === 'recording') { unlockVoice(); finish() } else record() }}
            className={`flex w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-sm font-semibold text-white disabled:opacity-50 ${step === 'recording' ? 'bg-red-600' : 'bg-blue-600'}`}>
            <HubIcon name="voice" />{step === 'recording' ? 'Fertig' : 'Sprechen'}</button>}
      </form>
      {messages.length > 0 && !waiting && <button type="button" className="min-h-[44px] text-sm text-muted" onClick={clear}>Verlauf löschen</button>}
    </div>
  </div>
}
