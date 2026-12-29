/** Die KI schreibt manchmal «fuer» statt «für». Umgeschrieben werden nur Texte ganz ohne Umlaut, und
 *  Wörter wie «neue», «Quelle», «aktuell», «zuerst» oder «Israel» bleiben. */
export function umlauts(text) {
  if (!text || /[äöü]/i.test(text)) return text || ''
  return text.replace(/(?<![aeq]|\bz)ue(?!l|\b)/gi, m => (m[0] === 'U' ? 'Ü' : 'ü'))
    .replace(/ae(?!l|ro|\b)/gi, m => (m[0] === 'A' ? 'Ä' : 'ä')).replace(/oe(?!ff|si|t\b|\b)/gi, m => (m[0] === 'O' ? 'Ö' : 'ö'))
}
