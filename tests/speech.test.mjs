import assert from 'node:assert/strict'
import test from 'node:test'
import { fold, heardIn, ownersFor, readSpeech, searchWords, speechMayBeForeign, translateSpeech, withOriginal, wordPattern } from '../supabase/functions/knowledge-inbox/speech.mjs'
import { heardLine, splitSpeech } from '../frontend/src/lib/original.js'

test('only foreign speech with something to say is translated', () => {
  assert.equal(speechMayBeForeign(['Mix the flour with water', 'and let it rest for an hour']), true)
  assert.equal(speechMayBeForeign(['Das Mehl mit dem Wasser mischen', 'und eine Stunde ruhen lassen']), false)
  assert.equal(speechMayBeForeign(['You']), false)
  assert.equal(speechMayBeForeign([withOriginal('Mehl und Wasser mischen', 'Englisch', 'Mix flour and water')]), false)
})
test('an answer counts only when every line is there and German', () => {
  const lines = ['Mix first.', 'Then bake.']
  assert.deepEqual(readSpeech(lines, '{"source":"Englisch","lines":{"1":"Zuerst mischen.","2":"Dann backen."}}'), { language: 'Englisch', lines: ['Zuerst mischen.', 'Dann backen.'] })
  assert.equal(readSpeech(lines, '{"source":"Englisch","lines":{"1":"Zuerst mischen."}}'), null)
  assert.equal(readSpeech(lines, '{"source":"Englisch","lines":{"1":"Zuerst 混合.","2":"Dann backen."}}'), null)
  assert.equal(readSpeech(lines, '{"source":"Deutsch","lines":{"1":"Zuerst mischen.","2":"Dann backen."}}'), null)
  assert.deepEqual(readSpeech(lines, '{"source":"Deutsch"}'), {})
  assert.deepEqual(readSpeech(lines, '{"source":"Unklar"}'), {})
})
test('long videos go in parts, only title and words are sent, a refusal does not throw', async () => {
  const sent = []
  const fetcher = async (url, init) => {
    const asked = JSON.parse(JSON.parse(init.body).messages[1].content); sent.push(asked)
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ source: 'Englisch', lines: Object.fromEntries(Object.keys(asked.zeilen).map(n => [n, `Zeile ${asked.zeilen[n].slice(5)}`])) }) } }] }))
  }
  const lines = Array.from({ length: 90 }, (_, i) => `line ${i}`)
  const { patch } = await translateSpeech('Brot', lines, { key: 'synthetic', fetcher })
  assert.equal(patch.lines[89], 'Zeile 89')
  assert.equal(sent.length, 3)
  assert.deepEqual(Object.keys(sent[0]), ['titel', 'zeilen'])
  assert.deepEqual(await translateSpeech('', ['x'], { key: 'x', fetcher: async () => new Response('', { status: 502 }) }), { failed: 502 })
  assert.deepEqual(await translateSpeech('', ['x'], { key: 'x', fetcher: async () => { throw Error('down') } }), { failed: 0 })
})
test('search finds parts of words, accents and both languages', () => {
  assert.deepEqual(searchWords('Süsse  Äpfel, a'), ['susse', 'apfel'])
  for (const [word, text] of [['apfel', 'Bratäpfel'], ['gross', 'Große Schüssel'], ['creme', 'Crème']]) {
    assert.match(text, new RegExp(wordPattern(word), 'i'), word)
    assert.ok(fold(text).includes(word))
  }
  const text = withOriginal('Zwei Äpfel schälen', 'Englisch', 'Peel two apples')
  const found = heardIn([{ video_id: 'v', start_time: 9, text: 'Apfel' }, { video_id: 'v', start_time: 3, text }, { video_id: 'w', start_time: 1, text: 'Birnen' }], ['apfel', 'zwei'])
  assert.deepEqual(found, { v: { words: ['apfel', 'zwei'], start: 3, text } })
  assert.equal(heardLine(text, line => line.includes('Äpfel')), 'Zwei Äpfel schälen')
  assert.equal(heardLine(text, line => line.includes('Peel')), 'Peel two apples')
  assert.deepEqual(splitSpeech([{ start: 0, text }, { start: 5, text: 'Ok' }]), { language: 'Englisch', german: [{ start: 0, text: 'Zwei Äpfel schälen' }, { start: 5, text: 'Ok' }], original: [{ start: 0, text: 'Peel two apples' }, { start: 5, text: 'Ok' }] })
})
test('a share ends when one of the two leaves the family', () => {
  const members = [{ user_id: 'mara', family_id: 1 }, { user_id: 'tom', family_id: 1 }, { user_id: 'lea', family_id: 2 }]
  assert.deepEqual(ownersFor('mara', ['tom', 'lea', 'gone'], members), ['mara', 'tom'])
  assert.deepEqual(ownersFor('gone', ['tom'], members), ['gone'])
})
