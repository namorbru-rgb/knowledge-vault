import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findCorrection } from '../frontend/src/lib/healthCorrection.js'
import { parseHealthSentence } from '../frontend/src/lib/healthSentence.js'

// Erfundene Einträge.
const rows = [
  { id: 'c', person_id: 'a', kind: 'case', title: 'Handbruch', details: { body_region: 'Hand', status: 'active' } },
  { id: 'v', person_id: 'a', kind: 'visit', title: 'Kontrolle', details: { body_region: 'Hand', case_id: 'c' } },
  { id: 's', person_id: 'a', kind: 'symptom', title: 'Schmerzen im Knie (rechts)', details: { body_region: 'Knie', side: 'rechts', period: { ongoing: true } } },
]
const find = (said, more = {}) => { const c = findCorrection(said, { rows, personId: 'a', ...more }); return c && [c.row.id, c.side, c.targets.map(t => t.id)] }

test('Berichtigte Seite wird in Alltagssprache erkannt', () => {
  for (const said of ['da gibt’s ein Problem ich hab die linke Hand gebrochen, nicht die rechte', 'da gibts ein problem ich hab die linke hand gebrochen nicht die rechte',
    'Es ist nicht rechts sondern links', 'Die Hand ist falsch, es ist die linke', 'Handbruch links'])
    assert.deepEqual(find(said), ['c', 'links', ['c', 'v']], said)
  assert.deepEqual(find('Das Knie ist links, nicht rechts'), ['s', 'links', ['s']])
  assert.deepEqual(find('Links', { savedIds: ['s'] }), ['s', 'links', ['s']])
})
test('Neue Beschwerden und fremde Einträge sind keine Berichtigung', () => {
  for (const said of ['Die linke Hand kribbelt', 'Schmerzen im linken Knie, nicht im rechten', 'Ich habe den linken Fuss gebrochen', 'Mir geht es recht gut', 'Links', 'nicht links, nicht rechts'])
    assert.equal(find(said), null, said)
  assert.equal(find('Es ist die linke Hand', { canEdit: () => false }), null)
  assert.equal(find('Es ist die linke Hand', { personId: 'b' }), null)
})
test('Brüche und die verneinte Seite', () => {
  const titles = said => parseHealthSentence(said).entries.map(e => e.title)
  assert.deepEqual(titles('ich hab die linke Hand gebrochen nicht die rechte'), ['Bruch an der Hand (links)'])
  assert.deepEqual(titles('Schmerzen im linken Knie, nicht im rechten'), ['Schmerzen im Knie (links)'])
  assert.deepEqual(titles('Beinbruch und Husten'), ['Bruch im Bein', 'Husten'])
  assert.deepEqual(titles('Beinschmerzen'), ['Schmerzen im Bein'])
  assert.deepEqual(titles('heute erbrochen'), ['Erbrechen'])
})
