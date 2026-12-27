import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { extractPage } = createRequire(import.meta.url)('../backend/src/workers/pageText.js')

test('link worker extracts title, description and visible text', async () => {
  const page = await extractPage('<html><head><title> Titel </title><meta name="description" content="Kurz &amp; gut"><style>a{}</style></head><body><nav>Menü</nav><script>x()</script><h1>H</h1><main><p>Haupt</p>\n <p>text</p></main><footer>Fuss</footer></body></html>')
  assert.deepEqual(page, { title:'Titel', description:'Kurz & gut', mainText:'HHaupt text' })
})
test('link worker falls back to the first heading and tolerates empty pages', async () => {
  assert.equal((await extractPage('<body><h1>Nur Überschrift</h1></body>')).title, 'Nur Überschrift')
  assert.deepEqual(await extractPage(undefined), { title:'', description:'', mainText:'' })
})
