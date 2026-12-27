import { useEffect, useRef, useState } from 'react'
import { family, localDay } from '../../lib/family'
import { parseHealthSentence } from '../../lib/healthSentence'
import { entryChange, entryRecord } from '../../lib/healthEntry'
import { matchingCase } from '../../lib/healthOverview'
import { canRecord, startRecording } from '../../lib/recorder'
import HubIcon from '../HubIcon'
import { kindLabel, when } from './EntryCard'

const strengths = [['Leicht', 2], ['Mittel', 5], ['Stark', 8]]

// Schildern statt ausfüllen: Atlas trägt sofort ein, jeder Eintrag lässt sich zurücknehmen.
export default function HealthChat({ person, isSelf, persons, casesOf, rows, suggestions, canDelete, onPerson, reload }) {
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [state, setState] = useState('idle') // idle | recording | busy
  const recording = useRef(null), field = useRef(null), end = useRef(null)
  const busy = state === 'busy'

  useEffect(() => () => { recording.current?.cancel() }, [])
  useEffect(() => { if (messages.length) end.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [messages])
  const saved = messages.flatMap(m => m.ids || [])
  const add = message => setMessages(old => [...old, message])

  async function saveAll(personId, entries, said) {
    const ids = []
    try {
      for (const entry of entries) {
        const case_id = entry.case_id || matchingCase(casesOf(personId), entry.body_region)?.id || null
        ids.push(await family.createForPerson({ person_id: personId, ...entryRecord({ ...entry, case_id }, said) }))
      }
      return ids
    } catch (error) {
      // Alles oder nichts: sonst entstehen beim zweiten Versuch doppelte Einträge.
      await Promise.allSettled(ids.map(id => family.remove({ id, kind: 'symptom' })))
      throw error
    }
  }
  // Ohne Atlas versteht die App einfache Sätze selbst, damit nichts verloren geht.
  async function saveLocally(said) {
    const parsed = parseHealthSentence(said, { persons })
    const target = parsed.personId || person.id
    const entries = parsed.entries.length ? parsed.entries
      : [{ kind: 'note', title: said.length > 200 ? `${said.slice(0, 197)}…` : said, notes: said.length > 200 ? said : '', from_date: localDay(), time: new Date().toTimeString().slice(0, 5) }]
    const ids = await saveAll(target, entries, parsed.entries.length ? said : '')
    return { personId: target, ids, reply: 'Atlas ist gerade nicht erreichbar. Ich habe es so eingetragen:' }
  }

  async function send(said, audio) {
    setState('busy')
    const history = messages.filter(m => m.content && !m.failed).map(({ role, content }) => ({ role, content }))
    if (said) { add({ role: 'user', content: said }); setText('') }
    try {
      let result
      try {
        const answer = await family.healthChat({
          messages: said ? [...history, { role: 'user', content: said }] : history, audio, personId: person.id, today: localDay(),
          entries: saved.flatMap((id, i) => { const row = rows.find(r => r.id === id); return row ? [{ nr: i + 1, title: row.title, person: persons.find(p => p.id === row.person_id)?.name }] : [] }),
        })
        if (audio) add({ role: 'user', content: answer.heard || 'Sprachnachricht' })
        result = { ...answer, answered: true }
      } catch (error) {
        if (!said) throw new Error('Die Aufnahme liess sich gerade nicht auswerten. Tippe kurz oder nutze das Mikrofon deiner Tastatur.', { cause: error })
        result = await saveLocally(said)
      }
      if (result.answered) {
        for (const change of result.change) {
          const row = rows.find(r => r.id === saved[change.nr - 1])
          if (row) await (change.remove ? family.remove(row) : family.update(row.id, entryChange(row, change)))
        }
        result.ids = await saveAll(result.personId, result.create, said || result.heard)
      }
      if (result.personId !== person.id) onPerson(result.personId)
      await reload()
      add({ role: 'assistant', content: result.reply || 'Ist eingetragen.', ids: result.ids })
    } catch (error) {
      if (said) setText(said)
      add({ role: 'assistant', failed: true, content: error.message || 'Das hat nicht geklappt.' })
    } finally { setState('idle') }
  }
  // Ein Tipp auf eine bekannte Beschwerde braucht keine KI.
  const tap = entry => act(async () => {
    const ids = await saveAll(person.id, [{ ...entry, from_date: localDay(), ongoing: true }], '')
    add({ role: 'assistant', content: 'Ist eingetragen.', ids })
  })
  async function record() {
    if (state === 'recording') return finishRecording()
    if (!canRecord()) { field.current?.focus(); return add({ role: 'assistant', failed: true, content: 'Hier geht keine Aufnahme. Nutze das Mikrofon deiner Tastatur.' }) }
    try {
      recording.current = await startRecording({ onLimit: finishRecording })
      setState('recording')
    } catch { field.current?.focus(); add({ role: 'assistant', failed: true, content: 'Das Mikrofon ist nicht freigegeben. Du kannst tippen oder das Mikrofon deiner Tastatur nutzen.' }) }
  }
  async function finishRecording() {
    const active = recording.current
    recording.current = null
    if (!active) return
    setState('busy')
    const audio = await active.stop().catch(() => null)
    if (audio) return send('', audio)
    setState('idle'); add({ role: 'assistant', failed: true, content: 'Ich habe nichts gehört. Bitte nochmals.' })
  }
  async function act(work) {
    setState('busy')
    try { await work(); await reload() }
    catch (error) { add({ role: 'assistant', failed: true, content: error.message || 'Das hat nicht geklappt.' }) }
    finally { setState('idle') }
  }

  return <section className="hub-card space-y-4" aria-labelledby="capture-heading">
    <h2 id="capture-heading" className="text-lg font-semibold">{isSelf ? 'Wie geht es dir?' : `Wie geht es ${person.name}?`}</h2>
    {messages.length > 0 && <div className="max-h-[60vh] space-y-3 overflow-y-auto" role="log" aria-label="Gespräch mit Atlas">
      {messages.map((message, i) => <div key={i} className="space-y-2">
        <p className={`w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 ${message.role === 'user' ? 'ml-auto bg-blue-600 text-white' : message.failed ? 'bg-elevated text-red-600' : 'bg-elevated'}`}>{message.content}</p>
        {(message.ids || []).map(id => rows.find(r => r.id === id)).filter(Boolean).map(row => <div key={row.id} className="rounded-xl border border-line bg-app p-3">
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1"><strong className="block break-words">✓ {row.title}</strong>
              <span className="block text-sm text-muted">{[persons.find(p => p.id === row.person_id)?.name, kindLabel(row), when(row)].join(' · ')}</span></span>
            {canDelete(row) && <button type="button" className="min-h-[44px] shrink-0 text-sm text-blue-600" disabled={busy}
              aria-label={`${row.title} rückgängig machen`} onClick={() => act(() => family.remove(row))}>Rückgängig</button>}
          </div>
          {row.kind === 'symptom' && row.intensity === null && <div className="mt-2 flex gap-2" role="group" aria-label={`Stärke von ${row.title}`}>
            {strengths.map(([label, value]) => <button key={label} type="button" disabled={busy} className="min-h-[44px] flex-1 rounded-lg border border-line bg-surface text-sm font-medium"
              onClick={() => act(() => family.update(row.id, { intensity: value }))}>{label}</button>)}
          </div>}
        </div>)}
      </div>)}
      <div ref={end} />
    </div>}
    {busy && <p className="text-sm text-muted" aria-live="polite">Atlas trägt ein …</p>}
    {state === 'recording' && <p className="text-sm font-medium text-red-600" aria-live="polite">Ich höre zu. Tippe auf Fertig, wenn du alles gesagt hast.</p>}
    <form className="flex items-stretch gap-2" onSubmit={e => { e.preventDefault(); if (text.trim()) send(text.trim()) }}>
      <textarea ref={field} rows={2} value={text} maxLength={1500} aria-labelledby="capture-heading" disabled={busy || state === 'recording'}
        className="hub-input !mt-0 min-w-0 flex-1 resize-none !text-base" placeholder="Erzähl, was los ist"
        onChange={e => setText(e.target.value)} />
      {text.trim() && state !== 'recording'
        ? <button className="hub-button w-20 shrink-0 !px-0" disabled={busy}>Senden</button>
        : <button type="button" onClick={record} disabled={busy}
          className={`flex w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-sm font-semibold text-white disabled:opacity-50 ${state === 'recording' ? 'bg-red-600' : 'bg-blue-600'}`}>
          <HubIcon name="voice" />{state === 'recording' ? 'Fertig' : 'Sprechen'}
        </button>}
    </form>
    {!messages.length && !text && state === 'idle' && <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Häufige Beschwerden" role="group">
      {suggestions.map(entry => <button key={entry.title} type="button" className="min-h-[44px] shrink-0 rounded-full border border-line bg-elevated px-4 text-sm font-medium"
        onClick={() => tap(entry)}>{entry.title}</button>)}
    </div>}
    <p className="text-xs text-muted">Atlas versteht deine Nachricht mit einem KI-Dienst, der nichts speichert. Er ersetzt keinen Arzt.</p>
  </section>
}
