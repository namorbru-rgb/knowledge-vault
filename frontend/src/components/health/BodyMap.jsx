import { bodyRegions } from '../../lib/bodyRegions'

// Ansicht von vorn: die rechte Körperseite der Person liegt links im Bild.
// Ist die Seite nicht bekannt, sind beide markiert: ein einzelner Punkt würde eine Seite behaupten.
function positions({ region, side }) {
  const at = bodyRegions[region]?.at
  if (!at) return []
  const [x, y] = at
  if (!side && x === 50) return [at]
  const offset = Math.abs(50 - x) || 7
  return [...(side !== 'links' ? [[50 - offset, y]] : []), ...(side !== 'rechts' ? [[50 + offset, y]] : [])]
}

export default function BodyMap({ spots, selected, onSelect }) {
  const placed = spots.map(spot => ({ ...spot, at: positions(spot) })).filter(spot => spot.at.length)
  if (!placed.length) return null
  return <svg viewBox="0 0 100 220" className="w-28 shrink-0 self-start" role="group" aria-label="Wo am Körper">
    <g className="text-muted" fill="currentColor" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" opacity=".22">
      <ellipse cx="50" cy="15" rx="10.5" ry="12.5" stroke="none" />
      <path d="M46 26h8v8h-8z" stroke="none" />
      <path d="M36 38h28l-3 34 4 28H35l4-28z" strokeWidth="6" />
      <path d="M32 41 22 72l-8 30" fill="none" strokeWidth="9" />
      <path d="m68 41 10 31 8 30" fill="none" strokeWidth="9" />
      <path d="m41 102-1 50v46l-3 7" fill="none" strokeWidth="13" />
      <path d="m59 102 1 50v46l3 7" fill="none" strokeWidth="13" />
    </g>
    {placed.map(spot => {
      const label = `${spot.region}${spot.side ? ` ${spot.side}` : ''}`
      const active = selected === spot.key
      const toggle = () => onSelect(active ? null : spot.key)
      return <g key={spot.key} role="button" tabIndex={0} aria-label={label} aria-pressed={active}
        className="cursor-pointer text-red-600 outline-none focus-visible:text-blue-600" onClick={toggle}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() } }}>
        {spot.at.map(([x, y]) => <g key={x}>
          <circle cx={x} cy={y} r="13" fill="transparent" />
          <circle cx={x} cy={y} r={active ? 9 : 7} fill="currentColor" opacity=".25" />
          <circle cx={x} cy={y} r="3.6" fill="currentColor" opacity={spot.at.length > 1 ? 0.5 : 1} />
        </g>)}
      </g>
    })}
  </svg>
}
