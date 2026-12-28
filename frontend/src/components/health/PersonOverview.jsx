import { useState } from 'react'
import { family, localDay } from '../../lib/family'
import { eventStart } from '../../lib/calendar'
import { bodySpots, daysSince, endedPeriod, entryDay, isOpenCase } from '../../lib/healthOverview'
import BodyMap from './BodyMap'
import EntryCard, { kindLabel, when } from './EntryCard'

const distance = days => (days === 0 ? 'heute' : days === 1 ? 'gestern' : days === -1 ? 'morgen' : days > 0 ? `vor ${days} Tagen` : `in ${-days} Tagen`)
const filters = [['all', 'Alles'], ['symptom', 'Beschwerden'], ['care', 'Arzt und Klinik'], ['document', 'Dokumente']]
const inFilter = (row, filter) => filter === 'all' || (filter === 'care' ? ['visit', 'hospital', 'examination', 'prescription', 'case'].includes(row.kind)
  : filter === 'symptom' ? ['symptom', 'note'].includes(row.kind) : row.kind === filter)
const month = row => new Date(`${entryDay(row)}T12:00`).toLocaleDateString('de-CH', { month: 'long', year: 'numeric' })

function Task({ row, health }) {
  const day = entryDay(row)
  return <label className="flex min-h-[44px] items-center gap-3 py-2">
    <input type="checkbox" className="h-5 w-5 shrink-0" checked={false} disabled={health.busy || !health.canEdit(row)}
      onChange={() => health.run(() => family.update(row.id, { details: { ...row.details, done: true, done_at: new Date().toISOString() } }))} />
    <span className="min-w-0 flex-1"><strong className="block break-words font-medium">{row.title}</strong>
      {row.details?.notes && <span className="block text-sm text-muted">{row.details.notes}</span>}</span>
    <span className={`shrink-0 text-sm ${day < localDay() ? 'text-red-600' : 'text-muted'}`}>{distance(daysSince(day))}</span>
  </label>
}

function Upcoming({ view, person, intakeEvents, health }) {
  const [title, setTitle] = useState(''), [day, setDay] = useState(localDay())
  const [all, setAll] = useState(false)
  const shown = all ? view.upcoming : view.upcoming.slice(0, 4)
  return <section className="hub-card" aria-labelledby="upcoming-heading">
    <h2 id="upcoming-heading" className="mb-1 text-lg font-semibold">Was steht an?</h2>
    {!view.tasks.length && !view.upcoming.length && !intakeEvents.length && <p className="py-2 text-sm text-muted">Nichts eingetragen.</p>}
    {view.tasks.map(row => <Task key={row.id} row={row} health={health} />)}
    {intakeEvents.map(event => <label key={event.row.id + event.slot} className="flex min-h-[44px] items-center gap-3 py-2">
      <input type="checkbox" className="h-5 w-5 shrink-0" disabled={health.busy} checked={event.taken} onChange={() => health.toggleDose(event)} />
      <span className="min-w-0 flex-1"><strong className="block font-medium">{event.row.title}</strong>
        <span className="block text-sm text-muted">{event.row.details?.dosage}</span></span>
      <span className="text-sm text-muted">{event.slot} Uhr</span>
    </label>)}
    {shown.map(row => <div key={row.id} className="flex items-start gap-3 border-t border-line py-3 first-of-type:border-0">
      <span className="min-w-0 flex-1"><strong className="block break-words font-medium">{row.title}</strong>
        <span className="block text-sm text-muted">{when(row)}</span></span>
      <span className="shrink-0 text-sm font-medium text-blue-600">{distance(daysSince(entryDay(row)))}</span>
    </div>)}
    {view.upcoming.length > 4 && <button type="button" className="min-h-[44px] text-sm text-blue-600" onClick={() => setAll(!all)}>{all ? 'Weniger' : `Alle ${view.upcoming.length} anzeigen`}</button>}
    <details className="mt-2 border-t border-line pt-2">
      <summary className="flex min-h-[44px] cursor-pointer items-center text-sm text-blue-600">+ Aufgabe</summary>
      <form className="space-y-2" onSubmit={e => {
        e.preventDefault()
        health.run(async () => {
          await family.createForPerson({ person_id: person.id, kind: 'reminder', title: title.trim(), occurred_at: eventStart(day, ''), details: { notes: '', all_day: true, todo: true } })
          setTitle('')
        })
      }}>
        <label className="hub-label">Was ist zu tun?<input className="hub-input" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label className="hub-label">Bis wann<input className="hub-input" type="date" required value={day} onChange={e => setDay(e.target.value)} /></label>
        <button className="hub-button" disabled={health.busy || !title.trim()}>Aufgabe speichern</button>
      </form>
    </details>
  </section>
}

