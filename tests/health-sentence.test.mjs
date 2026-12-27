import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseHealthSentence } from '../frontend/src/lib/healthSentence.js'

const now = new Date(2026, 11, 27, 12) // Sonntag
const persons = [{ id: 'L', name: 'Luzia' }, { id: 'K', name: 'Katarina' }]
const parse = text => parseHealthSentence(text, { now, persons })
const titles = text => parse(text).entries.map(e => e.title)

test('mehrere Beschwerden in einem Satz, mit und ohne Satzzeichen', () => {
  const expected = ['Spannen im Rücken', 'Schmerzen im unteren Rücken', 'Schmerzen in der Hüfte']
  const spoken = 'Ich habe heute ein Spannen im Rücken Unterrücken schmerzt ein bisschen meine Hüfte schmerzt'
  assert.deepEqual(titles('Ich habe heute ein Spannen im Rücken, Unterrücken schmerzt ein bisschen, meine Hüfte schmerzt'), expected)
  assert.deepEqual(titles(spoken), expected)
  assert.deepEqual(parse(spoken).entries.map(e => e.intensity), [null, 2, null])
  assert.deepEqual(titles('Mir tut der Rücken und die Hüfte weh'), ['Rückenschmerzen', 'Schmerzen in der Hüfte'])
  assert.deepEqual(titles('Kopfweh und Husten'), ['Kopfschmerzen', 'Husten'])
})
test('Zeitangaben gelten für die richtige Beschwerde', () => {
  const days = text => parse(text).entries.map(e => [e.from_date, e.ongoing])
  assert.deepEqual(days('Ich habe heute seit gestern wieder ein Kribbeln an der Lippe'), [['2026-12-26', true]])
  assert.deepEqual(days('Kopfweh, Husten, seit drei Tagen'), [['2026-12-24', true], ['2026-12-24', true]])
  assert.deepEqual(days('gestern Bauchschmerzen, heute Durchfall'), [['2026-12-26', false], ['2026-12-27', true]])
  assert.deepEqual(days('Knie tut seit Montag weh'), [['2026-12-21', true]])
  assert.deepEqual(days('Knie tut weh seit dem 3. Dezember'), [['2026-12-03', true]])
  assert.deepEqual(days('Knie tut weh seit dem 30.12.'), [['2025-12-30', true]])
})
test('Stärke, Seite, Temperatur und Person', () => {
  const result = parse('Lucia hat 38,5 Fieber und starke Schmerzen im rechten Bein')
  assert.equal(result.personId, 'L')
  assert.equal(result.entries[0].title, 'Fieber 38,5 °C')
  assert.equal(result.entries[1].title, 'Schmerzen im Bein (rechts)')
  assert.equal(result.entries[1].side, 'rechts')
  assert.equal(result.entries[1].intensity, 8)
  assert.equal(parse('Knie 7 von 10').entries.length, 0)
  assert.equal(parse('Knie schmerzt 7 von 10').entries[0].intensity, 7)
  assert.equal(parse('Katharina hat Husten').personId, 'K')
})
test('Verneintes und Unklares wird nicht zur Beschwerde', () => {
  for (const text of ['kein Fieber', 'das Knie tut nicht weh', 'hustet nicht mehr', 'Verband am Fuss gewechselt', 'heute ruhig geschlafen', 'morgen Zahnarzt', ''])
    assert.deepEqual(titles(text), [], text)
  assert.deepEqual(titles('kein Fieber aber Husten'), ['Husten'])
  assert.deepEqual(titles('Kribbeln an der Lippe, ich weiss nicht ob da ein Herpes kommt'), ['Kribbeln an der Lippe'])
})
