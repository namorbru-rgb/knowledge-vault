import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import HubIcon from '../components/HubIcon'
import Highlight from '../components/Highlight'
import AiPrompt from '../components/AiPrompt'
import TileMenu, { useLongPress } from '../components/TileMenu'
import { family } from '../lib/family'
import { library, accountEpoch, archiveLine, onLibraryChange, onLibraryReturn, pictureKey, pictures, savedOn, sourceName, titleOf, topicHue } from '../lib/library'

// Merkt sich Suche, Ergebnisse und Position, damit «Zurück» am selben Ort landet.
let remembered = null
onLibraryChange(() => { if (remembered) remembered.stale = true })
onLibraryReturn(() => { if (remembered) remembered.returned = true })
const empty = { items: [], topics: [], total: 0, has_more: false, fuzzy: false }

function useColumns() {
  const count = () => (window.innerWidth >= 1280 ? 5 : window.innerWidth >= 1000 ? 4 : window.innerWidth >= 640 ? 3 : 2)
  const [columns, setColumns] = useState(count)
  useEffect(() => { const fit = () => setColumns(count()); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit) }, [])
  return columns
}

/** Wessen Wissen es gibt: zuerst das eigene, dann das der Familie. Allein braucht es keine Auswahl. */
async function loadPeople() {
  const [own, members] = await Promise.all([family.userId(), family.members()])
  const people = members.filter(m => m.user_id).map(m => ({ id: m.user_id, name: m.display_name, mine: m.user_id === own }))
  return people.length > 1 ? people.sort((a, b) => b.mine - a.mine || a.name.localeCompare(b.name)) : []
}

