// Übersetzte Einträge tragen den ursprünglichen Text unter der Übersetzung
// (geschrieben von supabase/functions/knowledge-inbox/translate.mjs).
export function splitOriginal(text) {
  const [, before, language, original] = String(text || '').match(/^([\s\S]*?)\n*— Original \(([^)\n]{2,40})\) —\n([\s\S]*)$/) || []
  return original === undefined ? { text: text || '', language: null, original: '' } : { text: before.trim(), language, original }
}
/** Übersetzte Zeilen eines Transkripts: deutsch und im Original, dazu die Sprache. */
export function splitSpeech(segments) {
  const lines = (segments || []).map(segment => ({ start: segment.start, ...splitOriginal(segment.text) }))
  const language = lines.find(line => line.language)?.language || null
  return { language, german: lines.map(({ start, text }) => ({ start, text })), original: language ? lines.map(({ start, text, original }) => ({ start, text: original || text })) : [] }
}
/** Der Teil einer gefundenen Zeile, in dem das Gesuchte steht, sonst der deutsche. */
export function heardLine(text, hit) {
  const { text: german, original } = splitOriginal(text)
  return original && !hit(german) && hit(original) ? original : german
}
