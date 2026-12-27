import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import HubIcon from '../components/HubIcon'
import { family, localDay } from '../lib/family'
import { appLink, parseItemLink } from '../lib/onepassword'
import { byDeadline, categories, daysUntil, deadlineText, intervals, money, nextDeadline, parseAmount, yearlyCost } from '../lib/contracts'

const empty = { title: '', category: 'insurance', provider: '', number: '', amount: '', interval: 'yearly', deadline: '', notes: '', onepassword: '', shared: true }
const date = day => new Date(`${day}T12:00`).toLocaleDateString('de-CH')

export default function ContractsPage() {
  const [rows, setRows] = useState([])
  const [grants, setGrants] = useState([])
  const [members, setMembers] = useState([])
  const [userId, setUserId] = useState('')
  const [personId, setPersonId] = useState('')
  const [filter, setFilter] = useState('all')
  const [form, setForm] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const formRef = useRef(null)
  const today = localDay()

  async function load() {
    const [r, p, m, g, u] = await Promise.all([family.resources(), family.persons(), family.members(), family.grants(), family.userId()])
    setRows(r.filter(x => x.kind === 'contract').sort(byDeadline)); setMembers(m); setGrants(g); setUserId(u)
    setPersonId(p.find(x => x.user_id === u && x.fh_kind === 'self')?.id || '')
  }
  useEffect(() => {
    let alive = true
    load().catch(e => alive && setError(e.message)).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])
  const formOpen = !!form
  useEffect(() => { if (formOpen) formRef.current?.scrollIntoView({ block: 'start' }) }, [formOpen, form?.id])

  const others = [...new Set(members.filter(m => m.user_id !== userId).map(m => m.user_id))]
  const present = Object.keys(categories).filter(c => rows.some(r => r.details.category === c))
  const active = present.includes(filter) ? filter : 'all'
  const shown = rows.filter(r => active === 'all' || r.details.category === active)
  const yearly = yearlyCost(shown)
  const canEdit = row => row.owner_id === userId || grants.some(g => g.resource_id === row.id && g.recipient_id === userId && g.permission === 'edit')
  const set = key => event => setForm(old => ({ ...old, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value }))

  function edit(row) {
    const d = row.details
    setError(''); setSuccess('')
    setForm({ ...empty, id: row.id, own: row.owner_id === userId, title: row.title, category: d.category, provider: d.provider || '', number: d.number || '',
      amount: d.amount == null ? '' : String(d.amount), interval: d.interval, deadline: row.expires_on || '', notes: d.notes || '', onepassword: d.onepassword || '',
      shared: grants.some(g => g.resource_id === row.id) })
  }
  async function run(action, done) {
    setBusy(true); setError(''); setSuccess('')
    try { const message = await action(); await load(); setSuccess(message || done) } catch (e) { setError(e.message || 'Speichern fehlgeschlagen.') } finally { setBusy(false) }
  }
  function save(event) {
    event.preventDefault()
    run(async () => {
      const before = rows.find(r => r.id === form.id)
      const deadline = form.deadline || null
      const patch = {
        title: form.title.trim(), expires_on: deadline,
        details: { ...before?.details, category: form.category, provider: form.provider.trim(), number: form.number.trim(),
          amount: parseAmount(form.amount), interval: form.interval, notes: form.notes.trim(), onepassword: parseItemLink(form.onepassword),
          // Ursprünglicher Tag im Monat; ein neu gewähltes Datum setzt ihn neu.
          day_of_month: deadline && (before?.expires_on === deadline && before.details.day_of_month || Number(deadline.slice(8))) },
      }
      const row = before ? await family.update(before.id, patch) : await family.create({ ...patch, kind: 'contract', person_id: personId })
      // Der Eintrag ist gespeichert; ein zweites Absenden soll ihn ändern statt verdoppeln.
      setForm(old => old && { ...old, id: row.id, own: before ? old.own : true })
      if (!before || form.own) {
        const has = id => grants.some(g => g.resource_id === row.id && g.recipient_id === id)
        try {
          await Promise.all(others.filter(id => has(id) !== form.shared).map(id => (form.shared ? family.share(row.id, id, 'edit') : family.unshare(row.id, id))))
        } catch { await load(); throw new Error('Gespeichert, aber die Freigabe für die Familie hat nicht geklappt. Bitte nochmals speichern.') }
      }
      setForm(null)
    }, 'Gespeichert.')
  }
  function finish(row) {
    const next = nextDeadline(row.expires_on, row.details.interval, today, row.details.day_of_month)
    run(async () => { await family.update(row.id, { expires_on: next }) }, next ? `Erledigt. Nächste Frist: ${date(next)}.` : 'Erledigt.')
  }
  function remove(row) {
    if (window.confirm(`«${row.title}» wirklich löschen?`)) run(() => family.remove(row).then(() => {}), 'Gelöscht.')
  }

  if (loading) return <div className="hub-page"><h1 className="text-2xl font-bold">Verträge & Fristen</h1><p className="text-muted">Lade Einträge…</p></div>
  return <div className="hub-page space-y-5">
    <header>
      <h1 className="text-2xl font-bold">Verträge & Fristen</h1>
      <p className="text-muted mt-1">Versicherungen, Abos, laufende Kosten und Steuern. Fristen stehen auch im Kalender.</p>
    </header>
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}
    {success && <p role="status" className="hub-feedback-success">{success}</p>}

    {rows.length > 0 && <section className="hub-card" aria-label="Laufende Kosten">
      <p className="text-sm text-muted">Laufende Kosten{active !== 'all' && ` · ${categories[active]}`}</p>
      <p className="text-2xl font-bold">{money(yearly)} <span className="text-base font-normal text-muted">pro Jahr</span></p>
      <p className="text-sm text-muted">Das sind {money(yearly / 12)} im Monat.</p>
    </section>}

    {!form && (personId ? <button type="button" className="hub-button w-full sm:w-auto" onClick={() => { setError(''); setSuccess(''); setForm(empty) }}>Eintrag hinzufügen</button>
      : <Link to="/family" className="hub-button inline-block">Zuerst ein eigenes Profil einrichten</Link>)}

    {form && <form ref={formRef} onSubmit={save} className="hub-card space-y-3">
      <h2 className="font-semibold">{form.id ? 'Eintrag ändern' : 'Neuer Eintrag'}</h2>
      <label className="hub-label">Was?<input className="hub-input" required maxLength={200} value={form.title} onChange={set('title')} placeholder="z. B. Hausratversicherung" /></label>
      <label className="hub-label">Bereich<select className="hub-input" value={form.category} onChange={set('category')}>{Object.entries(categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="hub-label">Betrag in CHF<input className="hub-input" inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder="optional" /></label>
        <label className="hub-label">Zahlung<select className="hub-input" value={form.interval} onChange={set('interval')}>{Object.entries(intervals).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <label className="hub-label">Nächste Frist (optional)<input className="hub-input" type="date" value={form.deadline} onChange={set('deadline')} />
        <small className="block font-normal text-muted mt-1">Kündigen, zahlen oder einreichen bis. Mit eingeschalteten Mitteilungen erinnert die App 30, 7 und 1 Tag vorher.</small></label>
      <details className="hub-more" open={form.id && (form.provider || form.number || form.notes || form.onepassword) ? true : undefined}><summary>Anbieter, Nummer, Login, Notiz</summary>
        <div className="space-y-3 mt-3">
          <label className="hub-label">Anbieter<input className="hub-input" maxLength={200} value={form.provider} onChange={set('provider')} /></label>
          <label className="hub-label">Vertrags- oder Policennummer<input className="hub-input" maxLength={100} value={form.number} onChange={set('number')} /></label>
          <label className="hub-label">Login in 1Password<input className="hub-input" type="url" inputMode="url" autoComplete="off" maxLength={500} value={form.onepassword} onChange={set('onepassword')} placeholder="Link einfügen" />
            <small className="block font-normal text-muted mt-1">In 1Password beim Eintrag auf die drei Punkte tippen und den privaten Link kopieren. Hier nie das Passwort selbst eingeben.</small></label>
          <label className="hub-label">Notiz<textarea className="hub-input" rows={3} maxLength={4000} value={form.notes} onChange={set('notes')} /></label>
        </div>
      </details>
      {(!form.id || form.own) && others.length > 0 && <label className="flex items-center gap-3 text-sm min-h-[44px]"><input type="checkbox" checked={form.shared} onChange={set('shared')} />Die Familie darf das sehen und ändern</label>}
      <div className="flex gap-3">
        <button className="hub-button" disabled={busy || !form.title.trim()}>{busy ? 'Speichere…' : 'Speichern'}</button>
        <button type="button" className="hub-secondary-button" disabled={busy} onClick={() => setForm(null)}>Abbrechen</button>
      </div>
    </form>}

    {present.length > 1 && <div className="hub-choice-grid" role="group" aria-label="Bereich wählen">
      {['all', ...present].map(c => <button type="button" key={c} aria-pressed={active === c} className={`hub-choice ${active === c ? 'is-selected' : ''}`} onClick={() => setFilter(c)}>{c === 'all' ? 'Alles' : categories[c]}</button>)}
    </div>}

    {shown.map(row => {
      const d = row.details, left = row.expires_on ? daysUntil(row.expires_on, today) : null
      return <article key={row.id} className="hub-card space-y-2" aria-label={row.title}>
        <p className="text-xs text-muted">{[categories[d.category], d.provider].filter(Boolean).join(' · ')}</p>
        <h2 className="font-semibold break-words">{row.title}</h2>
        {d.amount != null && <p>{money(d.amount)} <span className="text-muted">{intervals[d.interval]}</span></p>}
        {row.expires_on && <p className={left < 0 ? 'text-red-600 font-semibold' : left <= 30 ? 'font-semibold' : 'text-muted'}>Frist {date(row.expires_on)}, {deadlineText(row.expires_on, today)}</p>}
        {d.number && <p className="text-sm text-muted break-all">Nr. {d.number}</p>}
        {d.notes && <p className="text-sm whitespace-pre-wrap break-words">{d.notes}</p>}
        {appLink(d.onepassword) && <a className="hub-secondary-button gap-2" href={appLink(d.onepassword)}><HubIcon name="key" />Login in 1Password</a>}
        {canEdit(row) && <div className="flex flex-wrap items-center gap-3 pt-1">
          {left !== null && left <= 30 && <button type="button" className="hub-secondary-button" disabled={busy} onClick={() => finish(row)}>Frist erledigt</button>}
          <button type="button" className="hub-secondary-button" disabled={busy} onClick={() => edit(row)}>Ändern</button>
          {row.owner_id === userId && <button type="button" className="text-sm text-red-600 min-h-[44px] px-2" disabled={busy} onClick={() => remove(row)}>Löschen</button>}
        </div>}
      </article>
    })}
    {!rows.length && !form && <p className="text-muted">Noch nichts erfasst. Beginne mit dem, was als Nächstes fällig ist.</p>}
  </div>
}
