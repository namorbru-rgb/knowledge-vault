import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function LoginPage({ initialError }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(initialError || '')
  const [busy, setBusy] = useState(false)
  const [signup,setSignup]=useState(false)
  const [link,setLink]=useState('')
  async function loginWithPasskey() {
    setBusy(true); setError('')
    try {
      const { error } = await supabase.auth.signInWithPasskey()
      if (error) throw error
    } catch (err) {
      setError(err?.code === 'passkey_disabled'
        ? 'Face ID ist für diese App noch nicht aktiviert. Bitte einmal in Supabase freigeben.'
        : 'Face-ID-Anmeldung nicht möglich. Richte den Passkey nach der Passwort-Anmeldung unter Familie ein oder verwende die bisherige Anmeldung.')
    } finally { setBusy(false) }
  }
  async function login(e) {
    e.preventDefault(); setBusy(true); setError('')
    try {
      const { data,error } = signup ? await supabase.auth.signUp({email,password}) : await supabase.auth.signInWithPassword({ email, password })
      if (error) throw error
      if (signup && !data.session) setError('Konto angelegt. Bitte die Bestätigung in deinem E-Mail-Postfach öffnen.')
    } catch (err) {
      // Nur abgelehnte Zugangsdaten sind ein Passwortproblem; alles andere (z. B. ungültiger API-Schlüssel) nicht.
      setError(err?.code === 'invalid_credentials'
        ? 'E-Mail oder Passwort ist falsch. Die Familienverwaltung kann ein neues Passwort setzen.'
        : signup ? 'Konto konnte nicht angelegt werden. Bitte später erneut versuchen.'
        : 'Anmeldung ist gerade nicht möglich. Es liegt vermutlich nicht am Passwort. Bitte später erneut versuchen.')
    }
    finally { setBusy(false) }
  }
  return <main className="min-h-screen bg-app text-fg flex items-center justify-center p-5">
    <form onSubmit={login} className="hub-card w-full max-w-sm space-y-4">
      <h1 className="text-2xl font-bold">Family Hub</h1>
      <p className="text-muted">{signup ? 'Persönliches Konto erstellen' : 'Schön, dass du da bist.'}</p>
      {!signup && import.meta.env.VITE_PASSKEY_ENABLED === 'true' && <button type="button" disabled={busy} onClick={loginWithPasskey} className="hub-button w-full">Mit Face ID / Passkey anmelden</button>}
      {!signup && import.meta.env.VITE_PASSKEY_ENABLED === 'true' && <p className="text-xs text-muted">Beim ersten Mal nach der Anmeldung unter Familie einen Passkey einrichten.</p>}
      <label className="hub-label">E-Mail<input className="hub-input" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label className="hub-label">Passwort<input className="hub-input" type="password" autoComplete={signup?'new-password':'current-password'} minLength={signup?12:undefined} required value={password} onChange={e => setPassword(e.target.value)} /></label>
      {error && <p role="alert" className="hub-feedback-error">{error}</p>}
      <button disabled={busy} className="hub-button w-full">{busy ? 'Bitte warten…' : signup?'Persönliches Konto erstellen':'Anmelden'}</button>
      <details><summary className="cursor-pointer text-[15px] text-muted py-2">Hilfe bei der Anmeldung</summary><div className="mt-1">
      <button type="button" className="block text-sm text-blue-600 dark:text-blue-300 min-h-[44px]" onClick={()=>setSignup(!signup)}>{signup?'Zur Anmeldung':'Persönliches Konto erstellen'}</button>
      <button type="button" disabled={busy || !email} className="block text-sm text-left text-blue-600 dark:text-blue-300 min-h-[44px] disabled:opacity-60" onClick={async()=>{setBusy(true);try{const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+import.meta.env.BASE_URL});if(error)throw error;setError('Wenn das Konto existiert, wurde eine Nachricht gesendet. Falls der Link nicht öffnet, kopiere ihn unverändert in das Feld unten.')}catch{setError('Zurücksetzen konnte nicht gestartet werden.')}finally{setBusy(false)}}}>Passwort vergessen / neu setzen</button>
      <details><summary className="text-sm text-blue-600 dark:text-blue-300 cursor-pointer py-3">Link aus Bestätigungs-E-Mail verwenden</summary><label className="hub-label mt-2">E-Mail-Link<input className="hub-input" type="url" value={link} onChange={e=>setLink(e.target.value)} autoComplete="off"/></label><button type="button" className="hub-button mt-2" disabled={busy||!link} onClick={async()=>{setBusy(true);try{const url=new URL(link);if(url.origin!=='https://nixakeaiibzhesdwtelw.supabase.co'||url.pathname!=='/auth/v1/verify')throw new Error('Ungültiger Link');const type=url.searchParams.get('type'),token=url.searchParams.get('token');if(!['recovery','signup','invite'].includes(type)||!token)throw new Error('Ungültiger Link');const {error}=await supabase.auth.verifyOtp({token_hash:token,type});if(error)throw error;setLink('')}catch{setError('Dieser Link ist ungültig oder abgelaufen. Bitte eine neue Nachricht anfordern.')}finally{setBusy(false)}}}>E-Mail-Link bestätigen</button></details>
      </div></details>
    </form>
  </main>
}
