import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import HubIcon from '../components/HubIcon'
import ChangelogModal from '../components/ChangelogModal'
import { puk } from '../lib/puk'
import { library } from '../lib/library'
import { getInitialTheme, setTheme } from '../lib/theme'

const areas = [
  { to: '/documents', icon: 'documents', name: 'Dokumente', text: 'Ausweise, Berichte und Rechnungen' },
  { to: '/vertraege', icon: 'contracts', name: 'Verträge & Fristen', text: 'Versicherungen, Kosten und Steuern' },
  { to: '/passwoerter', icon: 'key', name: 'Passwörter', text: 'Logins in 1Password öffnen' },
  { to: '/family', icon: 'family', name: 'Familie', text: 'Wer sieht was, Profile und Anmeldung' },
]
const extras = [
  { to: '/teilen', needsUpdate: true, icon: 'share', name: 'Aus Facebook merken', text: 'Teilen-Knopf auf dem iPhone einrichten' },
  { to: '/settings', icon: 'spark', name: 'KI-Assistenten', text: 'Claude oder ChatGPT verbinden' },
]
const voice = { to: '/voice', icon: 'voice', name: 'Puk', text: 'Mit deiner KI sprechen' }
const row = item => <Link key={item.to} to={item.to}><HubIcon name={item.icon} /><span className="flex-1"><strong>{item.name}</strong><small>{item.text}</small></span></Link>

export default function MorePage({ onLogout }) {
  const [theme, setLook] = useState(getInitialTheme)
  const [installed, setInstalled] = useState(false)
  useEffect(() => { library.isInstalled().then(setInstalled).catch(() => {}) }, [])
  const [hasPuk, setHasPuk] = useState(false)
  useEffect(() => { puk.state().then(state => setHasPuk(state.allowed === true)).catch(() => {}) }, [])
  const [history, setHistory] = useState(false)
  function toggle() { const next = theme === 'dark' ? 'light' : 'dark'; setTheme(next); setLook(next) }
  return <div className="hub-page space-y-6">
    <h1 className="text-2xl font-bold">Mehr</h1>
    <nav aria-label="Weitere Bereiche" className="rows">{(hasPuk ? [voice, ...areas] : areas).map(row)}</nav>
    <nav aria-label="Einrichten" className="rows">{extras.filter(item => installed || !item.needsUpdate).map(row)}</nav>
    <div className="rows">
      <button onClick={toggle}><HubIcon name={theme === 'dark' ? 'sun' : 'moon'} /><strong>{theme === 'dark' ? 'Helle Ansicht' : 'Dunkle Ansicht'}</strong></button>
      <button onClick={() => setHistory(true)}><HubIcon name="history" /><strong>Was ist neu?</strong></button>
      <button onClick={onLogout}><HubIcon name="logout" /><strong>Abmelden</strong></button>
    </div>
    {history && <ChangelogModal onClose={() => setHistory(false)} />}
  </div>
}
