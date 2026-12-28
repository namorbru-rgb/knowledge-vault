import { useEffect, useRef, useState } from 'react'
import HubIcon from './HubIcon'
import { family } from '../lib/family'
import { isPicture, pagesOf } from '../lib/documents'

// Alle Seiten eines Dokuments untereinander. PDF-Seiten öffnen in einem eigenen Fenster.
export default function DocumentViewer({ row, onClose }) {
  const [urls, setUrls] = useState({}), [error, setError] = useState('')
  const [pages] = useState(() => pagesOf(row))
  const close = useRef(null), leave = useRef(onClose)
  leave.current = onClose
  useEffect(() => {
    let alive = true
    close.current?.focus()
    for (const page of pages.filter(isPicture)) family.openDocument(page)
      .then(url => { if (alive) setUrls(old => ({ ...old, [page.id]: url })) })
      .catch(() => { if (alive) setError('Nicht alle Seiten lassen sich gerade laden.') })
    const key = event => event.key === 'Escape' && leave.current()
    document.addEventListener('keydown', key)
    document.body.style.overflow = 'hidden'
    return () => { alive = false; document.removeEventListener('keydown', key); document.body.style.overflow = '' }
  }, [pages])
  async function openTab(page) {
    // Sofort öffnen, sonst blockiert der Browser das neue Fenster.
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    try { const url = await family.openDocument(page); if (tab) tab.location.replace(url); else throw new Error('Bitte Pop-ups für Dokumente erlauben.') }
    catch (failed) { tab?.close(); setError(failed.message) }
  }
  return <div className="doc-viewer" role="dialog" aria-modal="true" aria-label={row.title}>
    <header>
      <h2 className="min-w-0 flex-1 truncate text-lg font-bold">{row.title}</h2>
      <button ref={close} type="button" className="icon-button" aria-label="Schliessen" onClick={onClose}><HubIcon name="close" /></button>
    </header>
    {error && <p role="alert" className="hub-feedback-error m-3">{error}</p>}
    {pages.map((page, i) => <figure key={page.id}>
      {isPicture(page) && (urls[page.id] ? <img src={urls[page.id]} alt={`${row.title}, Seite ${i + 1}`} /> : <div className="skeleton aspect-[8/5]" />)}
      <figcaption className="flex min-h-[44px] items-center justify-between text-sm text-muted">
        <span>{pages.length > 1 ? `Seite ${i + 1} von ${pages.length}` : ''}</span>
        <button type="button" className="min-h-[44px] font-semibold text-blue-600" onClick={() => openTab(page)}>{isPicture(page) ? 'In Originalgrösse öffnen' : 'PDF öffnen'}</button>
      </figcaption>
    </figure>)}
  </div>
}
