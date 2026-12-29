import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import HubIcon from './HubIcon'
import { canMove, change, forget, handTo, library, libraryTouched, titleOf } from '../lib/library'

const HOLD = 450, SLIP = 10
/** Lange drücken, ohne das Scrollen oder das kurze Tippen zu stören. Rechtsklick und Menütaste gehen auch. */
export function useLongPress(onHold) {
  const press = useRef({}).current
  const stop = () => { clearTimeout(press.timer); press.timer = null }
  useEffect(() => stop, []) // eslint-disable-line react-hooks/exhaustive-deps
  const fire = () => { stop(); press.held = true; onHold() }
  return {
    onPointerDown: event => {
      stop(); press.held = false
      if (!event.isPrimary || event.button) return
      press.x = event.clientX; press.y = event.clientY
      press.timer = setTimeout(fire, HOLD)
    },
    onPointerMove: event => { if (press.timer && Math.hypot(event.clientX - press.x, event.clientY - press.y) > SLIP) stop() },
    onPointerUp: stop, onPointerCancel: stop, onPointerLeave: stop,
    // Beim Loslassen darf weder der Link aufgehen noch das eben geöffnete Menü getroffen werden.
    onTouchEnd: event => { if (press.held && event.cancelable) event.preventDefault() },
    onClick: event => { if (press.held) { event.preventDefault(); press.held = false } },
    onContextMenu: event => { event.preventDefault(); if (!press.held) fire(); if (event.pointerType !== 'touch') press.held = false },
    onDragStart: event => event.preventDefault(),
  }
}

/** Menü einer Karte: Details ansehen oder gleich hier bearbeiten. */
export default function TileMenu({ item, query, people, onClose, onEdited, onMoved }) {
  const navigate = useNavigate()
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const first = useRef(null)
  const details = () => navigate(`/wissen/${item.type}/${item.id}${query ? `?q=${encodeURIComponent(query)}` : ''}`)

  useEffect(() => {
    const before = document.activeElement
    first.current?.focus({ preventScroll: true })
    const key = event => event.key === 'Escape' && onClose()
    document.addEventListener('keydown', key)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = ''; before?.focus?.({ preventScroll: true }) }
  }, [onClose])

  async function edit() {
    if (item.type === 'note') return details()
    setBusy(true); setError('')
    try {
      const full = await library.item(item.type, item.id)
      if (!full) throw new Error('Diesen Eintrag gibt es nicht mehr.')
      const start = { title: full.title || '', notes: full.notes || '' }
      setForm({ ...start, start, full })
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  /** Speichert Geändertes; liefert, was sich auf der Karte ändert. */
  async function store() {
    const title = form.title.trim(), notes = form.notes.trim(), patch = {}
    if (title !== form.start.title.trim()) patch[item.type === 'photo' ? 'description' : 'title'] = title || (item.type === 'photo' ? null : item.url)
    if (item.type !== 'photo' && notes !== form.start.notes.trim()) patch.notes = notes || null
    if (!Object.keys(patch).length) return null
    await change(item, patch); libraryTouched()
    return { title: patch.title ?? patch.description ?? (item.type === 'photo' && 'description' in patch ? '' : form.start.title) }
  }
  async function save(event) {
    event.preventDefault()
    setBusy(true); setError('')
    try { const patch = await store(); if (patch) onEdited(item, patch); onClose() }
    catch (e) { setError(e.message); setBusy(false) }
  }
  async function hand(person) {
    setBusy(true); setError('')
    let saved = null
    try {
      saved = form && await store()
      const move = await handTo({ ...item, ...saved }, person)
      libraryTouched(); onMoved(move); onClose()
    } catch (e) { if (saved) onEdited(item, saved); setError(e.message); setBusy(false) }
  }
  const handing = canMove(item) && people.filter(person => !person.mine).map(person =>
    <button key={person.id} type="button" className="hub-secondary-button w-full" disabled={busy} onClick={() => hand(person)}>Zu {person.name} verschieben</button>)
  async function remove() {
    if (!window.confirm('Diesen Eintrag endgültig löschen?')) return
    setBusy(true); setError('')
    try { await forget(form.full); libraryTouched(); onEdited(item, null); onClose() }
    catch { setError('Löschen hat nicht geklappt. Bitte nochmals versuchen.'); setBusy(false) }
  }
  const field = name => ({ value: form[name], onChange: event => setForm(old => ({ ...old, [name]: event.target.value })) })

  return <div className="sheet-back" onClick={onClose}>
    <section className="sheet" role="dialog" aria-modal="true" aria-label={form ? 'Bearbeiten' : 'Optionen'} onClick={event => event.stopPropagation()}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <h2 className="text-lg font-bold leading-snug break-words line-clamp-2 pt-2">{form ? 'Bearbeiten' : titleOf(item)}</h2>
        <button className="icon-button -mr-2 flex-none" onClick={onClose} aria-label="Schliessen"><HubIcon name="close" /></button>
      </div>
      {form ? <form className="space-y-4" onSubmit={save}>
        <label className="block font-semibold">Titel<input className="hub-input mt-1 font-normal" maxLength={300} {...field('title')} /></label>
        {item.type !== 'photo' && <label className="block font-semibold">Meine Notiz<textarea className="sheet-field mt-1 font-normal" placeholder="Was ist dir daran wichtig?" {...field('notes')} /></label>}
        <button className="hub-button w-full" disabled={busy}>Speichern</button>
        {handing}
        <button type="button" className="hub-secondary-button w-full !text-red-700 dark:!text-red-300" disabled={busy} onClick={remove}>Löschen</button>
      </form> : <div className="space-y-2">
        <button ref={first} className="hub-secondary-button w-full" onClick={details}>Details</button>
        {item.mine && <button className="hub-secondary-button w-full" disabled={busy} onClick={edit}>Bearbeiten</button>}
        {handing}
      </div>}
      {error && <p role="alert" className="hub-feedback-error mt-3">{error}</p>}
    </section>
  </div>
}
