import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import HubIcon from '../components/HubIcon'
import FactCheck from '../components/FactCheck'
import Highlight, { words } from '../components/Highlight'
import { splitOriginal, splitSpeech } from '../lib/original'
import { loadPeople } from './WissenPage'
import { TOPICS, canMove, change, forget, handTo, library, libraryChanged, photoUrl, pictureKey, pictures, savedOn, sourceName, titleOf, topicHue } from '../lib/library'
import { transcriptMessage } from '../lib/transcriptStatus'

// Fasst die kurzen Untertitel-Stücke zu lesbaren Absätzen zusammen.
export function paragraphs(segments) {
  const out = []
  let text = ''
  for (const segment of segments) {
    text = `${text} ${segment.text.trim()}`.trim()
    if ((text.length > 260 && /[.!?…]$/.test(text)) || text.length > 520) { out.push(text); text = '' }
  }
  if (text) out.push(text)
  return out
}

export default function WissenItemPage() {
  const { type, id } = useParams()
  const [params] = useSearchParams()
  const query = params.get('q') || ''
  const navigate = useNavigate()
  const { key } = useLocation()
  const [item, setItem] = useState(null)
  const [image, setImage] = useState('')
  const [state, setState] = useState('loading')
  const [note, setNote] = useState('')
  const [noteState, setNoteState] = useState('')
  const [title, setTitle] = useState('')
  const [error, setError] = useState('')
  const [people, setPeople] = useState([])
  const [moving, setMoving] = useState(false)
  const pending = useRef(null), saving = useRef(null)
  const field = type === 'note' ? 'content' : 'notes'

  useEffect(() => {
    let alive = true
    setState('loading'); setImage('')
    library.item(type, id).then(async data => {
      if (!alive) return
      if (!data) { setState('missing'); return }
      setItem(data); setNote(data[field] || ''); setTitle(data.title || ''); setState('ready')
      const url = data.storage_path ? await photoUrl(data.storage_path) : pictureKey(data) ? (await pictures([pictureKey(data)]))[pictureKey(data)] : ''
      if (alive) setImage(url || '')
    }).catch(e => { if (alive) { setError(e.message); setState('missing') } })
    return () => { alive = false }
  }, [type, id, field])

  useEffect(() => { let alive = true; loadPeople().then(found => alive && setPeople(found)).catch(() => {}); return () => { alive = false } }, [])

  // Notizen speichern sich selbst, auch beim Verlassen der Seite.
  function flush() {
    if (!pending.current) return
    const { timer, entry, patch } = pending.current
    clearTimeout(timer); pending.current = null
    saving.current = change(entry, patch).then(() => { setNoteState('Gespeichert'); libraryChanged(); return true })
      .catch(e => { pending.current ??= { entry, patch, timer: null }; setNoteState(e.message); return false })
    return saving.current
  }
  useEffect(() => () => { flush() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  function write(value) {
    setNote(value)
    clearTimeout(pending.current?.timer); pending.current = null
    if (type === 'note' && !value.trim()) { setNoteState('Leere Notizen werden nicht gespeichert.'); return }
    setNoteState('')
    pending.current = { entry: item, patch: { [field]: type === 'note' ? value : value.trim() || null }, timer: setTimeout(flush, 900) }
  }
  async function save(patch, local = patch) {
    setError('')
    try { await change(item, patch); setItem(old => ({ ...old, ...local })); libraryChanged() } catch (e) { setError(e.message) }
  }
  async function hand(person) {
    setMoving(true); setError('')
    try {
      // Das Antippen des Knopfs verlässt das Notizfeld; dann ist das Speichern schon unterwegs.
      await saving.current
      if (pending.current && !(await flush())) throw new Error('Deine Notiz konnte nicht gespeichert werden. Bitte nochmals versuchen.')
      await handTo(item, person); libraryChanged(); navigate('/', { replace: true })
    } catch (e) { setError(e.message); setMoving(false) }
  }
  async function remove() {
    if (!window.confirm('Diesen Eintrag endgültig löschen?')) return
    try { clearTimeout(pending.current?.timer); pending.current = null; await forget(item); libraryChanged(); navigate('/', { replace: true }) }
    catch { setError('Löschen hat nicht geklappt. Bitte nochmals versuchen.') }
  }

  const speech = useMemo(() => splitSpeech(item?.segments), [item?.segments])
  const transcript = useMemo(() => paragraphs(speech.german), [speech])
  const spokenOriginal = useMemo(() => paragraphs(speech.original), [speech])
  const wanted = words(query)
  const fold = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const hitIndex = wanted.length ? transcript.findIndex(text => wanted.some(word => fold(text).includes(word))) : -1
  const [open, setOpen] = useState(false)
  useEffect(() => { setOpen(hitIndex > 1) }, [hitIndex, id])

  const back = <button className="icon-button -ml-2" aria-label="Zurück" onClick={() => (key === 'default' ? navigate('/') : navigate(-1))}><HubIcon name="back" /></button>
  if (state !== 'ready') return <div className="hub-page">{back}{state === 'loading' ? <div className="skeleton mt-3" style={{ height: 320 }} aria-label="Lädt" /> : <p role="alert" className="text-muted py-10 text-center">{error || 'Diesen Eintrag gibt es nicht mehr.'}</p>}</div>

  const heading = titleOf(item)
  const source = sourceName(item.url)
  const { text: german, language, original } = splitOriginal(item.description)
  const description = german.trim() !== item.title?.trim() ? german : ''
  const inOriginal = language && wanted.length > 0 && !wanted.some(word => fold(`${heading} ${german}`).includes(word)) && wanted.some(word => fold(original).includes(word))
  const long = transcript.length > 3 && !open
  return <article className="hub-page !max-w-2xl space-y-5">
    <div className="flex items-center gap-1">{back}<span className="text-sm text-muted">{[source, savedOn(item), !item.mine && `von ${item.owner_name}`].filter(Boolean).join(' · ')}</span></div>

    {image && (item.url
      ? <a href={item.url} target="_blank" rel="noopener noreferrer" className="block relative rounded-3xl overflow-hidden bg-elevated" aria-label={`Bei ${source} öffnen`}>
        <img src={image} alt="" className="w-full max-h-[58vh] object-cover" onError={() => setImage('')} />
        {type === 'video' && <span className="absolute inset-0 m-auto w-[72px] h-[72px] rounded-full grid place-items-center text-white bg-black/55"><svg viewBox="0 0 12 12" width="28" fill="currentColor" className="ml-1" aria-hidden="true"><path d="M2 0.500v11l9-5.500z" /></svg></span>}
      </a>
      : <img src={image} alt={heading} className="w-full rounded-3xl" />)}

    {type !== 'note' && <h1 className="text-[23px] leading-snug font-bold break-words"><Highlight text={heading} query={query} /></h1>}
    {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer" className="hub-button flex items-center justify-center">{type === 'video' ? `Video bei ${source} ansehen` : `${source} öffnen`}</a>}
    <FactCheck item={item} />
    {description && <div className="reading whitespace-pre-line"><Highlight text={description} query={query} /></div>}
    {language && <details className="hub-more" open={inOriginal || undefined}><summary>Original auf {language}</summary><div className="reading whitespace-pre-line mt-3"><Highlight text={original} query={query} /></div></details>}

    {type === 'photo' ? null : item.mine ? <section>
      <label htmlFor="note" className={type === 'note' ? 'sr-only' : 'font-semibold text-lg'}>{type === 'note' ? 'Notiz' : 'Meine Notiz'}</label>
      <textarea id="note" className="sheet-field mt-2 !bg-surface" style={type === 'note' ? { minHeight: '45vh', background: `hsl(${topicHue(item.topics)} 34% 50% / .09)` } : { minHeight: 84 }} value={note} onChange={event => write(event.target.value)} onBlur={flush} placeholder="Was ist dir daran wichtig?" />
      <p className="text-sm text-muted h-5" role="status">{noteState}</p>
    </section> : note && <section><h2 className="font-semibold text-lg">Notiz von {item.owner_name}</h2><p className="reading whitespace-pre-line mt-2">{note}</p></section>}

    {type === 'video' && item.segments && <section>
      <h2 className="font-semibold text-lg mb-2">Was im Video gesagt wird</h2>
      {transcript.length ? <>
        <div className="reading">{(long ? transcript.slice(0, 2) : transcript).map((text, i) => <p key={i}><Highlight text={text} query={query} /></p>)}</div>
        {long && <button className="hub-secondary-button mt-3" onClick={() => setOpen(true)}>Ganzen Text zeigen</button>}
        {speech.language && <details className="hub-more" open={(wanted.length > 0 && hitIndex < 0 && spokenOriginal.some(text => wanted.some(word => fold(text).includes(word)))) || undefined}><summary>Gesprochen auf {speech.language}</summary><div className="reading mt-3">{spokenOriginal.map((text, i) => <p key={i}><Highlight text={text} query={query} /></p>)}</div></details>}
      </> : <p className="text-muted">{transcriptMessage(item)}</p>}
    </section>}
    {type === 'link' && item.main_text && <details className="hub-more"><summary>Text der Seite lesen</summary><div className="reading whitespace-pre-line mt-3"><Highlight text={item.main_text} query={query} /></div></details>}

    {item.mine && item.topics && <section>
      <h2 className="font-semibold text-lg mb-2">Themen</h2>
      <div className="flex flex-wrap gap-2">{TOPICS.map(name => {
        const on = (item.topics || []).includes(name)
        return <button key={name} className="chip" aria-pressed={on} onClick={() => { const topics = on ? item.topics.filter(t => t !== name) : [...(item.topics || []), name]; save({ topics, topics_fixed: true }, { topics }) }}>{name}</button>
      })}</div>
    </section>}
    {error && <p role="alert" className="hub-feedback-error">{error}</p>}
    {item.mine && <div className="flex flex-wrap gap-3 pt-2">
      {type !== 'note' && <details className="hub-more flex-1 min-w-[12rem]"><summary>Titel ändern</summary>
        <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); save({ [type === 'photo' ? 'description' : 'title']: title.trim() || (type === 'photo' ? null : item.url) }, { title: title.trim() || null }) }}>
          <input className="hub-input" aria-label="Titel" maxLength={300} value={title} onChange={event => setTitle(event.target.value)} />
          <button className="hub-button">Speichern</button>
        </form></details>}
      {canMove(item) && people.filter(person => !person.mine).map(person => <button key={person.id} className="hub-secondary-button" disabled={moving} onClick={() => hand(person)}>Zu {person.name} verschieben</button>)}
      <button className="hub-secondary-button !text-red-700 dark:!text-red-300" onClick={remove}>Löschen</button>
    </div>}
  </article>
}
