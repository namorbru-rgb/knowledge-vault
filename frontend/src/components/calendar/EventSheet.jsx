import { useEffect, useRef, useState } from 'react'
import { family, kinds } from '../../lib/family'
import { dayKey, eventStart } from '../../lib/calendar'
import HubIcon from '../HubIcon'
import EventCapture from './EventCapture'

const eventKinds = { reminder: 'Termin', visit: 'Arztbesuch', examination: 'Untersuchung' }

function initial(row, day, personId) {
  if (!row) return { title: '', place: '', day, time: '', until: '', kind: 'reminder', personId, shared: false }
  const at = new Date(row.occurred_at), allDay = row.details?.all_day
  return { title: row.title, place: row.details?.place || '', day: dayKey(at), time: allDay ? '' : at.toTimeString().slice(0, 5),
    until: allDay ? '' : row.details?.end_time || '', kind: row.kind, personId: row.person_id, shared: false }
}

// Blatt zum Anlegen und Ändern. onDone(tag, ids, hinweis) schliesst es und zeigt den Tag.
export default function EventSheet({ row, day, persons, userId, others, onClose, onDone }) {
  const self = persons.find(p => p.profile_owner_id === userId && p.fh_kind === 'self')?.id || persons[0]?.id
  const [form, setForm] = useState(() => initial(row, day, self))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const dayField = useRef(null)
  const set = patch => setForm(old => ({ ...old, ...patch }))
  const mine = persons.find(p => p.id === form.personId)?.profile_owner_id === userId

  useEffect(() => {
    const key = event => event.key === 'Escape' && onClose()
    document.addEventListener('keydown', key)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = '' }
  }, [onClose])

  // Trägt verstandene Termine ein. Fehlt der Tag, kommt der erste ins Formular. Liefert, wie viele offen sind.
  async function saveEvents(events, said, reply) {
    const ready = events.filter(e => e.day), open = events.filter(e => !e.day), ids = []
    setError('')
    try {
      for (const e of ready) {
        ids.push(await family.createForPerson({
          person_id: e.person_id, kind: e.kind, title: e.title, occurred_at: eventStart(e.day, e.time),
          details: { notes: e.notes, all_day: !e.time, ...(e.end_time && { end_time: e.end_time }), ...(said && { said }) },
        }))
      }
    } catch (failed) {
      // Alles oder nichts: sonst entstehen beim zweiten Versuch doppelte Termine.
      await Promise.allSettled(ids.map(id => family.remove({ id, kind: 'reminder' })))
      throw failed
    }
    if (ids.length) await onDone(ready[0].day, ids, reply, open.length > 0)
    if (open.length) {
      const [e] = open
      set({ title: e.title, time: e.time || '', until: e.end_time || '', kind: e.kind, personId: e.person_id, place: '' })
      setError(`An welchem Tag ist «${e.title}»? Wähle ihn unten und speichere.`)
      dayField.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
    return open.length
  }
  async function act(work) {
    setBusy(true); setError(''); setNote('')
    try { await work() } catch (failed) { setError(failed.message || 'Das hat nicht geklappt.') } finally { setBusy(false) }
  }
  const save = event => {
    event.preventDefault()
    if (form.until && form.until <= form.time) return setError('Das Ende muss nach dem Beginn liegen.')
    act(async () => {
      const occurred_at = eventStart(form.day, form.time), title = form.title.trim()
      const details = { ...(row?.details || { notes: '' }), all_day: !form.time, place: form.place.trim(), end_time: form.time ? form.until : '' }
      if (!details.place) delete details.place
      if (!details.end_time) delete details.end_time
      if (row) {
        await family.update(row.id, { title, kind: form.kind, occurred_at, details })
        return onDone(form.day, [], 'Termin geändert.')
      }
      const id = await family.createForPerson({ person_id: form.personId, kind: form.kind, title, occurred_at, details })
      let hint = ''
      if (form.shared && mine) {
        try { await shareAll(id) } catch { hint = 'Der Termin ist gespeichert, konnte aber nicht für alle freigegeben werden.' }
      }
      await onDone(form.day, [id], hint)
    })
  }
  const shareAll = id => Promise.all(others.map(other => family.share(id, other, 'read')))

  return <div className="sheet-back" onClick={onClose}>
    <section className="sheet" role="dialog" aria-modal="true" aria-label={row ? 'Termin ändern' : 'Neuer Termin'} onClick={event => event.stopPropagation()}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold">{row ? 'Termin ändern' : 'Neuer Termin'}</h2>
        <button type="button" className="icon-button -mr-2" onClick={onClose} aria-label="Schliessen"><HubIcon name="close" /></button>
      </div>
      {!row && <>
        <EventCapture persons={persons} personId={self} onEvents={saveEvents} />
        <p className="my-4 text-sm text-muted">Oder ausfüllen:</p>
      </>}
      {error && <p role="alert" className="hub-feedback-error mb-3">{error}</p>}
      {note && <p role="status" className="hub-feedback-success mb-3">{note}</p>}
      <form onSubmit={save} className="space-y-3">
        <label className="hub-label">Was?<input className="hub-input !text-base" required maxLength={200} value={form.title} onChange={e => set({ title: e.target.value })} placeholder="z. B. Elternabend" /></label>
        <label className="hub-label">Ort (optional)<input className="hub-input !text-base" maxLength={200} value={form.place} onChange={e => set({ place: e.target.value })} /></label>
        <label className="hub-label">Tag<input ref={dayField} className="hub-input !text-base" type="date" required value={form.day} onChange={e => set({ day: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="hub-label min-w-0">Beginn (optional)<input className="hub-input !text-base" type="time" value={form.time} onChange={e => set({ time: e.target.value, ...(!e.target.value && { until: '' }) })} /></label>
          <label className="hub-label min-w-0">Ende (optional)<input className="hub-input !text-base" type="time" disabled={!form.time} value={form.until} onChange={e => set({ until: e.target.value })} /></label>
          <label className="hub-label min-w-0">Art<select className="hub-input !text-base" value={form.kind} onChange={e => set({ kind: e.target.value })}>
            {Object.entries(eventKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            {!eventKinds[form.kind] && <option value={form.kind}>{kinds[form.kind]}</option>}
          </select></label>
          {!row && <label className="hub-label min-w-0">Für wen?<select className="hub-input !text-base" value={form.personId} onChange={e => set({ personId: e.target.value })}>{persons.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        </div>
        {!row && mine && others.length > 0 && <label className="flex min-h-[44px] items-center gap-3 text-sm"><input type="checkbox" checked={form.shared} onChange={e => set({ shared: e.target.checked })} />Für die ganze Familie sichtbar</label>}
        <button className="hub-button w-full" disabled={busy || !form.title.trim() || !form.personId}>{busy ? 'Speichere…' : 'Termin speichern'}</button>
      </form>
      {row && <div className="mt-2 flex flex-wrap justify-between gap-x-5">
        {others.length > 0 && <button type="button" className="min-h-[44px] text-sm text-blue-600" disabled={busy}
          onClick={() => act(async () => { await shareAll(row.id); setNote('Der Termin ist für die Familie sichtbar.') })}>Für die Familie sichtbar machen</button>}
        <button type="button" className="min-h-[44px] text-sm text-red-600" disabled={busy}
          onClick={() => window.confirm(`«${row.title}» wirklich löschen?`) && act(async () => { await family.remove(row); await onDone(form.day, [], 'Termin gelöscht.') })}>Termin löschen</button>
      </div>}
    </section>
  </div>
}
