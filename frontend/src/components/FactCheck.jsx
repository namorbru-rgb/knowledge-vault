import { useEffect, useState } from 'react'
import { RATING, canCheck, checkNow, loadCheck } from '../lib/factCheck'
import { umlauts } from '../lib/umlauts'

/** Vier Balken wie beim Handy-Empfang. Die Farbe wiederholt nur, was die Zahl der Balken sagt. */
export function TruthBars({ level, large }) {
  const rating = RATING[level]
  if (!rating) return null
  return <span className={`truth is-${rating.tone} ${large ? 'is-large' : ''}`} role="img" aria-label={`Fake-Check: ${rating.word}, ${rating.bars} von 4 Balken`} title={rating.word}>
    {[1, 2, 3, 4].map(n => <i key={n} className={n <= rating.bars ? 'is-on' : ''} />)}
  </span>
}

const VERDICT = { belegt: ['Stimmt', 'good'], irreführend: ['Übertrieben oder verkürzt', 'mixed'], widerlegt: ['Falsch', 'bad'], 'nicht überprüfbar': ['Nicht überprüfbar', 'open'] }

export default function FactCheck({ item }) {
  const [state, setState] = useState({ loading: true })
  const [error, setError] = useState('')
  const usable = canCheck(item), { id } = item
  useEffect(() => {
    if (!usable) return
    let alive = true, timer
    setState({ loading: true }); setError('')
    const look = tries => loadCheck(id).then(found => {
      if (!alive) return
      setState(found)
      if (found.running && tries) timer = setTimeout(() => look(tries - 1), 8000)
    }).catch(() => { if (alive) setState({ hidden: true }) })
    look(15)
    return () => { alive = false; clearTimeout(timer) }
  }, [id, usable])
  if (!usable || state.loading || state.hidden) return null

  async function start() {
    setError(''); setState({ running: true })
    try { setState(await checkNow(id)) } catch (e) { setState({ result: null }); setError(e.message) }
  }
  const { result, running } = state, rating = result && RATING[result.level]
  return <section aria-label="Fake-Check">
    <h2 className="font-semibold text-lg">Fake-Check</h2>
    <p className="text-sm text-muted mb-3">Geprüft wird der Inhalt: ob die Aussagen stimmen, nicht ob {item.type === 'video' ? 'das Video' : 'der Beitrag'} echt ist.</p>
    {running ? <p className="text-muted" role="status">Wird geprüft. Das dauert ein bis zwei Minuten, du kannst die Seite verlassen.</p>
      : !result ? <button className="hub-secondary-button" onClick={start}>Jetzt prüfen</button>
        : !rating ? <p className="text-muted">Hier steckt keine Information drin, die man prüfen könnte.</p>
          : <>
            <p className="flex items-center gap-3 font-semibold"><TruthBars level={result.level} large />{rating.word}</p>
            {result.level === 'unread' && <p className="reading mt-2">Weder Titel noch Text oder Gesprochenes liegen vor. Darum gibt es kein Urteil.</p>}
            {result.fazit && <p className="reading mt-2">{umlauts(result.fazit)}</p>}
            <ul className="mt-4 space-y-4">{result.claims.map((claim, i) => { const [word, tone] = VERDICT[claim.urteil] || VERDICT['nicht überprüfbar']; return <li key={i}>
              <p className="reading">«{umlauts(claim.aussage)}»</p>
              <p className="mt-1"><strong className={`truth-word is-${tone}`}>{word}.</strong> {umlauts(claim.grund)}</p>
              {claim.quellen.length > 0 && <ul className="text-sm mt-1">{claim.quellen.map(source => <li key={source.url}><a className="underline break-words inline-block py-1.5" href={source.url} target="_blank" rel="noopener noreferrer">{source.titel}</a></li>)}</ul>}
            </li> })}</ul>
          </>}
    {result?.claims.length > 0 && (result.titleOnly || item.type === 'video') && <p className="text-sm text-muted mt-3">{result.titleOnly ? 'Geprüft wurde nur, was im Titel steht.' : result.heard ? 'Grundlage sind das Gesprochene im Video und der Begleittext.' : 'Vom Video lag nur der Begleittext vor, nicht das Gesprochene.'}</p>}
    {result?.claims.length > 0 && <p className="text-sm text-muted mt-3">Von einer KI mit Websuche geprüft. Fehler sind möglich, bei Gesundheitsfragen ersetzt das keine Ärztin.</p>}
    {error && <p role="alert" className="hub-feedback-error mt-3">{error}</p>}
  </section>
}
