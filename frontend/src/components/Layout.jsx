import { useEffect, useState } from 'react'
import { Outlet, NavLink } from 'react-router-dom'
import { getInitialTheme, setTheme } from '../lib/theme'
import PersonSwitcher from './PersonSwitcher'
import { supabase } from '../lib/supabase'
import { disablePush } from '../lib/push'
import HubIcon from './HubIcon'

const navItems = [
  { to: '/', label: 'Start', icon: 'home', exact: true },
  { to: '/health', label: 'Gesundheit', icon: 'health' },
  { to: '/knowledge', label: 'Knowledge', icon: 'knowledge' },
  { to: '/documents', label: 'Dokumente', icon: 'documents' },
  { to: '/calendar', label: 'Kalender', icon: 'calendar' },
  { to: '/family', label: 'Familie', icon: 'family' },
]
const knowledgeItems = [
  { to: '/videos', label: 'Videos', icon: 'videos' },
  { to: '/links', label: 'Links', icon: 'links' },
  { to: '/photos', label: 'Fotos', icon: 'photos' },
  { to: '/notes', label: 'Notizen', icon: 'notes' },
  { to: '/search', label: 'Suche', icon: 'search' },
  { to: '/voice', label: 'Sprach-Chat', icon: 'voice' },
]

export default function Layout({ session }) {
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [theme, setThemeState] = useState(() => getInitialTheme())
  const closeDrawer = () => setDrawerOpen(false)

  useEffect(() => { setTheme(theme) }, [theme])

  function toggleTheme() {
    setThemeState(t => t === 'dark' ? 'light' : 'dark')
  }

  return (
    <div className="min-h-[100dvh] bg-app md:flex">
      <header className="md:hidden sticky top-0 z-30 flex items-center gap-3 bg-surface/90 backdrop-blur-md border-b border-line px-4 h-14 pt-[env(safe-area-inset-top)]">
        <button
          onClick={() => setDrawerOpen(true)}
          aria-label="Menü öffnen"
          className="p-2 -ml-2 rounded-lg text-fg hover:bg-elevated active:bg-hover"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
        <h1 className="text-base font-semibold text-fg truncate tracking-tight">Family Hub</h1>
        <button
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Hellmodus' : 'Dunkelmodus'}
          className="ml-auto p-2 -mr-2 rounded-lg text-muted hover:text-fg hover:bg-elevated"
          title={theme === 'dark' ? 'Hellmodus' : 'Dunkelmodus'}
        >
          <HubIcon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
      </header>

      {drawerOpen && (
        <div
          onClick={closeDrawer}
          className="md:hidden fixed inset-0 z-40 bg-black/60"
          aria-hidden="true"
        />
      )}

      <aside
        className={`
          fixed md:sticky md:top-0 md:h-[100dvh] inset-y-0 left-0 z-50 w-[min(20rem,88vw)] md:w-64 md:shrink-0
          bg-surface border-r border-line flex flex-col shadow-card md:shadow-none
          transform transition-transform duration-200 ease-out
          ${drawerOpen ? 'translate-x-0' : '-translate-x-full'}
          md:translate-x-0
          pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]
        `}
      >
        <div className="p-4 border-b border-line flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-fg tracking-tight">Family Hub</h1>
            <p className="text-xs text-muted mt-1 truncate">{session.user.email}</p>
          </div>
          <button
            onClick={closeDrawer}
            aria-label="Menü schliessen"
            className="md:hidden p-1 -mr-1 rounded-lg text-muted hover:text-fg hover:bg-elevated"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
         <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          <p className="hub-nav-label">Deine Bereiche</p>
          {navItems.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.exact}
              onClick={closeDrawer}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-muted hover:bg-elevated hover:text-fg'
                }`
              }
            >
              <HubIcon name={item.icon} className="shrink-0" />
              {item.label}
            </NavLink>
          ))}
          <details className="hub-more !mt-4">
            <summary>Weitere Knowledge-Funktionen</summary>
            <div className="grid grid-cols-2 gap-1 mt-3">{knowledgeItems.map(item => <NavLink key={item.to} to={item.to} onClick={closeDrawer} className={({isActive}) => `hub-nav-shortcut ${isActive ? 'bg-blue-600 text-white' : 'text-muted hover:bg-elevated hover:text-fg'}`}><HubIcon name={item.icon} /><span>{item.label}</span></NavLink>)}</div>
            <p className="hub-nav-label mt-3">Zuordnung für Knowledge</p>
            <PersonSwitcher onSelect={closeDrawer} />
          </details>
          <NavLink to="/settings" onClick={closeDrawer} className={({isActive}) => `hub-nav-shortcut !mt-4 ${isActive ? 'bg-blue-600 text-white' : 'text-muted hover:bg-elevated hover:text-fg'}`}><HubIcon name="settings" />Einstellungen</NavLink>
        </nav>
        <div className="p-3 border-t border-line">
          <button className="w-full text-sm text-muted py-3" onClick={async () => { try{await disablePush()}catch{} await supabase.auth.signOut(); localStorage.removeItem('kv.activePersonId'); window.location.reload() }}>Abmelden</button>
          <button
            onClick={toggleTheme}
            className="w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-muted hover:bg-elevated hover:text-fg transition-colors"
            title={theme === 'dark' ? 'Zu Hellmodus wechseln' : 'Zu Dunkelmodus wechseln'}
          >
            <span className="flex items-center gap-3">
              <HubIcon name={theme === 'dark' ? 'sun' : 'moon'} />
              {theme === 'dark' ? 'Hellmodus' : 'Dunkelmodus'}
            </span>
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 pb-24 md:pb-0">
        <Outlet />
      </main>
      <nav aria-label="Hauptnavigation" className="hub-mobile-nav md:hidden">{navItems.slice(0,4).map(item => <NavLink key={item.to} to={item.to} end={item.exact} onClick={closeDrawer} className={({isActive}) => isActive ? 'is-active' : ''}><HubIcon name={item.icon} /><span>{item.label}</span></NavLink>)}</nav>
    </div>
  )
}
