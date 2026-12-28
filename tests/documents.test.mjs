import { test } from 'node:test'
import assert from 'node:assert/strict'
import { backSideOf, belongsToHealth, foldPages, nextPage, withoutSide } from '../frontend/src/lib/documents.js'

const doc = (id, title, details = {}, more = {}) => ({ id, title, kind: 'document', owner_id: 'a', person_id: 'p', created_at: '2026-01-01', details: { category: 'Ausweis', ...details }, ...more })

test('pages fold into one document, in order, only within the same owner and person', () => {
  const rows = foldPages([
    doc('3', 'Third', { page_of: '1', page: 3 }), doc('1', 'Synthetic card'), doc('2', 'Second', { page_of: '1', page: 2 }),
    doc('x', 'Foreign', { page_of: '1', page: 4 }, { owner_id: 'b' }), doc('y', 'Orphan', { page_of: 'gone' }), { id: 's', kind: 'symptom', details: {} },
  ])
  assert.deepEqual(rows.map(r => r.id), ['1', 'x', 'y', 's'])
  assert.deepEqual(rows[0].pages.map(p => p.id), ['1', '2', '3'])
  assert.equal(nextPage(rows[0]), 4)
  assert.equal(nextPage(rows[1]), 5)
})
test('identity cards stay out of health unless linked there', () => {
  assert.equal(belongsToHealth(doc('1', 'Card')), false)
  assert.equal(belongsToHealth(doc('1', 'Card'), [{ document_id: '1' }]), true)
  assert.equal(belongsToHealth(doc('1', 'Report', { category: 'Labor' })), true)
  assert.equal(belongsToHealth({ kind: 'symptom' }), true)
})
test('front and back are only suggested as a pair when unambiguous', () => {
  const pair = foldPages([doc('1', 'ID-Front'), doc('2', 'ID-Rückseite')])
  assert.equal(backSideOf(pair[0], pair).id, '2')
  assert.equal(backSideOf(pair[1], pair), null)
  const three = foldPages([doc('1', 'ID-Front'), doc('2', 'ID-Rückseite'), doc('3', 'Pass')])
  assert.equal(backSideOf(three[0], three), null)
  assert.equal(withoutSide('ID-Frontseite'), 'ID')
  assert.equal(withoutSide('Ausweis (Vorderseite)'), 'Ausweis')
  assert.equal(withoutSide('Vorderseite'), 'Vorderseite')
})
