import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { family, kinds, localDay } from '../lib/family'
import { calendarEntries, companyEntries, dayKey, entryColor, inOrder, monthWeeks } from '../lib/calendar'
import EventSheet from '../components/calendar/EventSheet'
import HubIcon from '../components/HubIcon'

const weekdays = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const typeLabel = type => (type === 'company' ? 'KAMA-net' : type === 'expiry' ? 'Ablaufdatum' : type === 'reminder' ? 'Termin' : kinds[type])
const longDay = (key, options = { weekday: 'long', day: 'numeric', month: 'long' }) => new Date(`${key}T12:00`).toLocaleDateString('de-CH', options)

// Wie im iPhone-Kalender: oben der Monat, direkt darunter der gewählte Tag.
export default function CalendarPage() {
  const { newEvent, setNewEvent } = useOutletContext()
  const [selected, setSelected] = useState(localDay())
  const [rows, setRows] = useState([])
  const [persons, setPersons] = useState([])
  const [members, setMembers] = useState([])
  const [userId, setUserId] = useState('')
  const [editing, setEditing] = useState(null) // der Termin, der gerade geändert wird
  const [added, setAdded] = useState([]) // zuletzt eingetragene Termine, für «Rückgängig»
  const [company, setCompany] = useState([])
  const [companyDown, setCompanyDown] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const touch = useRef(null)

  async function load() {
    const [r, p, m, u] = await Promise.all([family.resources(), family.selectableProfiles(), family.members(), family.userId()])
    setRows(r); setPersons(p); setMembers(m); setUserId(u)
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
  const [year, month] = [Number(selected.slice(0, 4)), Number(selected.slice(5, 7)) - 1]
  const list = byDay.get(selected) || []
  const upcoming = entries.filter(e => e.day >= today && e.day > selected).slice(0, 5)
  const others = [...new Set(members.filter(m => m.user_id !== userId).map(m => m.user_id))]
  const personName = row => persons.find(p => p.id === row.person_id)?.name || 'Mit dir geteilt'
  const fresh = added.map(id => rows.find(r => r.id === id)).filter(Boolean)

  function pick(key) { setSelected(key); setNote(''); setAdded([]) }
  // Beim Blättern ist der Erste gewählt, im laufenden Monat heute.
  function move(step) {
    const first = dayKey(new Date(year, month + step, 1))
    pick(first.slice(0, 7) === today.slice(0, 7) ? today : first)
  }
  function swipe(event) {
    const from = touch.current, to = event.changedTouches[0]
    touch.current = null
    if (from && Math.abs(to.clientX - from.x) > 60 && Math.abs(to.clientY - from.y) < 40) move(to.clientX < from.x ? 1 : -1)
  }
  const close = useCallback(() => { setNewEvent(false); setEditing(null) }, [setNewEvent])
  async function done(day, ids, hint, keepOpen) {
    await load()
    setSelected(day); setAdded(ids); setNote(hint || '')
    if (!keepOpen) close()
  }
  async function undo(row) {
    setBusy(true); setError('')
    try { await family.remove(row); setNote(''); await load() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const line = (entry, withDay) => {
    const own = !withDay && entry.type !== 'expiry' && entry.row?.owner_id === userId
    const body = <>
      <span aria-hidden="true" className="w-1 shrink-0 self-stretch rounded-full" style={{ background: entryColor(entry, persons) }} />
      <span className="min-w-0 flex-1">
        <strong className="block break-words font-semibold leading-snug">{entry.title}</strong>
        {entry.place && <small className="line-clamp-2 block break-words text-[13px] text-muted">{entry.place}</small>}
        <small className="block text-xs text-muted">{[withDay && longDay(entry.day, { weekday: 'short', day: 'numeric', month: 'long' }), typeLabel(entry.type), entry.row ? personName(entry.row) : entry.owner].filter(Boolean).join(' · ')}</small>
      </span>
      <span className="shrink-0 text-right text-[15px] leading-snug tabular-nums"><span className="block">{entry.time || (entry.type === 'expiry' ? '' : 'Ganztägig')}</span>{entry.until && <span className="block text-muted">{entry.until}</span>}</span>
    </>
    const look = 'flex w-full items-start gap-3 py-2.5 text-left'
    return <li key={entry.id} className="border-b border-line last:border-0">
      {own ? <button type="button" className={look} aria-label={`${entry.title} ändern`} onClick={() => setEditing(entry.row)}>{body}</button>
        : withDay ? <button type="button" className={look} onClick={() => { pick(entry.day); window.scrollTo(0, 0) }}>{body}</button>
          : <div className={look}>{body}</div>}
    </li>
  }

  return <div className="hub-page !pt-2">
    <h1 className="sr-only">Kalender</h1>
    <section aria-label="Monatsansicht" onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }} onTouchEnd={swipe}>
      <div className="flex items-center">
        <h2 className="min-w-0 flex-1 truncate text-[21px] font-bold" aria-live="polite">{new Date(year, month, 1).toLocaleDateString('de-CH', { month: 'long', ...(`${year}` !== today.slice(0, 4) && { year: 'numeric' }) })}</h2>
        {selected !== today && <button type="button" className="min-h-[44px] px-2 text-[15px] font-semibold text-blue-600" onClick={() => pick(today)}>Heute</button>}
        <button type="button" className="icon-button" aria-label="Vorheriger Monat" onClick={() => move(-1)}><HubIcon name="back" className="h-5 w-5" /></button>
        <button type="button" className="icon-button" aria-label="Nächster Monat" onClick={() => move(1)}><HubIcon name="back" className="h-5 w-5 rotate-180" /></button>
        <button type="button" className="icon-button -mr-2 !text-blue-600" aria-label="Termin hinzufügen" onClick={() => setNewEvent(true)}><HubIcon name="plus" className="h-7 w-7" /></button>
      </div>
      <div className="grid grid-cols-7 text-center" aria-hidden="true">{weekdays.map(d => <span key={d} className="pb-1 text-xs font-medium text-muted">{d}</span>)}</div>
      {monthWeeks(year, month).map(week => <div key={week[0].key} className="grid grid-cols-7 border-t border-line">
        {week.map((day, i) => {
          if (!day.inMonth) return <span key={day.key} />
          const marks = byDay.get(day.key) || [], chosen = selected === day.key, now = day.key === today
          return <button type="button" key={day.key} onClick={() => pick(day.key)} aria-pressed={chosen} aria-current={now ? 'date' : undefined}
            aria-label={`${longDay(day.key, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${marks.length ? `, ${marks.length} ${marks.length === 1 ? 'Eintrag' : 'Einträge'}` : ''}`}
            className="flex h-[46px] flex-col items-center gap-0.5 pt-0.5">
            <span className={`grid h-[31px] w-[31px] place-items-center rounded-full text-[17px] ${chosen ? 'bg-blue-600 font-semibold text-white' : now ? 'font-bold text-red-600' : i > 4 ? 'text-muted' : 'text-fg'}`}>{day.number}</span>
            <span aria-hidden="true" className="flex h-1.5 overflow-hidden rounded-full">{marks.slice(0, 5).map(e => <span key={e.id} className="w-[7px]" style={{ background: entryColor(e, persons) }} />)}</span>
          </button>
        })}
      </div>)}
    </section>

    <section className="border-t border-line pt-2" aria-labelledby="calendar-day">
      <h2 id="calendar-day" className="text-[13px] font-semibold text-muted">{longDay(selected)}</h2>
      {error && <p role="alert" className="hub-feedback-error my-2">{error}</p>}
      {fresh.map(row => <p key={row.id} role="status" className="my-1 flex items-center gap-3 rounded-xl bg-elevated px-3 text-sm">
        <span className="min-w-0 flex-1 py-2">✓ {row.title}, {longDay(dayKey(row.occurred_at), { weekday: 'short', day: 'numeric', month: 'long' })}{row.details?.all_day ? '' : `, ${new Date(row.occurred_at).toTimeString().slice(0, 5)}`}</span>
        <button type="button" className="min-h-[44px] shrink-0 font-semibold text-blue-600" disabled={busy} aria-label={`${row.title} rückgängig machen`} onClick={() => undo(row)}>Rückgängig</button>
      </p>)}
      {note && <p role="status" className="py-1 text-sm text-muted">{note}</p>}
      {list.length ? <ul>{list.map(e => line(e, false))}</ul> : <p className="py-3 text-muted">{loading ? 'Lade Termine…' : 'Keine Termine'}</p>}
      {companyDown && <p className="py-2 text-sm text-muted">Die Termine aus KAMA-net sind gerade nicht erreichbar.</p>}
      {!loading && !persons.length && !error && <Link to="/family" className="hub-button mt-2 inline-block">Zuerst ein Profil einrichten</Link>}
    </section>

    {upcoming.length > 0 && <section className="mt-5" aria-labelledby="calendar-next">
      <h2 id="calendar-next" className="text-[13px] font-semibold text-muted">Danach</h2>
      <ul>{upcoming.map(e => line(e, true))}</ul>
    </section>}
    {(newEvent || editing) && persons.length > 0 && <EventSheet key={editing?.id || 'new'} row={editing} day={selected} persons={persons} userId={userId} others={others} onClose={close} onDone={done} />}
  </div>
}
