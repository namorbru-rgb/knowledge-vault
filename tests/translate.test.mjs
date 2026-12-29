import assert from 'node:assert/strict'
import test from 'node:test'
import { mayBeForeign, readTranslation, translate, translateOnce } from '../supabase/functions/knowledge-inbox/translate.mjs'

const row = (title, description = '', more = {}) => ({ id: 'a', user_id: 'mara', title, description, ...more })
test('German stays untouched without asking, foreign and doubtful entries go to the model', () => {
  for (const [title, text] of [['Rezept zum Abnehmen!', 'Rezept zum Abnehmen!\n#roh'], ['Meine Katze liegt auf dem Sofa', ''], ['#rezept #viral', '#rezept'], ['😛', ''], ['Smoothie Bowl', 'Eine Schüssel mit Beeren und Joghurt für den Morgen']]) assert.equal(mayBeForeign(row(title, text)), false, title)
  for (const [title, text] of [['小猫: 今天做面包', '今天做面包'], ['Lea: Comment faire du pain', ''], ['Easy bread for beginners', 'Mix flour and water'], ['Schöner Titel für die Kinder', 'Ce texte est en français pour vous'], ['Recette facile', ''], ['Güzel börek tarifi için', '']]) assert.equal(mayBeForeign(row(title, text)), true, title)
})
test('the German text comes first and the original stays below, once', () => {
  const post = row('Lea: Comment faire du pain', 'Comment faire du pain\n\nFarine et eau.')
  const patch = readTranslation(post, '```json\n{"language":"Französisch","title":"Lea: Wie man Brot backt","text":"Wie man Brot backt\\n\\nMehl und Wasser."}\n```')
  assert.deepEqual(patch, { title: 'Lea: Wie man Brot backt', description: 'Wie man Brot backt\n\nMehl und Wasser.\n\n— Original (Französisch) —\nLea: Comment faire du pain\n\nFarine et eau.' })
  assert.equal(mayBeForeign({ ...post, ...patch }), false)
  // A title that says more than the text is kept in full.
  assert.match(readTranslation(row('Bread without an oven, no kneading', 'Bread without an oven, just a pan'), '{"language":"Englisch","title":"Brot","text":"Pfanne"}').description, /no kneading\n\nBread without an oven, just a pan$/)
  // Without a text the original title is kept; a page's own summary is what the app shows.
  assert.equal(readTranslation(row('Easy bread'), '{"language":"Englisch","title":"Einfaches Brot","text":""}').description, '— Original (Englisch) —\nEasy bread')
  assert.match(readTranslation(row('Bread', 'x', { summary: 'All about bread' }), '{"language":"Englisch","title":"Brot","text":"Alles über Brot"}').summary, /^Alles über Brot\n\n— Original \(Englisch\) —\nBread\n\nAll about bread$/)
  assert.deepEqual(readTranslation(post, '{"language":"Deutsch"}'), {})
  // Never lose the text because of a broken answer.
  assert.equal(readTranslation(post, '{"language":"Französisch","title":"Brot","text":""}'), null)
  assert.equal(readTranslation(post, '{"language":"Franz'), null)
})
test('only providers without storage are asked, a refusal does not throw', async () => {
  let sent
  const fetcher = status => async (url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ choices: [{ message: { content: '{"language":"Englisch","title":"Brot","text":""}' } }], usage: { cost: .001 } }), { status }) }
  assert.equal((await translate(row('Bread'), { key: 'synthetic', fetcher: fetcher(200) })).patch.title, 'Brot')
  assert.equal(sent.provider.zdr, true)
  assert.deepEqual(await translate(row('Bread'), { key: 'synthetic', fetcher: fetcher(402) }), { failed: 402 })
})
test('a wording is paid for once and applied again when the original comes back', async () => {
  const files = new Map()
  const store = {
    upload: async (path, bytes, { upsert }) => { await null; if (!upsert && files.has(path)) return { error: {} }; files.set(path, { created_at: new Date().toISOString(), text: new TextDecoder().decode(bytes) }); return { error: null } },
    download: async path => ({ data: { text: async () => files.get(path).text } }),
    list: async (folder, { limit }) => ({ data: [...files.values()].slice(0, limit) }),
    remove: async paths => { paths.forEach(path => files.delete(path)) },
  }
  let paid = 0
  const work = async () => { paid++; return { patch: { title: 'Brot' } } }
  assert.deepEqual((await Promise.all([translateOnce(store, row('Bread'), work), translateOnce(store, row('Bread'), work)])).filter(Boolean), [{ title: 'Brot' }])
  assert.deepEqual(await translateOnce(store, row('Bread'), work), { title: 'Brot' })
  assert.equal(paid, 1)
  assert.equal(await translateOnce(store, row('Cake'), async () => ({ failed: 500 })), null)
  assert.ok(await translateOnce(store, row('Cake'), work))
  // Cut off in the middle: blocked for a moment, not for good.
  const [last] = [...files.keys()].slice(-1)
  files.get(last).text = JSON.stringify({ open: Date.now() - 1000 })
  assert.equal(await translateOnce(store, row('Cake'), work), null)
  files.get(last).text = JSON.stringify({ open: Date.now() - 700_000 })
  assert.ok(await translateOnce(store, row('Cake'), work))
  assert.equal(await translateOnce(store, row('Soup'), work, 2), null)
  assert.equal(paid, 3)
})
