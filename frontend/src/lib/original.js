// Übersetzte Einträge tragen den ursprünglichen Text unter der Übersetzung
// (geschrieben von supabase/functions/knowledge-inbox/translate.mjs).
export function splitOriginal(text) {
  const [, before, language, original] = String(text || '').match(/^([\s\S]*?)\n*— Original \(([^)\n]{2,40})\) —\n([\s\S]*)$/) || []
  return original === undefined ? { text: text || '', language: null, original: '' } : { text: before.trim(), language, original }
}
