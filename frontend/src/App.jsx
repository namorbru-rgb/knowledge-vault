import { Routes, Route, Navigate, useParams, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { supabase } from './lib/supabase'
import { setAuthToken } from './lib/api'
import { disablePush } from './lib/push'
import { accountChanged, forgetPictures } from './lib/library'
import SaveProject from './pages/SaveProject'
import WissenPage from './pages/WissenPage'
import WissenItemPage from './pages/WissenItemPage'
import MorePage from './pages/MorePage'
import ShareGuidePage from './pages/ShareGuidePage'
import SettingsPage from './pages/SettingsPage'
import VoicePage from './pages/VoicePage'
import Layout from './components/Layout'
import LoginPage from './pages/LoginPage'
import HealthPage from './pages/HealthPage'
import DocumentsPage from './pages/DocumentsPage'
import CalendarPage from './pages/CalendarPage'
import ContractsPage from './pages/ContractsPage'
import PasswordsPage from './pages/PasswordsPage'
import FamilyPage from './pages/FamilyPage'
import PasswordSettings from './components/PasswordSettings'
import OwnPasswordRenewal from './components/OwnPasswordRenewal'
import KnowledgeOAuthAuthorize from './pages/KnowledgeOAuthAuthorize'


// Alte Adressen aus Lesezeichen und Nachrichten.
function OldVideo() { return <Navigate to={`/wissen/video/${useParams().id}`} replace /> }

export default function App() {
  const location=useLocation()
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState('')
  const [recovery,setRecovery]=useState(false)
  const [renewal,setRenewal]=useState('idle')
  const account=useRef(null)

  // Der frühere Sprach-Chat legte einen Schlüssel im Browser ab. Er wird nicht mehr gebraucht.
  useEffect(() => { for (const name of ['kv_anthropic_key', 'kv_claude_model']) localStorage.removeItem(name) }, [])

  useEffect(() => {
    let cancelled = false

    async function ensureSession() {
      const { data: { session: existing } } = await supabase.auth.getSession()
      if (cancelled) return
      if (existing) {
        setSession(existing)
        setAuthToken(existing.access_token)
        setLoading(false)
        return
      }
      setLoading(false)
    }

    ensureSession().catch(() => { if (!cancelled) { setAuthError('Anmeldung konnte nicht geladen werden.'); setLoading(false) } })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, s) => {
      if(event==='PASSWORD_RECOVERY')setRecovery(true)
      // Auch ein Wechsel in einem anderen Tab kommt hier an.
      const next=s?.user?.id||null
      if(account.current&&account.current!==next)accountChanged()
      account.current=next
      setSession(s)
      if (s) setAuthToken(s.access_token)
      else setAuthToken(null)
    })
    return () => { cancelled = true; subscription.unsubscribe() }
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!session?.user?.id) { setRenewal('idle'); return }
    setRenewal('checking')
    supabase.functions.invoke('family-admin', { body:{ action:'own-reset-status' } })
      .then(({data,error}) => {
        if (!cancelled) setRenewal(!error && data?.required === true ? 'required' : 'idle')
      })
      .catch(() => { if (!cancelled) setRenewal('idle') })
    return () => { cancelled=true }
  }, [session?.user?.id])

  if (window.location.hash.startsWith('#/oauth-authorize?')) return <KnowledgeOAuthAuthorize />

  if (loading) return (
    <div className="min-h-screen bg-app flex items-center justify-center">
      <div className="text-muted text-lg">Verbinde…</div>
    </div>
  )

  if (!session) return <LoginPage initialError={authError} />
  if (recovery) return <main className="hub-page"><PasswordSettings onDone={()=>setRecovery(false)}/></main>
  if (renewal === 'checking') return <div className="min-h-screen bg-app flex items-center justify-center"><div className="text-muted text-lg">Prüfe Anmeldung…</div></div>
  if (renewal === 'required') return <OwnPasswordRenewal onDone={()=>setRenewal('idle')} />

  if (location.hash.startsWith('#fundstueck=')) return renewal==='idle' ? <p>Prüfe Anmeldung …</p> : <SaveProject key={session.user.id} />

  async function logout() {
    try { await disablePush() } catch {}
    forgetPictures()
    await supabase.auth.signOut()
    window.location.reload()
  }

  return (
    <Routes>
      <Route path="/" element={<Layout key={session.user.id} />}>
        <Route index element={<WissenPage />} />
        <Route path="wissen/:type/:id" element={<WissenItemPage />} />
        <Route path="health" element={<HealthPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="vertraege" element={<ContractsPage />} />
        <Route path="passwoerter" element={<PasswordsPage />} />
        <Route path="family" element={<FamilyPage />} />
        <Route path="mehr" element={<MorePage onLogout={logout} />} />
        <Route path="teilen" element={<ShareGuidePage />} />
        <Route path="videos/:id" element={<OldVideo />} />
        <Route path="voice" element={<VoicePage />} />
        <Route path="settings" element={<SettingsPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
