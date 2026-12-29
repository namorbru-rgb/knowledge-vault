import assert from 'node:assert/strict'
import test from 'node:test'
import { check, due, levelOf, material, ownersFor, proof, queue, readAssistant, readCheck, readClaims, settled, states } from '../supabase/functions/knowledge-check/check.mjs'
import { umlauts } from '../frontend/src/lib/umlauts.js'
import { ownersFor as inboxOwners } from '../supabase/functions/knowledge-inbox/speech.mjs'

const verdicts = (...list) => list.map(urteil => ({ urteil: { b: 'belegt', i: 'irreführend', w: 'widerlegt', n: 'nicht überprüfbar' }[urteil] }))
const cite = (...urls) => urls.map(url => ({ type: 'url_citation', url_citation: { url, title: `Seite ${url}` } }))
const answer = (urteile, fazit = 'Kohl ist gesund, heilt aber keinen Krebs.') => JSON.stringify({ urteile, fazit })

test('the bars follow the verdicts, and the message of the post counts most', () => {
  for (const [list, level] of [[[], 'none'], ['b', '4'], ['bbb', '4'], ['bbi', '3'], ['bbw', '3'], ['i', '2'], ['ibb', '2'], ['bw', '2'], ['w', '1'], ['wbb', '1'], ['iww', '1'],
    ['n', 'unclear'], ['nnn', 'unclear'], ['nbb', 'unclear'], ['nw', '1'], ['ni', '2'], ['bn', '4']]) assert.equal(levelOf(verdicts(...list)), level, String(list))
})
test('a verdict counts only with a source the search returned', () => {
  const claims = ['Kohl heilt Krebs.', 'Kohl enthält Vitamin C.']
  const urteile = [{ nr: 1, urteil: 'widerlegt', grund: 'Dafür gibt es keinen Beleg, heisst es.', quellen: ['https://www.krebsliga.ch/kohl/'] }, { nr: 2, urteil: 'belegt', grund: 'Ja.', quellen: ['https://b.example/c'] }]
  const good = readCheck(answer(urteile), cite('https://krebsliga.ch/kohl', 'https://b.example/c'), claims)
  assert.equal(good.level, '1'); assert.match(good.fazit, /heilt aber/)
  assert.deepEqual(good.claims[0].quellen.map(q => q.url), ['https://krebsliga.ch/kohl'])
  // An invented address takes the verdict away, and the closing sentence built on it.
  const invented = readCheck(answer(urteile), cite('https://b.example/c'), claims)
  assert.equal(invented.claims[0].urteil, 'nicht überprüfbar'); assert.equal(invented.level, 'unclear'); assert.equal(invented.fazit, '')
  assert.equal(readCheck(answer(urteile), [], claims).level, 'unclear')
  assert.equal(readCheck(answer([{ nr: 1, urteil: 'belegt', grund: '', quellen: ['javascript:alert(1)'] }]), cite('javascript:alert(1)'), claims).level, 'unclear')
  assert.equal(readCheck('{"urteile":', [], claims), null)
})
test('only the German text goes out, and too little text is not judged', () => {
  const text = material({ url: 'https://a.example', title: 'Kohl und Krebs', description: 'Kohl schützt angeblich vor Krebs\n\n— Original (Englisch) —\nCabbage' }, { spoken: 'Esst jeden Tag Kohl.' })
  assert.match(text, /Gesprochen\nEsst jeden Tag Kohl/); assert.doesNotMatch(text, /Cabbage|Original/)
  assert.equal(material({ url: 'https://a.example', title: 'https://a.example', description: '#rezept #viral' }), null)
  const archived = { url: 'https://x.com/a/status/12345', title: 'Notiz von jemandem über einen Beitrag zu Batterien', summary: 'X · @a · Linkarchiv · K-1' }
  // Without the post itself, the information in the title is what can be checked.
  assert.match(material(archived), /^## Titel\nNotiz/)
  assert.match(material(archived, { post: 'A: Diese Batterie hält hundert Jahre, sagt der Hersteller.' }), /hundert Jahre/)
})
test('the paid search runs only when there is something to check', async () => {
  const sent = []
  const fetcher = (...outputs) => async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ choices: [{ message: outputs.shift() }], usage: { cost: .01 } })) }
  assert.equal((await check(null, { key: 'k', fetcher: fetcher() })).level, 'unread'); assert.equal(sent.length, 0)
  assert.equal((await check('Rezept', { key: 'k', fetcher: fetcher({ content: '{"aussagen":[]}' }) })).level, 'none'); assert.equal(sent.length, 1)
  const made = await check('Kohl', { key: 'k', fetcher: fetcher({ content: '{"aussagen":["Kohl heilt Krebs."]}' }, { content: answer([{ nr: 1, urteil: 'widerlegt', grund: 'Nein.', quellen: ['https://a.example/x'] }]), annotations: cite('https://a.example/x') }) })
  assert.equal(made.level, '1'); assert.equal(made.cost, .02)
  assert.ok(sent.every(request => request.provider.zdr === true)); assert.equal(sent[2].tools[0].type, 'openrouter:web_search')
  await assert.rejects(check('Kohl', { key: 'k', fetcher: async () => new Response('limit', { status: 402 }) }), { status: 402 })
  assert.equal(readClaims('kaputt'), null)
})
test('results are kept, cut-off runs and failures come round again', () => {
  const now = Date.parse('2026-12-29T12:00:00Z'), at = minutes => new Date(now - minutes * 60_000).toISOString()
  const all = states([{ name: 'a.run', created_at: at(1) }, { name: 'a.3', created_at: at(50) }, { name: 'b.failed', created_at: at(60) }, { name: 'c.run', created_at: at(5) }, { name: 'd.run', created_at: at(20) }])
  assert.equal(all.get('a').state, '3')
  assert.equal(due(undefined), true); assert.equal(due(all.get('a'), { now, asked: true }), false); assert.equal(due(all.get('a'), { now, force: true }), true)
  assert.equal(due(all.get('b'), { now }), false); assert.equal(due(all.get('b'), { now, asked: true }), true)
  assert.equal(due(all.get('c'), { now, asked: true }), false); assert.equal(due(all.get('d'), { now }), true)
})
test('who may see a check follows the same rule as the rest of Wissen', () => {
  const members = [{ user_id: 'a', family_id: 1 }, { user_id: 'b', family_id: 1 }, { user_id: 'c', family_id: 2 }]
  for (const user of ['a', 'b', 'c', 'x']) assert.deepEqual(ownersFor(user, ['a', 'b', 'c'], members), inboxOwners(user, ['a', 'b', 'c'], members))
})
test('missing umlauts are put back without spoiling other words', () => {
  assert.equal(umlauts('Kuechenreste koennen fuer Gurken zuerst nuetzlich sein, sagt eine neue Quelle aus Israel aktuell.'), 'Küchenreste können für Gurken zuerst nützlich sein, sagt eine neue Quelle aus Israel aktuell.')
  assert.equal(umlauts('Die Aerzte warnen, Steuern und Dauer der Statue bleiben, Phosphor und Koeffizient auch.'), 'Die Ärzte warnen, Steuern und Dauer der Statue bleiben, Phosphor und Koeffizient auch.')
  assert.equal(umlauts('gef\u00c3\u00a4hrlich und n\u00c3\u00b6tig, neue'), 'gefährlich und nötig, neue')
  assert.equal(umlauts('Für neue Israelis'), 'Für neue Israelis')
})
test('a check by the own assistant follows the same rules', async () => {
  const item = (urteil, quellen, aussage = 'Kohl heilt Krebs.') => ({ aussage, urteil, grund: 'Darum.', quellen })
  const there = async url => !url.includes('erfunden')
  const good = await readAssistant({ aussagen: [item('widerlegt', ['https://www.krebsliga.ch/kohl'])], fazit: 'Kohl heilt nicht.' }, there)
  assert.equal(good.level, '1'); assert.equal(good.claims[0].quellen[0].url, 'https://www.krebsliga.ch/kohl'); assert.equal(good.fazit, 'Kohl heilt nicht.')
  // Without a real, reliable source the verdict falls, however sure the assistant is.
  for (const url of ['https://erfunden.example/x', 'https://www.youtube.com/watch?v=1', 'http://a.example/x']) assert.equal((await readAssistant({ aussagen: [item('belegt', [url])], fazit: 'Ja.' }, there)).level, 'unclear', url)
  assert.equal((await readAssistant({ aussagen: [], fazit: '' }, there)).level, 'none')
  for (const bad of [null, {}, { aussagen: [item('stimmt', [])] }, { aussagen: [item('belegt', [], '')] }, { aussagen: Array(4).fill(item('belegt', [])) }]) assert.equal(await readAssistant(bad, there), null)
})
test('no address inside the network is ever opened as a source', () => {
  for (const url of ['https://127.0.0.1/x', 'https://[::1]/', 'https://localhost/', 'https://a.internal/x', 'https://a.example:8443/', 'https://u:p@a.example/', 'ftp://a.example/', 'x']) assert.equal(proof(url), false, url)
  assert.equal(proof('https://www.bag.admin.ch/de/impfen'), true)
})
test('the assistant gets new entries first and none twice', () => {
  const now = Date.parse('2026-12-29T12:00:00Z'), at = hours => new Date(now - hours * 3600_000).toISOString()
  const all = states([{ name: 'done.3', created_at: at(50) }, { name: 'old.failed', created_at: at(30) }, { name: 'fresh.failed', created_at: at(2) }])
  const rows = [['old', 1], ['done', 1], ['fresh', 1], ['a', 9], ['b', 3]].map(([id, hours]) => ({ id, created_at: at(hours) }))
  assert.deepEqual(queue(rows, all, now).map(row => row.id), ['b', 'a', 'old'])
  assert.equal(settled({ created_at: at(1), video: true, transcript_status: 'pending' }, now), false)
  assert.equal(settled({ created_at: at(7), video: true, transcript_status: 'pending' }, now), true)
  assert.equal(settled({ created_at: at(1), video: false }, now), true)
})
