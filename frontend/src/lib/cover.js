// Gestaltetes Titelbild für Einträge ohne eigenes Bild: Motiv nach Thema, Farbe und Form fest je Eintrag.
const MOTIFS = [
  // Reihenfolge zählt: das erste passende Motiv gewinnt. Gesucht wird am Wortanfang.
  ['shield', /\b(cve|sicherheit|security|malware|angriff|schutz|gestohlen|gefälscht|passw|phishing|honeytoken|sandbox)/],
  ['chart', /\b(nvidia|aktie|kurs|markt|börse|zins|quartal|umsatz|zahlen|rechnung|geld|kosten|preis|finan|steuer|finance)/],
  ['cube', /\b(cad|cam|cnc|3d|fusion|slicing|bambu|druck|fertigung|modulew|autodesk|werkstück|schaltung|elektronik|gerber)/],
  ['bolt', /\b(strom|energie|batterie|solar|speicher|wasserstoff|photovolt|lastmanagement|lade|wärmepumpe)/],
  ['pot', /\b(rezept|koch|back|brot|kuchen|suppe|teig|essen|gemüse|salat|sauce|vegan|küche|sauerteig)/],
  ['leaf', /\b(garten|pflanz|tomate|kräuter|blume|samen|beet|natur|wald|kompost|ernte)/],
  ['stretch', /\b(übung|training|dehn|yoga|rücken|schulter|bewegung|fitness|muskel|sport|laufen)/],
  ['heart', /\b(gesund|heil|arzt|medizin|vitamin|schmerz|darm|blut|haut|salbe|schlaf|seele|husten|immun)/],
  ['scissors', /\b(bastel|näh|strick|häkel|falten|kastanie|diy|selber machen|werkbank)/],
  ['home', /\b(haushalt|putz|ordnung|wohn|haus|möbel|reinig|vorrat)/],
  ['smile', /\b(kind|baby|spiel|schule|familie|lernspiel)/],
  ['picture', /\b(bild|images?|foto|design|grafik|banana|midjourney)/],
  ['play', /\b(video|film|kamera|clip)/],
  ['wave', /\b(voice|sprach|sprache|audio|musik|transcri|podcast|speech|live)/],
  ['book', /\b(kurs|lernen|university|leitfaden|guide|handbuch|buch|mit \d|studie|bericht|checkliste|paper)/],
  ['code', /\b(code|codex|coding|cli|api|github|sdk|mcp|plugin|release|programm|xcode|cursor|skill|hook|v\d|agents?\.md)/],
  ['nodes', /\b(agent|bot|multi|team|orchestr|workflow|routine|automat|hermes|openclaw)/],
  ['spark', /\b(ki|ai|gpt|claude|gemini|grok|modell|llm|openai|anthropic|prompt|mistral|astra|opus|sonnet)/],
]
const TOPIC = { Rezepte: 'pot', Gesundheit: 'heart', Basteln: 'scissors', 'Garten & Natur': 'leaf', Bewegung: 'stretch', 'Haut & Haare': 'heart', Kinder: 'smile', Haushalt: 'home', 'Seele & Schlaf': 'heart', 'Geld & Recht': 'chart' }
// [dunkel, hell, Akzent]
const PALETTES = [
  ['#1f6658', '#5fae97', '#f3d9a4'], ['#8a4a2c', '#dd9a66', '#fbe6cd'], ['#2c4a78', '#7ba3d6', '#f6d7c3'], ['#6a3d6e', '#c08dbb', '#fbe3c0'],
  ['#8b3b4b', '#dd8d92', '#fde8d4'], ['#5b6a2b', '#adb966', '#fdf0c9'], ['#27606f', '#76bac2', '#fbd9b8'], ['#4a4587', '#9c97d9', '#fbdcc9'],
]
const RATIOS = [4 / 5, 1, 5 / 6, 5 / 4]

function numberOf(text) {
  let hash = 2166136261
  for (const letter of String(text)) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619)
  hash ^= hash >>> 15; hash = Math.imul(hash, 2246822507); return (hash ^ (hash >>> 13)) >>> 0
}
export function motifOf(item) {
  if (item.type === 'note') return 'note'
  const text = `${item.title || ''}`.toLowerCase()
  return TOPIC[item.topics?.[0]] || MOTIFS.find(([, words]) => words.test(text))?.[0] || (item.type === 'video' ? 'play' : item.type === 'photo' ? 'picture' : 'link')
}
export function coverOf(item) {
  const n = numberOf(item.id)
  return { motif: motifOf(item), palette: PALETTES[n % 8], shape: (n >>> 4) % 4, ratio: RATIOS[(n >>> 8) % 4], turn: (n >>> 12) % 360 }
}
/** Name auf dem Titelbild: bei X das Konto, sonst die Quelle. */
export function coverSource(url, source) {
  const account = url?.match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\//)?.[1]
  return account && account !== 'i' ? `X · @${account}` : source
}
