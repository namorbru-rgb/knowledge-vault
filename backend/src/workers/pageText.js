// Titel, Beschreibung und sichtbaren Text aus einer HTML-Seite lesen.
// htmlparser2 und domutils sind reine ES-Module, daher der dynamische Import.
const SKIPPED = new Set(['script', 'style', 'nav', 'footer', 'header', 'aside']);

async function extractPage(html) {
  const [{ parseDocument }, { findOne, textContent, removeElement, filter }] =
    await Promise.all([import('htmlparser2'), import('domutils')]);
  const doc = parseDocument(String(html ?? ''));
  for (const element of filter(node => SKIPPED.has(node.name), doc)) removeElement(element);
  const first = name => findOne(node => node.name === name, doc.children);
  const text = node => (node ? textContent(node).trim() : '');
  const meta = findOne(node => node.name === 'meta' && node.attribs.name === 'description', doc.children);
  return {
    title: text(first('title')) || text(first('h1')),
    description: meta?.attribs.content || '',
    mainText: text(first('body') || doc).replace(/\s+/g, ' ').slice(0, 5000),
  };
}
module.exports = { extractPage };
