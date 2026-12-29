import { useCallback, useEffect, useMemo, useState } from 'react'
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom'
import HubIcon from './HubIcon'
import AddSheet from './AddSheet'

const areas = [
  { to: '/', label: 'Wissen', icon: 'knowledge' },
  { to: '/health', label: 'Gesundheit', icon: 'health' },
  { to: '/calendar', label: 'Kalender', icon: 'calendar' },
  { to: '/mehr', label: 'Mehr', icon: 'more' },
]
// Seiten, die unter «Mehr» liegen, halten den Punkt in der Leiste aktiv.
const underMore = ['/mehr', '/documents', '/family', '/settings', '/voice', '/teilen']

export default function Layout() {
  const [adding, setAdding] = useState(false)
  const { pathname, hash } = useLocation(), navigate = useNavigate()
  // Vorbereiteter Eintrag aus dem Chat eines KI-Assistenten: füllt das Feld aus, gespeichert wird erst mit «Merken».
  // Der Text bleibt bis zum Schliessen in der Adresse, denn beim Anmelden wird diese Ansicht nochmals aufgebaut.
  const prepared = useMemo(() => {
    if (!hash.startsWith('#merken=')) return ''
    try { return decodeURIComponent(hash.slice(8)).slice(0, 4000).trim() } catch { return '' }
  }, [hash])
  // Im Kalender legt das Plus einen Termin an, bei den Dokumenten ein Dokument, überall sonst merkt es sich etwas.
  const [newEvent, setNewEvent] = useState(false)
  const ownEntry = { '/calendar': 'Neuer Termin', '/documents': 'Neues Dokument' }[pathname]
  useEffect(() => { window.scrollTo(0, 0); setNewEvent(false) }, [pathname])
  const closeSheet = useCallback(() => { setAdding(false); if (hash) navigate(pathname, { replace: true }) }, [hash, pathname])
  const active = to => (to === '/' ? pathname === '/' || pathname.startsWith('/wissen/')
    : to === '/mehr' ? underMore.includes(pathname) : pathname === to)
  const link = item => <NavLink key={item.to} to={item.to} className={active(item.to) ? 'active' : ''} aria-current={active(item.to) ? 'page' : undefined}>
    <HubIcon name={item.icon} /><span>{item.label}</span>
  </NavLink>

  return <div className="min-h-[100dvh] bg-app md:flex">
    <div className="status-cover" aria-hidden="true" />
    <aside className="app-side">
      <p className="text-xl font-bold px-3 mb-4 text-fg">Family Hub</p>
      <button className="hub-button flex items-center justify-center gap-2 mb-3" onClick={() => setAdding(true)}><HubIcon name="plus" />Merken</button>
      <nav aria-label="Bereiche" className="contents">{areas.map(link)}</nav>
    </aside>
    <main className="flex-1 min-w-0 pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0 pt-[env(safe-area-inset-top)]"><Outlet context={{ newEvent, setNewEvent }} /></main>
    <nav aria-label="Hauptnavigation" className="app-nav">
      {areas.slice(0, 2).map(link)}
      <button className="app-add" aria-label={ownEntry || 'Merken'} onClick={() => (ownEntry ? setNewEvent(true) : setAdding(true))}><HubIcon name="plus" className="w-7 h-7" /></button>
      {areas.slice(2).map(link)}
    </nav>
    {(adding || prepared) && <AddSheet key={prepared} initial={prepared} onClose={closeSheet} />}
  </div>
}
