import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import HubIcon from './HubIcon'
import { library, libraryChanged, loadPreview, pictureKey, pictures, readInput, remember, rememberPhoto, titleOf } from '../lib/library'

// Ein Feld für alles: Link, Notiz oder Foto. Die Art erkennt die App selbst.
export default function AddSheet({ onClose, initial = '' }) {
  const navigate = useNavigate()
  const [text, setText] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(null)
  const [picture, setPicture] = useState('')
  const field = useRef(null), file = useRef(null), alive = useRef(true)
  const isLink = !!readInput(text).url

  useEffect(() => {
    alive.current = true
    field.current?.focus()
    const key = event => event.key === 'Escape' && onClose()
    document.addEventListener('keydown', key)
    document.body.style.overflow = 'hidden'
    return () => { alive.current = false; document.removeEventListener('keydown', key); document.body.style.overflow = '' }
  }, [onClose])

  async function run(work) {
    setBusy(true); setError('')
    try {
      const entry = await work()
      if (alive.current) setSaved(entry)
      libraryChanged()
      if (entry.type === 'note' || entry.type === 'photo') return
      if (!entry.existing) await loadPreview([entry.id])
      libraryChanged()
      const item = await library.item(entry.type, entry.id)
      if (!item) return
      const key = pictureKey(item)
      const found = await pictures([key])
      if (alive.current) { setSaved({ ...item, existing: entry.existing }); setPicture(found[key] || '') }
    } catch { if (alive.current) setError('Speichern hat nicht geklappt. Bitte nochmals versuchen.') }
    finally { if (alive.current) setBusy(false) }
  }
  async function paste() {
    try {
      const clip = await navigator.clipboard.readText()
      if (clip.trim()) setText(old => (old.trim() ? `${old.trim()} ${clip.trim()}` : clip.trim()))
      else setError('Die Zwischenablage ist leer. Kopiere zuerst einen Link.')
    } catch { setError('Tippe lange in das Feld und wähle «Einsetzen».') }
  }
  function again() { setSaved(null); setPicture(''); setText(''); setError(''); setBusy(false); setTimeout(() => field.current?.focus()) }

  return <div className="sheet-back" onClick={onClose}>
    <section className="sheet" role="dialog" aria-modal="true" aria-label="Merken" onClick={event => event.stopPropagation()}>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xl font-bold">{saved ? (saved.existing ? 'Das hast du schon' : 'Gemerkt') : 'Was möchtest du dir merken?'}</h2>
        <button className="icon-button -mr-2" onClick={onClose} aria-label="Schliessen"><HubIcon name="close" /></button>
      </div>
      {saved ? <>
        <div className="flex gap-4 items-center" role="status">
          {picture && <img src={picture} alt="" className="w-24 h-28 rounded-2xl object-cover" />}
          <p className="text-muted">{saved.created_at ? <strong className="text-fg block">{titleOf(saved)}</strong>
            : busy ? 'Bild und Titel werden geholt…' : 'Du findest es ganz oben in deinem Wissen.'}</p>
        </div>
        <div className="flex gap-3 mt-5">
          <button className="hub-secondary-button flex-1" onClick={again}>Noch etwas merken</button>
          <button className="hub-button flex-1" onClick={() => { onClose(); navigate(`/wissen/${saved.type}/${saved.id}`) }}>Ansehen</button>
        </div>
      </> : <form onSubmit={event => { event.preventDefault(); run(() => remember(text)) }}>
        <textarea ref={field} className="sheet-field" aria-label="Link oder Notiz" placeholder="Link einfügen oder etwas aufschreiben" value={text} onChange={event => setText(event.target.value)} />
        <div className="flex gap-3 my-3">
          <button type="button" className="hub-secondary-button flex-1 gap-2" onClick={paste}><HubIcon name="paste" className="w-5 h-5" />Einfügen</button>
          <button type="button" className="hub-secondary-button flex-1 gap-2" disabled={busy} onClick={() => file.current?.click()}><HubIcon name="photos" className="w-5 h-5" />Foto</button>
          <input ref={file} type="file" accept="image/*" className="hidden" aria-label="Foto auswählen" onChange={event => { const chosen = event.target.files?.[0]; if (chosen) run(() => rememberPhoto(chosen)) }} />
        </div>
        {error && <p role="alert" className="hub-feedback-error mb-3">{error}</p>}
        <button className="hub-button w-full" disabled={busy || !text.trim()}>{busy ? 'Wird gespeichert…' : isLink ? 'Link merken' : 'Merken'}</button>
      </form>}
    </section>
  </div>
}
