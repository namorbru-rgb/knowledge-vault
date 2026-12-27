import { useState } from 'react'
import { labGroups, recordState } from '../../lib/careRecords'

function Stand({ at, prefix = 'Stand' }) {
  const { label, old } = recordState(at)
  return <span className="text-sm text-muted">{prefix} {label}{old && <strong className="ml-2 rounded-full bg-elevated px-2 py-0.5 text-xs font-medium">kann überholt sein</strong>}</span>
}

function Labs({ labs }) {
  const [limit, setLimit] = useState(8)
  const groups = labGroups(labs)
  return <>
    {groups.slice(0, limit).map(({ key, name, checked, values: [last, ...older] }) => <details key={key} className="border-b border-line py-2 last:border-0">
      <summary className="cursor-pointer">
        <strong className="break-words font-medium">{name}: {last.text}{last.level && ` (${last.level})`}</strong>
        <span className="block"><Stand at={last.at} /></span>
      </summary>
      <div className="space-y-1 pt-2 text-sm">
        {last.reference && <p className="text-muted">Normalbereich {last.reference}</p>}
        {!checked && <p className="text-muted">Von einem Foto abgelesen, nicht geprüft.</p>}
        {older.map((v, i) => <p key={i}>{recordState(v.at).label}: {v.text}{v.level && ` (${v.level})`}</p>)}
      </div>
    </details>)}
    {groups.length > limit && <button type="button" className="min-h-[44px] w-full text-sm text-blue-600" onClick={() => setLimit(limit + 30)}>Mehr Werte anzeigen ({groups.length - limit})</button>}
  </>
}

const Part = ({ title, count, children }) => (count ? <details className="border-t border-line first-of-type:border-0">
  <summary className="flex min-h-[48px] cursor-pointer items-center justify-between font-medium">{title}<span className="rounded-full bg-elevated px-2.5 py-1 text-xs">{count}</span></summary>
  <div className="pb-3">{children}</div>
</details> : null)

export default function CareRecords({ records, onOpen }) {
  const { labs, medications, files, summary } = records
  if (!labs.length && !medications.length && !files.length && !summary?.text) return null
  return <section className="hub-card" aria-labelledby="records-heading">
    <h2 id="records-heading" className="text-lg font-semibold">Unterlagen</h2>
    <p className="mb-2 text-sm text-muted">Direkt aus Supabase. Neues erscheint von selbst.</p>
    {summary?.text && <div className="space-y-1 pb-3">
      <Stand at={summary.updated_at} prefix="Zusammenfassung vom" />
      <p className="whitespace-pre-wrap break-words text-sm">{summary.text}</p>
    </div>}
    <Part title="Laborwerte" count={labGroups(labs).length}><Labs labs={labs} /></Part>
    <Part title="Medikamente laut Akte" count={medications.length}>
      <p className="text-sm text-muted">Das ist kein aktueller Medikamentenplan. Es gilt, was die Klinik verordnet.</p>
      {medications.map((m, i) => <div key={i} className="border-b border-line py-2 last:border-0">
        <strong className="block break-words font-medium">{m.name}{!m.active && ' (abgesetzt)'}</strong>
        {(m.dosage || m.frequency || m.indication) && <span className="block text-sm">{[m.dosage, m.frequency, m.indication].filter(Boolean).join(' · ')}</span>}
        <Stand at={m.recorded_at} />
      </div>)}
    </Part>
    <Part title="Dateien" count={files.length}>
      {files.map(f => <button key={f.path} type="button" className="block min-h-[44px] w-full border-b border-line py-2 text-left last:border-0" onClick={() => onOpen(f)}>
        <span className="block break-words font-medium text-blue-600">{f.name.replace(/\.[^.]+$/, '').replaceAll('_', ' ')}</span>
        <span className="text-sm text-muted">Abgelegt am {recordState(f.added_at).label}</span>
      </button>)}
    </Part>
  </section>
}
