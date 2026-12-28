import { useEffect, useState } from 'react'
import Highlight from './Highlight'
import { supabase } from '../lib/supabase'

const WAITING = ['wanted', 'running']
const COLORS = { belegt: 'text-green-800 dark:text-green-300', irreführend: 'text-amber-800 dark:text-amber-300', widerlegt: 'text-red-700 dark:text-red-300' }

/** Auswertung eines Eintrags. Fehlt sie, zeigt die Seite einfach den Eintrag. */
export function useInsight(type, id) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const relevant = type === 'video' || type === 'link'
  useEffect(() => {
    let alive = true
    setData(null); setError('')
    if (relevant) supabase.rpc('kv_insight', { p_type: type, p_id: id }).then(({ data }) => { if (alive) setData(data || null) }, () => {})
    return () => { alive = false }
  }, [type, id, relevant])
  const waiting = WAITING.includes(data?.check_status)
  useEffect(() => {
    if (!waiting) return
    let alive = true
    const timer = setInterval(() => supabase.rpc('kv_insight', { p_type: type, p_id: id }).then(({ data }) => { if (alive && data) setData(data) }, () => {}), 8000)
    return () => { alive = false; clearInterval(timer) }
  }, [waiting, type, id])
  async function check() {
    setError('')
    const { data: state, error } = await supabase.rpc('kv_insight_request_check', { p_type: type, p_id: id })
    if (error || !state) setError('Das hat nicht geklappt. Bitte nochmals versuchen.')
    else setData(old => ({ ...old, check_status: state }))
  }
  return { data, error, check }
}

export default function Insight({ data, error, check, query }) {
  const result = data?.result
  if (!result?.zusammenfassung) return null
  const { kernaussagen = [], zutaten = [], schritte = [], behauptungen = [], luecken } = result
  const waiting = WAITING.includes(data.check_status)
  return <section className="space-y-5" aria-label="Auswertung">
    <div>
      <h2 className="font-semibold text-lg mb-2">Das Wichtigste</h2>
      <p className="reading"><Highlight text={result.zusammenfassung} query={query} /></p>
      {kernaussagen.length > 0 && <ul className="reading list-disc pl-5 mt-3 space-y-1">{kernaussagen.map((text, i) => <li key={i}><Highlight text={text} query={query} /></li>)}</ul>}
    </div>
    {zutaten.length > 0 && <div><h2 className="font-semibold text-lg mb-2">Das brauchst du</h2><ul className="reading list-disc pl-5 space-y-1">{zutaten.map((text, i) => <li key={i}><Highlight text={text} query={query} /></li>)}</ul></div>}
    {schritte.length > 0 && <div><h2 className="font-semibold text-lg mb-2">So geht es</h2><ol className="reading list-decimal pl-5 space-y-2">{schritte.map((text, i) => <li key={i} className="whitespace-pre-line"><Highlight text={text} query={query} /></li>)}</ol></div>}
    {behauptungen.length > 0 && <div>
      <h2 className="font-semibold text-lg mb-2">Stimmt das?</h2>
      <ul className="space-y-3">{behauptungen.map((claim, i) => <li key={i}>
        <p className="reading">{claim.urteil && <strong className={COLORS[claim.urteil] || 'text-muted'}>{claim.urteil[0].toUpperCase() + claim.urteil.slice(1)}: </strong>}{claim.aussage}</p>
        {claim.grund && <p className="text-sm text-muted mt-1">{claim.grund}</p>}
        {claim.quellen?.length > 0 && <p className="text-sm mt-1 flex flex-col gap-1">{claim.quellen.map(source => <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" className="underline break-words">{source.titel}</a>)}</p>}
      </li>)}</ul>
      {waiting ? <p className="text-sm text-muted mt-3" role="status">Wird geprüft, das dauert ein bis zwei Minuten.</p>
        : ['open', 'failed'].includes(data.check_status) && <button className="hub-secondary-button mt-3" onClick={check}>Behauptungen prüfen</button>}
      {data.check_status === 'failed' && <p className="text-sm text-muted mt-2">Die letzte Prüfung hat nicht geklappt.</p>}
      {error && <p role="alert" className="hub-feedback-error mt-2">{error}</p>}
    </div>}
    <p className="text-sm text-muted">{luecken && `${luecken} `}Von einer KI aus dem Beitrag zusammengefasst, Fehler sind möglich.</p>
  </section>
}