/** Kurz tippen öffnet den Link, ohne Link die Ansicht. Lange drücken öffnet das Menü. */
function Tile({ item, image, query, onMenu }) {
  const press = useLongPress(() => onMenu(item))
  const [broken, setBroken] = useState(false)
  const date = savedOn(item), archived = archiveLine(item)
  // Das Datum steht unten auf der Karte, im Titel des Linkarchivs braucht es keines.
  const title = archived ? titleOf(item).replace(/^[\d.+ ]*\d{4} · /, '') : titleOf(item)
  const picture = image && !broken
  const meta = [date, item.type === 'note' ? 'Notiz' : item.type === 'photo' ? 'Foto' : sourceName(item.url), item.owner_name].filter(Boolean).join(' · ')
  const spoken = item.spoken && <p className="tile-spoken">Im Video gesagt: «<Highlight text={item.spoken.text} query={query} />»</p>
  const inside = <>
    {picture ? <>
      <div className={`tile-picture ${item.type === 'link' ? 'is-wide' : ''}`}>
        <img src={image} alt="" loading="lazy" onError={() => setBroken(true)} />
        {item.type === 'video' && <span className="tile-play"><svg viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2 0.500v11l9-5.500z" /></svg></span>}
      </div>
      <div className="tile-body"><h3><Highlight text={title} query={query} /></h3><p className="tile-meta mt-1">{[date, item.owner_name].filter(Boolean).join(' · ')}</p>{spoken}</div>
    </> : <div className="tile-text" style={{ '--h': topicHue(item.topics) }}>
      <h3><Highlight text={title} query={query} /></h3>
      {item.excerpt && !archived && item.excerpt.trim() !== title && !spoken && <p><Highlight text={item.excerpt} query={query} /></p>}
      {spoken}
      <span className="tile-meta">{meta}</span>
    </div>}
  </>
  return <div className="tile">
    {item.url ? <a className="tile-open" href={item.url} target="_blank" rel="noopener noreferrer" draggable={false} {...press}>{inside}</a>
      : <Link className="tile-open" to={`/wissen/${item.type}/${item.id}${query ? `?q=${encodeURIComponent(query)}` : ''}`} draggable={false} {...press}>{inside}</Link>}
    <button className="tile-options" aria-label={`Optionen zu ${title}`} onClick={() => onMenu(item)}><HubIcon name="more" /></button>
  </div>
}

const HINT = 'wissen.pressHint'
const seen = () => { try { return !!localStorage.getItem(HINT) } catch { return true } }

export default function WissenPage() {
  const navigate = useNavigate()
  const start = useRef(remembered?.epoch === accountEpoch ? remembered : null).current
  const epoch = useRef(accountEpoch).current
  const [query, setQuery] = useState(start?.query || '')
  const [topic, setTopic] = useState(start?.topic || null)
  const [owner, setOwner] = useState(start?.owner || null)
  const [people, setPeople] = useState(start?.people || [])
  const [result, setResult] = useState(start?.result || empty)
  const [shownQuery, setShownQuery] = useState(start?.query || '')
  const [images, setImages] = useState({})
  const [menu, setMenu] = useState(null)
  const [hint, setHint] = useState(() => !seen())
  const learned = useCallback(() => { try { localStorage.setItem(HINT, '1') } catch {} setHint(false) }, [])
  const openMenu = useCallback(item => { setMenu(item); learned() }, [learned])
  const closeMenu = useCallback(() => setMenu(null), [])
  const [loading, setLoading] = useState(!start)
  const [error, setError] = useState('')
  const run = useRef(0), asked = useRef(null), reading = useRef(false), more = useRef(null), loadingMore = useRef(false)
  const columns = useColumns()
  const state = useRef(null)
  state.current = { query, topic, owner, people, result }

  const fetchList = useCallback(async (text, chosen, person) => {
    const ticket = ++run.current
    setLoading(true); setError(''); reading.current = false
    try {
      const data = await library.list({ query: text, topic: chosen, owner: person })
      if (ticket === run.current) { setResult({ ...empty, ...data }); setShownQuery(text) }
    } catch (e) { if (ticket === run.current) setError(e.message) }
    finally { if (ticket === run.current) setLoading(false) }
  }, [])

  // Beim Zurückkommen im Hintergrund auffrischen: Neues kommt oben dazu, der Ort bleibt, Fehler stören nicht.
  const refresh = useCallback(async (retry = true) => {
    const ticket = run.current
    const { query: text, topic: chosen, owner: person } = state.current
    reading.current = true
    try {
      const data = await library.list({ query: text, topic: chosen, owner: person })
      if (ticket !== run.current) return
      reading.current = false
      setResult(old => {
        const fresh = new Set(data.items.map(item => item.id))
        // Nur anhängen, wenn beides aneinander anschliesst; sonst fehlte etwas dazwischen.
        const deeper = old.items.length > data.items.length && data.has_more && old.items.some(item => fresh.has(item.id))
        return { ...empty, ...data, items: deeper ? [...data.items, ...old.items.filter(item => !fresh.has(item.id))] : data.items, has_more: deeper ? old.has_more : data.has_more }
      })
      setError('')
    } catch { if (retry) setTimeout(() => { if (ticket === run.current) refresh(false) }, 2000) } // Das Netz ist nach dem Aufwachen oft noch nicht da.
  }, [])
  // Nach dem Bearbeiten: die Karte sofort nachführen, dann alles bisher Geladene neu lesen. Der Ort bleibt.
  const edited = useCallback(async (item, patch) => {
    setResult(old => ({ ...old, items: old.items.flatMap(other => other.id !== item.id ? [other] : patch ? [{ ...other, ...patch }] : []) }))
    const ticket = ++run.current
    setLoading(false); reading.current = true
    const { query: text, topic: chosen, owner: person, result: { items: { length: shown } } } = state.current
    try {
      let head, data, items = []
      do {
        data = await library.list({ query: text, topic: chosen, owner: person, offset: items.length })
        if (ticket !== run.current) return
        head ??= data
        items = [...items, ...data.items]
      } while (data.has_more && data.items.length && items.length < shown)
      reading.current = false
      setResult({ ...empty, ...head, has_more: data.has_more, items: [...new Map(items.map(entry => [entry.id, entry])).values()] })
      setShownQuery(text)
    } catch (e) { if (ticket === run.current) setError(e.message) }
  }, [])

  useEffect(() => { if (new URLSearchParams(window.location.search).get('open') === 'health') navigate('/health', { replace: true, state: { reminder: true } }) }, [navigate])
  useEffect(() => {
    // Ein zweiter Lauf mit derselben Auswahl (StrictMode) ist keine Änderung und darf nicht nach oben springen.
    const wish = JSON.stringify([query, topic, owner]), before = asked.current
    asked.current = wish
    if (before === wish) return
    if (before === null) {
      if (start) { requestAnimationFrame(() => window.scrollTo(0, start.scroll)); if (start.stale) fetchList(query, topic, owner); else if (start.returned) refresh(); return }
      fetchList(query, topic, owner); return
    }
    const wait = setTimeout(() => { window.scrollTo(0, 0); fetchList(query, topic, owner) }, 250)
    return () => clearTimeout(wait)
  }, [query, topic, owner]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onLibraryChange(() => fetchList(query, topic, owner)), [query, topic, owner, fetchList])
  useEffect(() => onLibraryReturn(() => refresh()), [refresh])
  useEffect(() => { let alive = true; loadPeople().then(found => alive && setPeople(found)).catch(() => {}); return () => { alive = false } }, [])

  // Bilder zu neuen Einträgen holen; die Adressen sind einen Tag gültig.
  useEffect(() => {
    let alive = true
    const keys = result.items.map(pictureKey).filter(Boolean)
    if (keys.length) pictures(keys, found => alive && setImages(found)).catch(() => {})
    return () => { alive = false }
  }, [result.items])

  useEffect(() => {
    let scroll = window.scrollY
    const note = () => { if (window.location.pathname.replace(/\/$/, '') === '/knowledge-vault') scroll = window.scrollY }
    window.addEventListener('scroll', note, { passive: true })
    // `returned`: ein abgebrochenes Auffrischen holt die Rückkehr nach.
    return () => { window.removeEventListener('scroll', note); remembered = state.current.result.items.length || state.current.owner ? { ...state.current, scroll, epoch, returned: reading.current } : null }
  }, [])

  const loadMore = useCallback(async () => {
    if (loadingMore.current) return
    loadingMore.current = true
    const ticket = run.current
    try {
      const { result: now, query: text, topic: chosen, owner: person } = state.current
      const data = await library.list({ query: text, topic: chosen, owner: person, offset: now.items.length })
      if (ticket === run.current) setResult(old => {
        const have = new Set(old.items.map(item => item.id))
        return { ...old, has_more: data.has_more, items: [...old.items, ...data.items.filter(item => !have.has(item.id))] }
      })
    } catch (e) { setError(e.message) } finally { loadingMore.current = false }
  }, [])
  useEffect(() => {
    if (!more.current || !result.has_more || loading) return
    const watch = new IntersectionObserver(seen => { if (seen[0].isIntersecting) loadMore() }, { rootMargin: '900px' })
    watch.observe(more.current)
    return () => watch.disconnect()
  }, [result.items.length, result.has_more, loading, loadMore])

  const wall = Array.from({ length: columns }, (_, c) => result.items.filter((_, i) => i % columns === c))
  const searching = !!shownQuery.trim()
  const person = people.find(p => p.id === owner)
  return <div className="wissen">
    <h1 className="sr-only">Wissen</h1>
    <div className="wissen-top">
      <form role="search" className="wissen-search" onSubmit={event => { event.preventDefault(); document.activeElement?.blur() }}>
        <HubIcon name="search" />
        <input type="search" enterKeyHint="search" autoComplete="off" aria-label="Wissen durchsuchen" placeholder="Suchen, z. B. Rücken" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button type="button" aria-label="Suche löschen" onClick={() => setQuery('')}><HubIcon name="close" /></button>}
      </form>
      {people.length > 0 && <div className="wissen-people" role="group" aria-label="Wessen Wissen">
        {[{ id: null, name: 'Alle' }, ...people].map(p => <button key={p.id || 'alle'} aria-pressed={owner === p.id} onClick={() => setOwner(p.id)}>{p.name}</button>)}
      </div>}
      {(result.topics.length > 0 || topic) && <div className="wissen-chips" role="group" aria-label="Themen">
        <button className="chip" aria-pressed={!topic} onClick={() => setTopic(null)}>Alles</button>
        {[...(topic && !result.topics.some(t => t.name === topic) ? [{ name: topic, count: 0 }] : []), ...result.topics].map(t =>
          <button key={t.name} className="chip" aria-pressed={topic === t.name} onClick={() => setTopic(topic === t.name ? null : t.name)}>{t.name}<small>{t.count}</small></button>)}
      </div>}
    </div>
    {!searching && !topic && !owner && <AiPrompt />}
    {hint && result.items.length > 0 && <div className="wissen-hint" role="note"><p>Tippen öffnet den Link. <strong>Lange drücken</strong> zeigt Details und Bearbeiten.</p><button onClick={learned}>Verstanden</button></div>}
    {error && <div role="alert" className="hub-feedback-error mt-3 flex items-center justify-between gap-3"><span>{error}</span><button className="font-semibold min-h-[44px]" onClick={() => fetchList(query, topic, owner)}>Neu laden</button></div>}
    {searching && !loading && result.total > 0 && <p className="text-sm text-muted mt-2" role="status">{result.fuzzy ? `Nichts Genaues zu «${shownQuery}». Das kommt dem am nächsten:` : `${result.total} Treffer zu «${shownQuery}»`}</p>}
    {loading && !result.items.length ? <div className="wall" aria-label="Lädt">{Array.from({ length: columns }, (_, c) => <div key={c}>{[220, 160, 240].map((height, i) => <div key={i} className="skeleton" style={{ height: height + (c % 2) * 30 }} />)}</div>)}</div>
      : result.items.length ? <div className="wall" style={{ opacity: loading ? .55 : 1 }}>{wall.map((column, c) => <div key={c}>{column.map(item => <Tile key={item.id} item={item} image={images[pictureKey(item)]} query={shownQuery} onMenu={openMenu} />)}</div>)}</div>
      : !error && !loading && <div className="text-center py-16 px-6 text-muted">
        <p className="text-fg font-semibold text-lg">{searching ? `Nichts zu «${shownQuery}» ${person ? `bei ${person.name} ` : ''}gefunden` : topic ? 'Hier ist noch nichts' : person && !person.mine ? `Von ${person.name} ist hier noch nichts` : 'Noch nichts gemerkt'}</p>
        <p className="mt-2">{searching ? 'Versuch es mit einem anderen oder kürzeren Wort.' : person && !person.mine ? `Sobald ${person.name} etwas merkt und mit dir teilt, erscheint es hier.` : 'Tippe unten auf das Plus und füge einen Link ein.'}</p>
      </div>}
    {result.has_more && <div ref={more} className="py-8 text-center"><button className="hub-secondary-button" onClick={loadMore}>Mehr anzeigen</button></div>}
    {menu && <TileMenu item={menu} query={shownQuery} onClose={closeMenu} onEdited={edited} />}
  </div>
}
