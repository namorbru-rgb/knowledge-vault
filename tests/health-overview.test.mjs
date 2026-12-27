import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bodySpots, endedPeriod, healthOverview, matchingCase } from '../frontend/src/lib/healthOverview.js'

const now = new Date(2026, 11, 27, 12)
const at = (month, day, year = 2026) => new Date(year, month - 1, day, 9).toISOString()
const rows = [
  { id: 'case', kind: 'case', title: 'Synthetic injury', occurred_at: at(11, 1), details: { body_region: 'Fuss' } },
  { id: 'old', kind: 'case', title: 'Closed', occurred_at: at(12, 1), details: { body_region: 'Hand', status: 'closed' } },
  { id: 'visit', kind: 'visit', title: 'Past visit', occurred_at: at(11, 5), details: { case_id: 'case' } },
  { id: 'next', kind: 'visit', title: 'Next visit', occurred_at: at(1, 13, 2027), details: { case_id: 'case' } },
  { id: 'pain', kind: 'symptom', title: 'Pain', occurred_at: at(12, 20), details: { body_region: 'Ferse', period: { from_date: '2026-12-20', ongoing: true } } },
  { id: 'doc', kind: 'document', title: 'Report', occurred_at: at(11, 5), details: {} },
  { id: 'todo', kind: 'reminder', title: 'Call', occurred_at: at(12, 1), details: { todo: true } },
  { id: 'done', kind: 'reminder', title: 'Sent', occurred_at: at(12, 2), details: { todo: true, done: true } },
]
test('Übersicht trennt Stand, Anstehendes, Aufgaben und Vorfälle', () => {
  const view = healthOverview(rows, [{ document_id: 'doc', resource_id: 'case' }], now)
  assert.equal(view.latest.id, 'pain')
  assert.deepEqual(view.upcoming.map(r => r.id), ['next'])
  assert.deepEqual(view.tasks.map(r => r.id), ['todo'], 'überfällige Aufgaben bleiben sichtbar')
  assert.deepEqual(view.cases.map(c => c.row.id), ['case', 'old'], 'offene Vorfälle zuerst')
  assert.deepEqual(view.cases[0].items.map(r => r.id), ['next', 'visit', 'doc'])
  assert.ok(!view.timeline.some(r => ['next', 'todo'].includes(r.id)))
})
test('Vorfall und Beschwerde treffen sich über die Körperstelle', () => {
  assert.equal(matchingCase(rows, 'Ferse').id, 'case')
  assert.equal(matchingCase(rows, 'Hand'), null)
  assert.equal(matchingCase(rows, null), null)
  assert.deepEqual(bodySpots(rows).map(s => s.region), ['Fuss', 'Ferse'])
})
test('Beenden schliesst den Zeitraum heute', () => {
  const details = endedPeriod(rows[4], now)
  assert.equal(details.period.to_date, '2026-12-27')
  assert.equal(details.period.ongoing, false)
  assert.equal(details.body_region, 'Ferse')
})
