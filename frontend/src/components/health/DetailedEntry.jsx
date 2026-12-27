import { useEffect, useRef, useState } from 'react'
import { family, kinds, symptomCatalog, localDay, localDateTime } from '../../lib/family'
import { buildSymptomPeriod } from '../../lib/symptomPeriod'

const quickActions = [
  { id:'symptom', title:'Beschwerde genau', icon:'♡', subtitle:'Mit Zeitraum und Stärke' },
  { id:'doses', title:'Einnahmen abhaken', icon:'✓', subtitle:'Heute erledigt?' },
  { id:'medication', title:'Präparat einrichten', icon:'+', subtitle:'Nur einmal anlegen' },
  { id:'nutrition', title:'Ernährung', icon:'◌', subtitle:'Mahlzeit festhalten' },
  { id:'advanced', title:'Arztbesuch, Vorfall', icon:'✎', subtitle:'Oder Untersuchung' },
]
const advancedKinds = ['visit','case','examination','hospital','prescription','reminder']
const mealSuggestions = ['Frühstück','Mittagessen','Abendessen','Zwischenmahlzeit','Wasser']
export const detailedModes = quickActions.map(action=>action.id)

// Ausführliche Formulare für alles, was über den schnellen Satz hinausgeht.
export default function DetailedEntry({ mode, setMode, selected, rows, intakeEvents, onToggleDose, reload, onSaved }) {
  const personId=selected?.id
  const [advancedKind,setAdvancedKind] = useState('visit')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [title,setTitle] = useState(mode==='symptom'?symptomCatalog[0]:'')
  const [notes,setNotes] = useState('')
  const [intensity,setIntensity] = useState(5)
  const [at,setAt] = useState(localDateTime())
  // The date range is deliberately visible for symptoms, including past events.
  const [symptomFromDate,setSymptomFromDate] = useState(localDay())
  const [symptomUntilMode,setSymptomUntilMode] = useState('same')
  const [symptomToDate,setSymptomToDate] = useState('')
  const [symptomUseTime,setSymptomUseTime] = useState(false)
  const [symptomFromTime,setSymptomFromTime] = useState('')
  const [symptomToTime,setSymptomToTime] = useState('')
  const [dose,setDose] = useState('')
  const [slot1,setSlot1] = useState('08:00')
  const [slot2,setSlot2] = useState('')
  const [category,setCategory] = useState('Vitamin')
  const [favorite,setFavorite] = useState(false)
  const [dictating,setDictating] = useState(false)
  const speech = useRef(null)

  useEffect(()=>()=>speech.current?.abort(),[])
  function chooseMode(next) {
    setMode(next);onSaved('');setError('')
    setTitle(next==='symptom'?symptomCatalog[0]:'')
  }
  const checked=intakeEvents.filter(e=>e.taken).length
  const symptomNames=[
    ...new Set([...symptomCatalog.filter(s=>s!=='Andere Beschwerde'),
      ...rows.filter(r=>r.kind==='symptom').map(r=>r.title)]),
  ].slice(0,14)
  const favoriteFoods=[
    ...new Set(rows.filter(r=>r.kind==='nutrition'&&r.details?.favorite).map(r=>r.title)),
  ].slice(0,6)

  async function save(event) {
    event.preventDefault()
    if(!selected)return setError('Bitte zuerst ein Familienmitglied auswählen.')
    const kind=mode==='advanced'?advancedKind:mode
    const label=String(title||'').trim()
    if(!label)return setError('Bitte eine Beschwerde oder einen Namen auswählen.')
    let details={notes:notes.trim()}
    if(kind==='medication'){
      const slots=[slot1,slot2].filter(Boolean)
      if(!dose.trim()||!slots.length)return setError('Dosierung und Einnahmezeit fehlen.')
      details={...details,dosage:dose.trim(),slots:[...new Set(slots)],category}
    }
    if(kind==='nutrition')details={...details,favorite}
    setBusy(true);setError('');onSaved('')
    try {
      const period = kind==='symptom' ? buildSymptomPeriod({
        fromDate:symptomFromDate, untilMode:symptomUntilMode,
        untilDate:symptomToDate, useTime:symptomUseTime,
        fromTime:symptomFromTime, untilTime:symptomToTime,
      }) : null
      await family.createForPerson({
        person_id:personId,kind,title:label,
        occurred_at:period?.occurred_at || new Date(at).toISOString(),
        intensity:kind==='symptom'?Number(intensity):null,
        details:{ ...details,...(period?.details || {}) },
      })
      await reload()
      onSaved(`${label} für ${selected.name} gespeichert.`)
      setNotes('');setAt(localDateTime())
      if(kind==='nutrition')setTitle('')
      if(kind==='medication'){setTitle('');setDose('')}
    }catch(err){setError(err.message||'Speichern fehlgeschlagen.')}
    finally{setBusy(false)}
  }
  function dictate(){
    if(dictating){speech.current?.stop();return}
    const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition
    if(!Recognition){setError('Nutze die Mikrofontaste deiner iPhone-Tastatur für die Spracheingabe.');return}
    const rec=new Recognition();speech.current=rec;rec.lang='de-CH';rec.continuous=false
    rec.onresult=event=>setNotes(old=>[old,event.results[0][0].transcript].filter(Boolean).join(' ').trim())
    rec.onend=()=>setDictating(false)
    rec.onerror=()=>{setDictating(false);setError('Spracheingabe nicht verfügbar. Du kannst die iPhone-Diktierfunktion verwenden.')}
    try{rec.start();setDictating(true)}catch{setError('Mikrofon nicht verfügbar.')}
  }
  return <div className="space-y-4">
    {error&&<p role="alert" className="hub-feedback-error">{error}</p>}
    <div className="hub-quick-actions">
      {quickActions.map(action=><button key={action.id} type="button" onClick={()=>chooseMode(action.id)}
        className={`hub-quick-action ${mode===action.id?'is-selected':''}`} aria-pressed={mode===action.id}>
        <span className="hub-quick-symbol">{action.icon}</span>
        <span><strong>{action.title}</strong><small>{action.subtitle}</small></span>
      </button>)}
    </div>
      {mode==='doses'&&<section className="hub-card space-y-3">
        <h2 className="text-lg font-semibold">Einnahmen heute · {selected?.name}</h2>
        {intakeEvents.length ? <>
          <p className="text-sm text-muted">{checked} von {intakeEvents.length} bestätigt</p>
          {intakeEvents.map(({row,slot,taken})=><label key={row.id+slot} className="hub-intake-item">
            <input type="checkbox" disabled={busy} checked={taken}
              onChange={()=>onToggleDose({row,slot,taken})}/>
            <span className="flex-1"><strong>{row.title}</strong><small>{row.details?.dosage} · {slot} Uhr</small></span>
            <span className={taken?'text-green-700 font-semibold':'text-muted'}>{taken?'Erledigt':'Offen'}</span>
          </label>)}
        </> : <>
          <p className="text-muted text-sm">Für {selected?.name} sind noch keine Einnahmen eingerichtet, auf die du Zugriff hast.</p>
          <button type="button" className="hub-button" onClick={()=>chooseMode('medication')}>Vitamin oder Medikament anlegen</button>
        </>}
      </section>}
      {mode!=='doses'&&<form onSubmit={save} className="hub-card space-y-4">
        <h2 className="text-lg font-semibold">{mode==='symptom'?'Welche Beschwerde?':
          mode==='medication'?'Präparat einmalig einrichten':
          mode==='nutrition'?'Was wurde gegessen?':'Weiteren Gesundheitseintrag erfassen'}</h2>
        {mode==='symptom'&&<>
          <div className="hub-choice-grid">
            {symptomNames.map(name=><button key={name} type="button" className={`hub-choice ${title===name?'is-selected':''}`}
              aria-pressed={title===name} onClick={()=>setTitle(name)}>{name}</button>)}
          </div>
          <label className="hub-label">Andere Beschwerde oder Bezeichnung
            <input className="hub-input" value={title} onChange={e=>setTitle(e.target.value)} maxLength={200} required/>
          </label>
          <div className="space-y-2">
            <div className="flex items-center justify-between"><label htmlFor="severity" className="font-semibold text-sm">Wie stark?</label><strong className="text-lg">{intensity} / 10</strong></div>
            <input id="severity" aria-label="Intensität" className="w-full" type="range" min="0" max="10"
              value={intensity} onChange={e=>setIntensity(Number(e.target.value))}/>
            <div className="flex justify-between text-xs text-muted"><span>Keine</span><span>Sehr stark</span></div>
          </div>
          <section className="rounded-xl border border-line p-3 space-y-3" aria-label="Beschwerdezeitraum">
            <h3 className="font-semibold">Wann war die Beschwerde?</h3>
            <p className="text-sm text-muted">Auch rückwirkend erfassen. Uhrzeiten sind freiwillig.</p>
            <label className="hub-label">Von (Datum)
              <input className="hub-input" type="date" required max={localDay()}
                value={symptomFromDate}
                onChange={e=>setSymptomFromDate(e.target.value)}/>
            </label>
            <label className="hub-label">Bis
              <select className="hub-input" aria-label="Ende der Beschwerde" value={symptomUntilMode}
                onChange={e=>setSymptomUntilMode(e.target.value)}>
                <option value="same">Am gleichen Tag</option>
                <option value="date">Anderes Enddatum wählen</option>
                <option value="ongoing">Dauert noch an</option>
              </select>
            </label>
            {symptomUntilMode==='date'&&<label className="hub-label">Bis (Datum)
              <input className="hub-input" type="date" required min={symptomFromDate} max={localDay()}
                value={symptomToDate} onChange={e=>setSymptomToDate(e.target.value)}/>
            </label>}
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" checked={symptomUseTime}
                onChange={e=>setSymptomUseTime(e.target.checked)}/>
              Uhrzeit ebenfalls erfassen
            </label>
            {symptomUseTime&&<div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="hub-label">Von (Uhrzeit)
                <input className="hub-input" type="time" required value={symptomFromTime}
                  onChange={e=>setSymptomFromTime(e.target.value)}/>
              </label>
              {symptomUntilMode!=='ongoing'&&<label className="hub-label">Bis (Uhrzeit)
                <input className="hub-input" type="time" required value={symptomToTime}
                  onChange={e=>setSymptomToTime(e.target.value)}/>
              </label>}
            </div>}
          </section>
        </>}
        {mode==='medication'&&<>
          <label className="hub-label">Was wird eingenommen?
            <input className="hub-input" placeholder="z. B. Magnesium" value={title} onChange={e=>setTitle(e.target.value)} required maxLength={200}/>
          </label>
          <div className="hub-person-picks">
            {['Vitamin','Supplement','Medikament'].map(c=><button key={c} type="button" className={`hub-person-pill ${category===c?'is-selected':''}`}
              onClick={()=>setCategory(c)} aria-pressed={category===c}>{c}</button>)}
          </div>
          <label className="hub-label">Dosierung
            <input className="hub-input" placeholder="z. B. 1 Kapsel" value={dose} onChange={e=>setDose(e.target.value)} required maxLength={120}/>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="hub-label">Uhrzeit<input className="hub-input" type="time" value={slot1} onChange={e=>setSlot1(e.target.value)} required/></label>
            <label className="hub-label">Zweite Uhrzeit (optional)<input className="hub-input" type="time" value={slot2} onChange={e=>setSlot2(e.target.value)}/></label>
          </div>
        </>}
        {mode==='nutrition'&&<>
          <div className="hub-choice-grid">
            {[...new Set([...favoriteFoods,...mealSuggestions])].map(food=><button key={food} type="button"
              className={`hub-choice ${title===food?'is-selected':''}`} aria-pressed={title===food}
              onClick={()=>setTitle(food)}>{food}</button>)}
          </div>
          <label className="hub-label">Mahlzeit oder Lebensmittel
            <input className="hub-input" placeholder="Einmal schreiben, später auswählen" value={title} onChange={e=>setTitle(e.target.value)} required maxLength={200}/>
          </label>
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" checked={favorite} onChange={e=>setFavorite(e.target.checked)}/>Für später merken</label>
        </>}
        {mode==='advanced'&&<>
          <label className="hub-label">Was möchtest du dokumentieren?
            <select className="hub-input" value={advancedKind} onChange={e=>setAdvancedKind(e.target.value)}>
              {advancedKinds.map(k=><option key={k} value={k}>{kinds[k]}</option>)}
            </select>
          </label>
          <label className="hub-label">Bezeichnung
            <input className="hub-input" placeholder="z. B. Arzttermin" required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)}/>
          </label>
        </>}
        <details className="hub-more">
          <summary>{mode==='symptom'?'Bemerkung oder Spracheingabe ergänzen (optional)':'Datum, Bemerkungen oder Spracheingabe ergänzen (optional)'}</summary>
          <div className="space-y-3 mt-3">
            {mode!=='symptom'&&<label className="hub-label">Datum und Uhrzeit
              <input className="hub-input" type="datetime-local" value={at} onChange={e=>setAt(e.target.value)} required/>
            </label>}
            <label className="hub-label">Bemerkung
              <textarea className="hub-input" rows="3" value={notes} onChange={e=>setNotes(e.target.value)}
                placeholder="Optional etwas dazu sagen oder schreiben"/>
            </label>
            <button type="button" className="hub-secondary-button" onClick={dictate}>{dictating?'Diktat beenden':'Mit Sprache ergänzen'}</button>
            <p className="text-xs text-muted">Je nach Browser erfolgt die Spracherkennung durch den Geräteanbieter.</p>
          </div>
        </details>
        <button className="hub-button w-full sm:w-auto" disabled={busy||!personId||!title.trim()}>
          {busy?'Speichere…':mode==='symptom'?'Beschwerde speichern':'Speichern'}
        </button>
      </form>}
  </div>
}
