import { useEffect, useRef, useState } from 'react'
import HubIcon from '../HubIcon'
import { family } from '../../lib/family'
import { categories, fileTypes } from '../../lib/documents'

function Picked({ file }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!file.type.startsWith('image/')) return undefined
    const url = URL.createObjectURL(file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return src ? <img src={src} alt="" className="h-14 w-20 shrink-0 rounded-lg bg-elevated object-contain" />
    : <span className="grid h-14 w-20 shrink-0 place-items-center rounded-lg bg-elevated text-xs font-semibold">PDF</span>
}

export default function DocumentSheet({ persons, onClose, onSaved }) {
  const [files, setFiles] = useState([])
  const [form, setForm] = useState({ personId: persons.find(p => p.fh_kind === 'self')?.id || persons[0].id, title: '', category: categories[0], expiry: '' })
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const set = key => event => setForm(old => ({ ...old, [key]: event.target.value }))
  const picker = useRef(null), leave = useRef(null)
  // Während des Speicherns nicht schliessen, sonst ginge eine Fehlermeldung verloren.
  leave.current = () => { if (!busy) onClose() }
  useEffect(() => {
    const key = event => event.key === 'Escape' && leave.current()
    document.addEventListener('keydown', key)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = '' }
  }, [])
  const pick = event => { const chosen = [...event.target.files]; event.target.value = ''; setFiles(old => [...old, ...chosen]); setError('') }
  const earlier = i => setFiles(old => { const list = [...old]; [list[i - 1], list[i]] = [list[i], list[i - 1]]; return list })
  async function save(event) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await family.uploadDocument(files, { person_id: form.personId, title: form.title.trim() || form.category, expires_on: form.expiry || null, details: { category: form.category } })
    } catch (failed) { setError(failed.message); setBusy(false); return }
    onSaved()
  }
  return <div className="sheet-back" onClick={() => leave.current()}>
    <section className="sheet" role="dialog" aria-modal="true" aria-label="Neues Dokument" onClick={event => event.stopPropagation()}>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-xl font-bold">Neues Dokument</h2>
        <button type="button" className="icon-button -mr-2" disabled={busy} onClick={onClose} aria-label="Schliessen"><HubIcon name="close" /></button>
      </div>
      <form onSubmit={save} className="space-y-3">
        {files.length > 0 && <ol className="space-y-2" aria-label="Seiten">{files.map((file, i) => <li key={i} className="flex items-center gap-3">
          <Picked file={file} /><span className="min-w-0 flex-1 text-sm font-semibold">Seite {i + 1}</span>
          {i > 0 && <button type="button" className="min-h-[44px] px-2 text-sm text-blue-600" disabled={busy} aria-label={`Seite ${i + 1} nach vorne`} onClick={() => earlier(i)}>Nach vorne</button>}
          <button type="button" className="icon-button" disabled={busy} aria-label={`Seite ${i + 1} entfernen`} onClick={() => setFiles(old => old.filter((_, n) => n !== i))}><HubIcon name="close" className="h-5 w-5" /></button>
        </li>)}</ol>}
        <button type="button" className="hub-secondary-button w-full gap-2" disabled={busy} onClick={() => picker.current.click()}><HubIcon name="photos" className="h-5 w-5" />{files.length ? 'Weitere Seite hinzufügen' : 'Fotos oder PDF wählen'}</button>
        <input ref={picker} type="file" multiple className="hidden" aria-label="Fotos oder PDF" accept={fileTypes} onChange={pick} />
        {!files.length && <p className="text-xs text-muted">Du kannst mehrere auf einmal wählen, zum Beispiel Vorder- und Rückseite. Maximal 20 MB pro Datei.</p>}
        <label className="hub-label">Art<select className="hub-input !text-base" value={form.category} onChange={set('category')}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
        <label className="hub-label">Bezeichnung (optional)<input className="hub-input !text-base" maxLength={200} value={form.title} onChange={set('title')} placeholder={form.category} /></label>
        <label className="hub-label">Für wen?<select className="hub-input !text-base" value={form.personId} onChange={set('personId')}>{persons.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}</select></label>
        <label className="hub-label">Gültig bis (optional)<input type="date" className="hub-input !text-base" value={form.expiry} onChange={set('expiry')} /></label>
        {error && <p role="alert" className="hub-feedback-error">{error}</p>}
        <button className="hub-button w-full" disabled={busy || !files.length}>{busy ? 'Wird gespeichert…' : 'Privat speichern'}</button>
        <p className="text-xs text-muted">Nur du siehst das Dokument, bis du es freigibst. Es geht nicht automatisch an eine KI.</p>
      </form>
    </section>
  </div>
}
