import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'

process.env.OPENAI_API_KEY = 'synthetic'; process.env.ANTHROPIC_API_KEY = 'synthetic'
process.env.NO_PROXY = process.env.no_proxy = '127.0.0.1'
const require = createRequire(import.meta.url)
// Spalten wie in der produktiven Datenbank; unbekannte Spalten lehnt PostgREST ab.
const columns = {
  kv_links: ['title','description','main_text','summary','tags','status'],
  kv_photos: ['description','objects_detected','ocr_text','status'],
}
const writes = []
const stub = (path, exports) => { const id = require.resolve(path); require.cache[id] = { id, filename: id, loaded: true, exports } }
stub('../backend/src/supabase.js', {
  from: table => ({ update: patch => ({ eq: async () => {
    const unknown = Object.keys(patch).find(key => !columns[table].includes(key))
    if (unknown) return { error: { message: `column ${unknown} does not exist` } }
    writes.push({ table, ...patch }); return { error: null }
  } }) }),
  storage: { from: () => ({ download: async () => ({ data: new Blob(['x']), error: null }) }) },
})
const inBackend = createRequire(new URL('../backend/package.json', import.meta.url))
const fakeModule = (name, exports) => { const id = inBackend.resolve(name); require.cache[id] = { id, filename: id, loaded: true, exports } }
fakeModule('openai', class { chat = { completions: { create: async () => ({ choices: [{ message: { content: '{"summary":"Kurzfassung","tags":["a"]}' } }] }) } } })
fakeModule('@anthropic-ai/sdk', class { messages = { create: async () => ({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"description":"Bild","objects":["Baum"],"ocr_text":"Hallo"}' }] }) } })
const { processLink } = require('../backend/src/workers/linkWorker.js')
const { analyzePhoto } = require('../backend/src/workers/photoWorker.js')

test('link worker stores readable content and reports unreachable pages as errors', async () => {
  const server = createServer((req, res) => { res.statusCode = ['/ok','/login'].includes(req.url) ? 200 : 404; res.end('<title>Rezept</title><body>Linsen kochen</body>') })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  try {
    await processLink({ id: '1', url: `${base}/ok`, title: 'alt' })
    assert.deepEqual(writes.at(-1), { table:'kv_links', title:'Rezept', description:'', main_text:'Linsen kochen', summary:'Kurzfassung', tags:['a'], status:'done' })
    await processLink({ id: '3', url: `${base}/login`, title: 'alt' })
    assert.deepEqual(writes.at(-1), { table:'kv_links', status:'error' })
    await processLink({ id: '2', url: `${base}/weg`, title: 'alt' })
    assert.deepEqual(writes.at(-1), { table:'kv_links', status:'error' })
  } finally { server.close() }
})
test('photo worker stores description and visible text', async () => {
  const owner = '00000000-0000-4000-8000-000000000001'
  await analyzePhoto({ id: '1', user_id: owner, storage_path: `${owner}/bild.jpg`, filename: 'bild.jpg' })
  assert.deepEqual(writes.at(-1), { table:'kv_photos', description:'Bild', objects_detected:['Baum'], ocr_text:'Hallo', status:'done' })
})
