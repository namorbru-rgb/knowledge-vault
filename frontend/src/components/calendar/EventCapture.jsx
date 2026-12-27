import { useEffect, useRef, useState } from 'react'
import { family, localDay } from '../../lib/family'
import { parseEventSentence } from '../../lib/eventSentence'
import { canRecord, startRecording } from '../../lib/recorder'
import HubIcon from '../HubIcon'

const NO_MIC = 'Nutze das Mikrofon deiner Tastatur oder tippe den Termin.'

// Ein Satz genügt: sprechen oder tippen, der Termin wird sofort eingetragen und lässt sich zurücknehmen.
export default function EventCapture({ persons, personId, onEvents, children }) {
  const [text, setText] = useState('')
  const [state, setState] = useState('idle') // idle | recording | busy
  const [note, setNote] = useState(null) // { text, failed, audio }
  const recording = useRef(null), field = useRef(null)
  const busy = state === 'busy'
  useEffect(() => () => { recording.current?.cancel() }, [])

  async function understand(said, audio) {
    try {
      return await family.calendarChat({ messages: said ? [{ role: 'user', content: said }] : [], audio, personId, today: localDay() })
    } catch (error) {
      if (!said) throw error
      // Ohne KI versteht die App einfache Sätze selbst.
      const event = parseEventSentence(said, { persons })
      return { reply: '', events: [{ ...event, person_id: event.person_id || personId }] }
    }
  }
  async function send(said, audio) {
    setState('busy'); setNote(null)
    let answer
    try { answer = await understand(said, audio) } catch (error) {
      setState('idle')
      return setNote({ failed: true, audio, text: `${error.limit ? 'Das Guthaben der KI ist aufgebraucht.' : 'Die KI konnte deine Aufnahme gerade nicht anhören.'} Die Aufnahme bleibt hier, solange die Seite offen ist. ${NO_MIC}` })
    }
    const heard = said || answer.heard
    try {
      const missing = await onEvents(answer.events, heard)
      // Was nicht vollständig eingetragen wurde, bleibt als Text stehen.
      setText(missing > 1 || !answer.events.length ? heard : '')
      setNote({ text: [audio && heard && `Verstanden: «${heard}»`, answer.reply].filter(Boolean).join(' '), failed: !answer.events.length })
    } catch (error) {
      setText(heard)
      setNote({ failed: true, text: error.message || 'Speichern fehlgeschlagen. Dein Text steht noch im Feld.' })
    } finally { setState('idle') }
  }
  async function record() {
    if (state === 'recording') return finish()
    setNote(null)
    if (!canRecord()) { field.current?.focus(); return setNote({ failed: true, text: `Hier geht keine Aufnahme. ${NO_MIC}` }) }
    try {
      recording.current = await startRecording({ onLimit: finish })
      setState('recording')
    } catch { field.current?.focus(); setNote({ failed: true, text: `Das Mikrofon ist nicht freigegeben. ${NO_MIC}` }) }
  }
  async function finish() {
    const active = recording.current
    recording.current = null
    if (!active) return
    setState('busy')
    const audio = await active.stop().catch(() => null)
    if (audio) return send('', audio)
    setState('idle'); setNote({ failed: true, text: 'Ich habe nichts gehört. Bitte nochmals.' })
  }

  return <section className="hub-card space-y-3" aria-labelledby="event-capture">
    <h2 id="event-capture" className="font-semibold">Neuer Termin</h2>
    <form className="flex items-stretch gap-2" onSubmit={e => { e.preventDefault(); if (text.trim()) send(text.trim()) }}>
      <textarea ref={field} rows={2} value={text} maxLength={1500} aria-labelledby="event-capture" disabled={busy || state === 'recording'}
        className="hub-input !mt-0 min-w-0 flex-1 resize-none !text-base" placeholder="Zahnarzt am Dienstag um 14 Uhr"
        onChange={e => setText(e.target.value)} />
      {text.trim() && state !== 'recording'
        ? <button className="hub-button w-24 shrink-0 !px-0" disabled={busy}>Eintragen</button>
        : <button type="button" onClick={record} disabled={busy}
          className={`flex w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-sm font-semibold text-white disabled:opacity-50 ${state === 'recording' ? 'bg-red-600' : 'bg-blue-600'}`}>
          <HubIcon name="voice" />{state === 'recording' ? 'Fertig' : 'Sprechen'}
        </button>}
    </form>
    {busy && <p className="text-sm text-muted" aria-live="polite">Wird eingetragen …</p>}
    {state === 'recording' && <p className="text-sm font-medium text-red-600" aria-live="polite">Ich höre zu. Tippe auf Fertig, wenn du alles gesagt hast.</p>}
    {note?.text && <p role={note.failed ? 'alert' : 'status'} className={`text-sm ${note.failed ? 'text-red-600' : 'text-muted'}`}>{note.text}</p>}
    {note?.audio && <button type="button" className="min-h-[44px] text-sm text-blue-600" disabled={busy} onClick={() => send('', note.audio)}>Aufnahme nochmals senden</button>}
    {children}
  </section>
}