function CaseCard({ entry, person, health }) {
  const { row, items } = entry
  const [open, setOpen] = useState(false)
  const closed = !isOpenCase(row)
  const ownFiles = person.profile_owner_id === health.userId
  async function attach(event) {
    const input = event.target, files = [...input.files]
    if (!files.length) return
    await health.run(() => family.uploadDocument(files, { person_id: person.id, title: `${row.title}: ${files[0].name}`.slice(0, 200), details: { category: 'Arztbericht', case_id: row.id, body_region: row.details?.body_region || null } }))
    input.value = ''
  }
  const setStatus = status => health.run(() => family.update(row.id, { details: { ...row.details, status } }))
  return <article className="border-b border-line py-3 last:border-0">
    <button type="button" className="flex w-full items-start gap-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span className="min-w-0 flex-1">
        <strong className="block break-words">{row.title}</strong>
        <span className="block text-sm text-muted">{[[row.details?.body_region, row.details?.side].filter(Boolean).join(' '), when(row), closed ? 'abgeschlossen' : null].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="shrink-0 rounded-full bg-elevated px-2.5 py-1 text-xs font-medium">{items.length} {items.length === 1 ? 'Eintrag' : 'Einträge'}</span>
    </button>
    {open && <div className="mt-3 space-y-3">
      {row.details?.notes && <p className="whitespace-pre-wrap break-words text-sm">{row.details.notes}</p>}
      {items.length > 0 && <div className="border-l-2 border-line pl-4">{items.map(item => <EntryCard key={item.id} row={item} health={health} showCase={false} />)}</div>}
      <div className="flex flex-wrap items-center gap-3">
        {ownFiles && <label className="hub-button cursor-pointer text-sm">Fotos oder PDF anhängen
          <input type="file" multiple className="sr-only" accept="application/pdf,image/jpeg,image/png,image/webp" disabled={health.busy} onChange={attach} />
        </label>}
        {health.canEdit(row) && <button type="button" className="min-h-[44px] text-sm text-blue-600" disabled={health.busy}
          onClick={() => setStatus(closed ? 'active' : 'closed')}>{closed ? 'Wieder öffnen' : 'Ist abgeschlossen'}</button>}
      </div>
      <details><summary className="cursor-pointer py-2 text-sm text-muted">Vorfall bearbeiten</summary><EntryCard row={row} health={health} /></details>
    </div>}
  </article>
}

export default function PersonOverview({ person, isSelf, rows, view, intakeEvents, health }) {
  const [spot, setSpot] = useState(null)
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(8)
  const spots = bodySpots(rows)
  const chosen = spots.find(s => s.key === spot)
  const current = chosen ? view.current.filter(r => chosen.rows.includes(r)) : view.current
  const openCases = view.cases.filter(c => isOpenCase(c.row) && (!chosen || chosen.rows.includes(c.row)))
  const history = view.timeline.filter(r => inFilter(r, filter))
  const age = view.latest ? daysSince(entryDay(view.latest)) : null
  const medications = rows.filter(r => r.kind === 'medication')
  const heading = isSelf ? 'So geht es dir' : `So geht es ${person.name}`

  return <>
    <section className="hub-card space-y-4" aria-labelledby="state-heading">
      <h2 id="state-heading" className="text-lg font-semibold">{heading}</h2>
      {view.latest ? <div>
        <p className="text-xs text-muted">Letzter Eintrag {distance(age)} · {kindLabel(view.latest)}</p>
        <p className="break-words text-base font-semibold">{view.latest.title}</p>
        {view.latest.details?.notes && <p className="whitespace-pre-wrap break-words text-sm">{view.latest.details.notes}</p>}
        {age > 7 && <p className="mt-1 text-sm text-muted">Seither wurde nichts mehr eingetragen.</p>}
      </div> : <p className="text-sm text-muted">Noch nichts eingetragen.</p>}
      {(view.current.length > 0 || openCases.length > 0 || chosen) && <div className="flex gap-4 border-t border-line pt-4">
        <BodyMap spots={spots} selected={chosen?.key} onSelect={setSpot} />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-muted">{chosen ? `${chosen.region}${chosen.side ? ` ${chosen.side}` : ''}` : 'Aktuell'}</h3>
          <ul>
            {current.map(row => <li key={row.id} className="flex items-start gap-2 border-b border-line py-2 last:border-0">
              <span className="min-w-0 flex-1"><strong className="block break-words font-medium">{row.title}</strong>
                <span className="block text-sm text-muted">{daysSince(entryDay(row)) === 0 ? 'seit heute' : `seit ${daysSince(entryDay(row))} ${daysSince(entryDay(row)) === 1 ? 'Tag' : 'Tagen'}`}{row.intensity !== null ? ` · ${row.intensity}/10` : ''}</span></span>
              {health.canEdit(row) && <button type="button" className="min-h-[44px] shrink-0 px-2 text-sm text-blue-600" disabled={health.busy}
                aria-label={`${row.title} ist vorbei`} onClick={() => health.run(() => family.update(row.id, { details: endedPeriod(row) }))}>Vorbei</button>}
            </li>)}
            {openCases.map(({ row }) => <li key={row.id} className="py-2"><strong className="block break-words font-medium">{row.title}</strong>
              <span className="block text-sm text-muted">seit {when(row)}</span></li>)}
          </ul>
          {chosen && <button type="button" className="min-h-[44px] text-sm text-blue-600" onClick={() => setSpot(null)}>Alles zeigen</button>}
        </div>
      </div>}
    </section>

    <Upcoming view={view} person={person} intakeEvents={intakeEvents} health={health} />

    {medications.length > 0 && <details className="hub-card">
      <summary className="cursor-pointer text-lg font-semibold">Medikamente verwalten</summary>
      {medications.map(row => <EntryCard key={row.id} row={row} health={health} />)}
    </details>}

    {view.cases.length > 0 && <section className="hub-card" aria-labelledby="cases-heading">
      <h2 id="cases-heading" className="text-lg font-semibold">Was gehört zusammen?</h2>
      {view.cases.map(entry => <CaseCard key={entry.row.id} entry={entry} person={person} health={health} />)}
    </section>}

    {view.timeline.length > 0 && <section className="hub-card" aria-labelledby="history-heading">
      <h2 id="history-heading" className="mb-3 text-lg font-semibold">Was war wann?</h2>
      <div className="-mx-1 mb-2 flex gap-2 overflow-x-auto px-1 pb-1">
        {filters.map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => { setFilter(id); setLimit(8) }}
          className={`min-h-[40px] shrink-0 rounded-full border px-4 text-sm font-medium ${filter === id ? 'border-blue-600 bg-blue-600 text-white' : 'border-line bg-elevated'}`}>{label}</button>)}
      </div>
      {history.slice(0, limit).map((row, i) => <div key={row.id}>
        {(i === 0 || month(row) !== month(history[i - 1])) && <h3 className="pt-3 text-sm font-semibold text-blue-600">{month(row)}</h3>}
        <EntryCard row={row} health={health} />
      </div>)}
      {!history.length && <p className="py-2 text-sm text-muted">Hier ist noch nichts eingetragen.</p>}
      {history.length > limit && <button type="button" className="min-h-[44px] w-full text-sm text-blue-600" onClick={() => setLimit(limit + 20)}>Mehr anzeigen ({history.length - limit})</button>}
    </section>}
  </>
}
