// Titel, Beschreibung und sichtbaren Text aus einer HTML-Seite lesen.
// htmlparser2 und domutils sind reine ES-Module, daher der dynamische Import.

// Seitennamen, die nichts über den Inhalt sagen.
const GENERIC_TITLE = /^(facebook|instagram|tiktok|youtube)$/i;
// Anmeldeseiten statt des Inhalts, auch wenn sie mit Status 200 kommen.
const LOGIN_TITLE = /^(log ?in|sign ?in|anmelden|войдите)( on| to| into| bei| на)?( facebook| instagram)?$|^(log in or sign up|log into facebook)|^(facebook|instagram)\W+(log ?in|anmelden)/i;
const LOGIN_PATH = /^\/(login|checkpoint|accounts\/login)(\/|\.php|$)/i;

const SKIPPED = new Set(['script', 'style', 'nav', 'footer', 'header', 'aside']);

// «85 Tsd. Aufrufe · 60 Reaktionen | Titel\nweiterer Text» wird zu «Titel».
const COUNTERS = /^\s*\d[^|\n]*(aufrufe|views|reaktionen|reactions|просмотр|реакц)[^|\n]*\|\s*/i;
function cleanTitle(raw) {
  const line = raw.replace(COUNTERS, '').split('\n').map(part => part.trim()).find(Boolean) || '';
  return line.length > 120 ? line.slice(0, 119).trimEnd() + '…' : line;
}

async function extractPage(html) {
  const [{ parseDocument }, { findOne, textContent, removeElement, filter }] =
    await Promise.all([import('htmlparser2'), import('domutils')]);
  const doc = parseDocument(String(html ?? ''));
  for (const element of filter(node => SKIPPED.has(node.name), doc)) removeElement(element);
  const first = name => findOne(node => node.name === name, doc.children);
  const text = node => (node ? textContent(node).trim() : '');
  const meta = key => findOne(node => node.name === 'meta'
    && [node.attribs.name, node.attribs.property].includes(key), doc.children)?.attribs.content?.trim() || '';
  const description = meta('description') || meta('og:description');
  const title = [text(first('title')), meta('og:title'), text(first('h1')), description]
    .map(cleanTitle)
    .find(candidate => candidate && !GENERIC_TITLE.test(candidate)) || '';
  return {
    title,
    description,
    mainText: text(first('body') || doc).replace(/\s+/g, ' ').slice(0, 5000),
  };
}
function isLoginPage(url, title) {
  return LOGIN_PATH.test(new URL(url).pathname) || LOGIN_TITLE.test(title);
}
module.exports = { extractPage, isLoginPage };
