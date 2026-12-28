import { coverOf, coverSource } from '../lib/cover'
import { sourceName } from '../lib/library'

const M = {
  shield: 'M12 3l7.5 2.8v5.4c0 4.7-3.1 8-7.5 9.8-4.4-1.8-7.5-5.1-7.5-9.8V5.8zM9 11.8l2.2 2.2 4-4.2',
  chart: 'M4 4v16h16M7.5 15.5l3.5-4.5 3 2.5 5-7M15.5 6.5H19V10',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  bolt: 'M13 3L5 13.5h6L10 21l8.5-11H12.5z',
  pot: 'M5 10h14v6.5a3.5 3.5 0 01-3.5 3.5h-7A3.5 3.5 0 015 16.5zM3 10h18M9 7c-1-1.2 1-2 0-3.5M13.5 7c-1-1.2 1-2 0-3.5',
  leaf: 'M5 19C4 10 9 4.5 20 4c0 10-4.5 15.5-12.5 14M5 20c1.5-4.5 4.5-7.5 9-9.5',
  stretch: 'M12 6.2a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM5 5l4 4h6l4-4M9.5 9v5.5L7 21M14.5 9v5.5L17 21M9.5 14.5h5',
  heart: 'M12 20S4 15 4 9.2A4.2 4.2 0 0112 7.3a4.2 4.2 0 018 1.9C20 15 12 20 12 20z',
  scissors: 'M6.5 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM6.5 20a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM8.6 7.9L20 17M8.6 16.1L20 7',
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5.5h4V20',
  smile: 'M12 21a9 9 0 100-18 9 9 0 000 18zM8.5 14c1.8 2.6 5.2 2.6 7 0M9 9.5v.1M15 9.5v.1',
  picture: 'M4 5h16v14H4zM4 16l4.5-4.5 3.5 3.5 3-2.5 5 4M15.5 9.5v.1',
  play: 'M12 21a9 9 0 100-18 9 9 0 000 18zM10 8.5v7l5.5-3.5z',
  wave: 'M4 10v4M8 7v10M12 4v16M16 8v8M20 10.5v3',
  book: 'M12 6.5C10 5 7 4.5 4 5v13.5c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5V20',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
  nodes: 'M12 8.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM5.5 20a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM18.5 20a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM10.7 8.2l-4 7M13.3 8.2l4 7M8 17.5h8',
  spark: 'M11 4l1.9 5.1L18 11l-5.1 1.9L11 18l-1.9-5.1L4 11l5.1-1.9zM18.5 15.5v5M16 18h5',
  note: 'M5 19l1-4L16.5 4.5l3 3L9 18zM14 7l3 3M13 20h7',
  link: 'M10 14a4 4 0 005.7 0l3-3A4 4 0 0013 5.3l-1 1M14 10a4 4 0 00-5.7 0l-3 3A4 4 0 0011 18.7l1-1',
}
const SHAPES = [
  c => <><circle cx="168" cy="40" r="78" fill={c} opacity=".5" /><circle cx="24" cy="214" r="62" fill={c} opacity=".28" /></>,
  c => <><path d="M-10 170Q60 120 110 170T220 150V260H-10z" fill={c} opacity=".42" /><path d="M-10 205Q50 165 110 205T220 190V260H-10z" fill={c} opacity=".35" /></>,
  c => <><circle cx="100" cy="125" r="112" fill="none" stroke={c} strokeWidth="16" opacity=".3" /><circle cx="100" cy="125" r="78" fill={c} opacity=".38" /></>,
  c => <><rect x="96" y="-50" width="150" height="150" rx="34" transform="rotate(24 170 25)" fill={c} opacity=".45" /><rect x="-60" y="160" width="130" height="130" rx="30" transform="rotate(24 5 225)" fill={c} opacity=".32" /></>,
]
/** Titelbild ohne Kosten und ohne Netz: Farbe, Form und Motiv gehören fest zum Eintrag. */
export default function Cover({ item }) {
  const { motif, palette: [dark, light, accent], shape, turn } = coverOf(item)
  const paint = `cover-${item.id}`, source = coverSource(item.url, sourceName(item.url))
  return <div className="cover" data-motif={motif}>
    <svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id={paint} gradientTransform={`rotate(${30 + turn % 60})`}><stop stopColor={light} /><stop offset="1" stopColor={dark} /></linearGradient></defs>
      <rect width="200" height="250" fill={`url(#${paint})`} />
      {SHAPES[shape](shape % 2 ? dark : light)}
      <g transform="translate(58 83) scale(3.5)" fill="none" stroke={accent} strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round"><path d={M[motif]} /></g>
    </svg>
    {source && <span className="cover-source">{source}</span>}
  </div>
}
