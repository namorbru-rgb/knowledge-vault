// Hebt gesuchte Wörter hervor, auch mitten im Wort und unabhängig von Umlauten.
const fold = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
export const words = query => fold(query || '').split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 1)

export default function Highlight({ text, query }) {
  const wanted = words(query)
  if (!wanted.length || !text) return text || null
  return text.split(/([\p{L}\p{N}\p{M}]+)/u).map((part, i) => {
    const plain = i % 2 ? fold(part) : ''
    return plain && wanted.some(word => plain.includes(word)) ? <mark key={i}>{part}</mark> : part
  })
}
