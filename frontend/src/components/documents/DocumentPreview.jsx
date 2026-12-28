import { useEffect, useRef, useState } from 'react'
import HubIcon from '../HubIcon'
import { isPicture, pagesOf } from '../../lib/documents'
import { thumbnail } from '../../lib/thumbnails'

// Lädt das Bild erst, wenn die Karte in die Nähe des Bildschirms kommt.
export default function DocumentPreview({ row, own }) {
  const [src, setSrc] = useState('')
  const box = useRef(null)
  const pages = pagesOf(row), page = pages.find(isPicture)
  useEffect(() => {
    setSrc('')
    if (!page) return undefined
    let alive = true
    const watch = new IntersectionObserver(([hit]) => {
      if (!hit.isIntersecting) return
      watch.disconnect()
      thumbnail(page, own).then(found => { if (alive) setSrc(found) }).catch(() => {})
    }, { rootMargin: '200px' })
    watch.observe(box.current)
    return () => { alive = false; watch.disconnect() }
  }, [page?.id, own])
  return <span ref={box} className="doc-preview">
    <span className="flex flex-col items-center gap-1 text-sm font-semibold"><HubIcon name="documents" className="h-9 w-9" />{page ? '' : 'PDF'}</span>
    {src && <img src={src} alt="" />}
    {pages.length > 1 && <span className="doc-count">{pages.length} Seiten</span>}
  </span>
}
