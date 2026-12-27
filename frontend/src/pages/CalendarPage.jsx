import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { family, kinds, localDay } from '../lib/family'
import { calendarEntries, companyEntries, dayKey, eventStart, inOrder, monthDays } from '../lib/calendar'
import EventCapture from '../components/calendar/EventCapture'

const weekdays = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const eventKinds = { reminder: 'Termin', visit: 'Arztbesuch', examination: 'Untersuchung' }
const typeLabel = type => (type === 'company' ? 'KAMA-net' : type === 'expiry' ? 'Ablaufdatum' : type === 'reminder' ? 'Termin' : kinds[type])
const longDay = key => new Date(`${key}T12:00`).toLocaleDateString('de-CH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export default function CalendarPage() {
  const now = new Date()
  const [cursor, setCursor] = useState({ year: now.getFullYear(), month: now.getMonth() })
  const [selected, setSelected] = useState(localDay())
  const [rows, setRows] = useState([])
  const [persons, setPersons] = useState([])
  const [members, setMembers] = useState([])
  const [userId, setUserId] = useState('')
  const [personId, setPersonId] = useState('')
  const [title, setTitle] = useState('')
  const [time, setTime] = useState('')
  const [type, setType] = useState('reminder')
  const [shared, setShared] = useState(false)
  const [editing, setEditing] = useState(null) // der Termin, der gerade geändert wird
  const [captured, setCaptured] = useState([]) // zuletzt gesprochene oder getippte Termine
  const [company, setCompany] = useState([])
  const [companyDown, setCompanyDown] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const form = useRef(null)

  async function load() {
    const [r, p, m, u] = await Promise.all([family.resources(), family.selectableProfiles(), family.members(), family.userId()])
    setRows(r); setPersons(p); setMembers(m); setUserId(u)
    setPersonId(old => (p.some(x => x.id === old) ? old : p.find(x => x.profile_owner_id === u && x.fh_kind === 'self')?.id || p[0]?.id || ''))
  }
  useEffect(() => {
    let alive = true
    load().catch(e => alive && setError(e.message)).finally(() => alive && setLoading(false))
    // Die Termine aus KAMA-net kommen bei jedem Öffnen frisch, auch wenn die App im Hintergrund offen war.
    const loadCompany = () => family.companyCalendar()
      .then(({ entries }) => { if (alive) { setCompany(companyEntries(entries)); setCompanyDown(false) } })
      .catch(() => alive && setCompanyDown(true))
    const back = () => { if (document.visibilityState === 'visible') loadCompany() }
    loadCompany()
    document.addEventListener('visibilitychange', back)
    return () => { alive = false; document.removeEventListener('visibilitychange', back) }
  }, [])

  const entries = useMemo(() => inOrder([...calendarEntries(rows), ...company]), [rows, company])
  const byDay = useMemo(() => entries.reduce((map, e) => map.set(e.day, [...(map.get(e.day) || []), e]), new Map()), [entries])
  const today = localDay()
  const upcoming = entries.filter(e => e.day >= today && e.day !== selected).slice(0, 5)
  const self = persons.find(p => p.profile_owner_id === userId && p.fh_kind === 'self')?.id || persons[0]?.id
  const mine = persons.find(p => p.id === personId)?.profile_owner_id === userId
  const others = [...new Set(members.filter(m => m.user_id !== userId).map(m => m.user_id))]
  const personName = row => persons.find(p => p.id === row.person_id)?.name || 'Mit dir geteilt'

  function move(step) {
    const d = new Date(cursor.year, cursor.month + step, 1)
    setCursor({ year: d.getFullYear(), month: d.getMonth() })
  }
  function pick(key) {
    const [year, month] = key.split('-').map(Number)
    setCursor({ year, month: month - 1 }); setSelected(key); setSuccess('')
  }
  function clearForm() { setTitle(''); setTime(''); setType('reminder'); setShared(false); setEditing(null) }
  const showForm = () => form.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  // Trägt verstandene Termine ein. Fehlt der Tag, kommt der erste ins Formular. Liefert, wie viele offen sind.
  async function saveEvents(events, said) {
    const ready = events.filter(e => e.day), open = events.filter(e => !e.day), ids = []
    setError(''); setSuccess('')
    try {
      for (const e of ready) {
        ids.push(await family.createForPerson({
          person_id: e.person_id, kind: e.kind, title: e.title, occurred_at: eventStart(e.day, e.time),
          details: { notes: e.notes, all_day: !e.time, ...(e.end_time && { end_time: e.end_time }), ...(said && { said }) },
        }))
      }
    } catch (e) {
      // Alles oder nichts: sonst entstehen beim zweiten Versuch doppelte Termine.
      await Promise.allSettled(ids.map(id => family.remove({ id, kind: 'reminder' })))
      throw e
    }
    setCaptured(ids)
    if (ids.length) { await load(); pick(ready[0].day) }
    if (open.length) {
      clearForm(); setTitle(open[0].title); setTime(open[0].time || ''); setType(open[0].kind); setPersonId(open[0].person_id)
      setError(`An welchem Tag ist «${open[0].title}»? Wähle ihn im Formular und speichere.`)
      showForm()
    }
    return open.length
  }
  function edit(row) {
    const at = new Date(row.occurred_at)
    setEditing(row); setTitle(row.title); setType(row.kind); setSelected(dayKey(at)); setError(''); setSuccess('')
    setTime(row.details?.all_day ? '' : at.toTimeString().slice(0, 5))
    showForm()
  }
  async function shareAll(row) {
    setBusy(true); setError(''); setSuccess('')
    try { await Promise.all(others.map(other => family.share(row.id, other, 'read'))); setSuccess(`«${row.title}» ist für die Familie sichtbar.`) }
    catch { setError('Der Termin konnte nicht für alle freigegeben werden.') } finally { setBusy(false) }
  }
  async function save(event) {
    event.preventDefault()
    setBusy(true); setError(''); setSuccess('')
    try {
      if (editing) {
        const details = { ...editing.details, all_day: !time }
        if (!time || details.end_time <= time) delete details.end_time
        await family.update(editing.id, { title: title.trim(), kind: type, occurred_at: eventStart(selected, time), details })
        clearForm(); await load(); setSuccess('Termin geändert.')
        return
      }
      const id = await family.createForPerson({
        person_id: personId, kind: type, title: title.trim(), occurred_at: eventStart(selected, time),
        details: { notes: '', all_day: !time },
      })
      let notShared = false
      if (shared && mine) {
        try { await Promise.all(others.map(other => family.share(id, other, 'read'))) } catch { notShared = true }
      }
      clearForm()
      await load()
      if (notShared) setError('Der Termin ist gespeichert, konnte aber nicht für alle freigegeben werden.')
      else setSuccess('Termin gespeichert.')
    } catch (e) { setError(e.message || 'Speichern fehlgeschlagen.') } finally { setBusy(false) }
  }
  async function undo(row) {
    setBusy(true); setError(''); setSuccess('')
    try { await family.remove(row); if (editing?.id === row.id) clearForm(); await load() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  async function remove(row) {
    if (!window.confirm(`«${row.title}» wirklich löschen?`)) return
    setBusy(true); setError(''); setSuccess('')
    try { await family.remove(row); if (editing?.id === row.id) clearForm(); await load() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const line = (entry, withDay) => <li key={entry.id} className="flex items-start gap-3 border-b border-line last:border-0 py-3">
    <span className="w-14 shrink-0 text-sm text-muted">{entry.time || (entry.type === 'expiry' ? '' : 'Ganztags')}{entry.until && <small className="block">bis {entry.until}</small>}</span>
    <span className="flex-1 min-w-0">
      {withDay ? <button type="button" className="font-semibold text-left break-words" onClick={() => pick(entry.day)}>{entry.title}</button>
        : <strong className="break-words">{entry.title}</strong>}
      <small className="block text-muted">{withDay && `${longDay(entry.day)} · `}{[typeLabel(entry.type), entry.row ? personName(entry.row) : entry.owner].filter(Boolean).join(' · ')}</small>
      {entry.place && <small className="block break-words text-muted">{entry.place}</small>}
    </span>
    {!withDay && entry.type !== 'expiry' && entry.row?.owner_id === userId && <span className="flex shrink-0 flex-col items-end">
      <button type="button" disabled={busy} className="text-xs text-blue-600 py-1" aria-label={`${entry.title} ändern`} onClick={() => edit(entry.row)}>Ändern</button>
      <button type="button" disabled={busy} className="text-xs text-red-600 py-1" aria-label={`${entry.title} löschen`} onClick={() => remove(entry.row)}>Löschen</button>
    </span>}
  </li>

  if (loading) return <div className="hub-page"><h1 className="text-2xl font-bold">Kalender</h1><p className="text-muted">Lade Termine…</p></div>
  return <div className="hub-page space-y-5">
    <header>
      <h1 className="text-2xl font-bold">Kalender</h1>
      <p className="text-muted mt-1">Termine, Arztbesuche und ablaufende Dokumente an einem Ort.</p>
    </header>
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}
    {success && <p role="status" className="hub-feedback-success">{success}</p>}

    {persons.length > 0 && <EventCapture persons={persons} personId={self} onEvents={saveEvents}>
      {captured.map(id => rows.find(r => r.id === id)).filter(Boolean).map(row => <div key={row.id} className="rounded-xl border border-line bg-app p-3">
        <strong className="block break-words">✓ {row.title}</strong>
        <span className="block text-sm text-muted">{longDay(dayKey(row.occurred_at))}{row.details?.all_day ? '' : `, ${new Date(row.occurred_at).toTimeString().slice(0, 5)} Uhr`} · {personName(row)}</span>
        <span className="flex flex-wrap gap-x-5">
          <button type="button" className="min-h-[44px] text-sm text-blue-600" disabled={busy} aria-label={`${row.title} rückgängig machen`} onClick={() => undo(row)}>Rückgängig</button>
          <button type="button" className="min-h-[44px] text-sm text-blue-600" disabled={busy} onClick={() => edit(row)}>Ändern</button>
          {others.length > 0 && row.owner_id === userId && <button type="button" className="min-h-[44px] text-sm text-blue-600" disabled={busy} onClick={() => shareAll(row)}>Für die Familie sichtbar machen</button>}
        </span>
      </div>)}
    </EventCapture>}

    <section className="hub-card space-y-3" aria-label="Monatsansicht">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="hub-secondary-button" aria-label="Vorheriger Monat" onClick={() => move(-1)}>‹</button>
        <h2 className="font-semibold text-lg" aria-live="polite">{new Date(cursor.year, cursor.month, 1).toLocaleDateString('de-CH', { month: 'long', year: 'numeric' })}</h2>
        <button type="button" className="hub-secondary-button" aria-label="Nächster Monat" onClick={() => move(1)}>›</button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {weekdays.map(d => <span key={d} className="text-xs text-muted py-1">{d}</span>)}
        {monthDays(cursor.year, cursor.month).map(day => {
          const count = byDay.get(day.key)?.length || 0
          return <button type="button" key={day.key} onClick={() => pick(day.key)} aria-pressed={selected === day.key}
            aria-current={day.key === today ? 'date' : undefined}
            aria-label={`${longDay(day.key)}${count ? `, ${count} ${count === 1 ? 'Eintrag' : 'Einträge'}` : ''}`}
            className={`h-11 rounded-lg text-sm flex flex-col items-center justify-center ${selected === day.key ? 'bg-blue-600 text-white' : day.key === today ? 'border border-blue-600 text-fg' : day.inMonth ? 'text-fg hover:bg-elevated' : 'text-muted opacity-60'}`}>
            {day.number}
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${count ? (selected === day.key ? 'bg-white' : 'bg-blue-600') : ''}`} />
          </button>
        })}
      </div>
      {selected !== today && <button type="button" className="text-sm text-blue-600 py-1" onClick={() => pick(dayKey(new Date()))}>Zu heute</button>}
    </section>

    <section className="hub-card" aria-labelledby="calendar-day">
      <h2 id="calendar-day" className="font-semibold">{longDay(selected)}</h2>
      {byDay.has(selected) ? <ul>{byDay.get(selected).map(e => line(e, false))}</ul> : <p className="text-sm text-muted mt-2">Keine Einträge an diesem Tag.</p>}
      {companyDown && <p className="text-sm text-muted mt-2">Die Termine aus KAMA-net sind gerade nicht erreichbar.</p>}
    </section>

    {persons.length ? <form ref={form} onSubmit={save} className="hub-card space-y-3">
      <h2 className="font-semibold">{editing ? 'Termin ändern' : 'Termin von Hand eintragen'}</h2>
      <label className="hub-label">Was?<input className="hub-input" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="z. B. Elternabend" /></label>
      <label className="hub-label">Tag<input className="hub-input" type="date" required value={selected} onChange={e => e.target.value && pick(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="hub-label">Uhrzeit (optional)<input className="hub-input" type="time" value={time} onChange={e => setTime(e.target.value)} /></label>
        <label className="hub-label">Art<select className="hub-input" value={type} onChange={e => setType(e.target.value)}>
          {Object.entries(eventKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          {!eventKinds[type] && <option value={type}>{kinds[type]}</option>}
        </select></label>
      </div>
      {!editing && <label className="hub-label">Für wen?<select className="hub-input" value={personId} onChange={e => setPersonId(e.target.value)}>{persons.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
      {!editing && mine && others.length > 0 && <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={shared} onChange={e => setShared(e.target.checked)} />Für die ganze Familie sichtbar</label>}
      <button className="hub-button w-full sm:w-auto" disabled={busy || !title.trim() || !personId}>{busy ? 'Speichere…' : 'Termin speichern'}</button>
      {editing && <button type="button" className="hub-secondary-button ml-3" onClick={clearForm}>Abbrechen</button>}
    </form> : <Link to="/family" className="hub-button inline-block">Zuerst ein Profil einrichten</Link>}

    {upcoming.length > 0 && <section className="hub-card" aria-labelledby="calendar-next">
      <h2 id="calendar-next" className="font-semibold">Als Nächstes</h2>
      <ul>{upcoming.map(e => line(e, true))}</ul>
    </section>}
  </div>
}
