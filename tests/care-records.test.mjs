import { test } from 'node:test'
import assert from 'node:assert/strict'
import { careRows, labGroups, recordState } from '../frontend/src/lib/careRecords.js'
import { healthOverview } from '../frontend/src/lib/healthOverview.js'

const now = new Date('2026-06-15T12:00:00')
test('every linked detail carries its date and old ones are marked', () => {
  assert.deepEqual(recordState('2026-06-10', now), { label: '10. Juni 2026', old: false })
  assert.equal(recordState('2026-03-28T10:00:00Z', now).old, true)
  assert.equal(recordState(null, now).old, true)
})
test('linked entries join the history but never count as ongoing', () => {
  const rows = careRows({ entries: [{ id: 'x:1', kind: 'symptom', title: 'Test', notes: 'Text', uncertain: true, occurred_at: '2026-06-10T08:00:00Z', created_at: '2026-06-10T08:00:00Z' }] }, 'p')
  const view = healthOverview(rows, [], now)
  assert.deepEqual([view.timeline.length, view.current.length, view.latest.title], [1, 0, 'Test'])
  assert.equal(rows[0].details.notes, 'Unsichere Angabe.\n\nText')
  assert.deepEqual(careRows(null, 'p'), [])
})
test('lab values are grouped, newest first, unverified ones separately', () => {
  const lab = (value, at, checked, status) => ({ name: 'Hb', unit: 'g/l', value, at, checked, status })
  const groups = labGroups([lab('100', '2026-01-01', true, 'L!'), lab('110', '2026-02-01', true), lab('9', '2026-01-15', false)])
  assert.deepEqual(groups.map(g => [g.checked, g.values.map(v => v.text + v.level)]), [[true, ['110 g/l', '100 g/ltief']], [false, ['9 g/l']]])
})
