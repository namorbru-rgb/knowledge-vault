import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarEntries, dayKey, eventStart, monthDays, monthWeeks } from '../frontend/src/lib/calendar.js'
import { transcriptMessage } from '../frontend/src/lib/transcriptStatus.js'

test('calendar shows appointments and document expiry, sorted, without other health data', () => {
  const rows = [
    { id:'d', kind:'document', title:'Pass', expires_on:'2027-01-05', occurred_at:'2026-01-01T00:00:00Z', details:{} },
    { id:'x', kind:'document', title:'Ohne Ablauf', expires_on:null, occurred_at:'2027-01-05T00:00:00Z', details:{} },
    { id:'c', kind:'contract', title:'Hausrat', expires_on:'2027-01-06', occurred_at:'2026-01-01T00:00:00Z', details:{} },
    { id:'s', kind:'symptom', title:'Privat', occurred_at:eventStart('2027-01-05','07:00'), details:{} },
    { id:'b', kind:'visit', title:'Zahnarzt', occurred_at:eventStart('2027-01-05','14:30'), details:{} },
    { id:'a', kind:'reminder', title:'Ferien', occurred_at:eventStart('2027-01-04',''), details:{ all_day:true } },
  ]
  assert.deepEqual(calendarEntries(rows).map(e => [e.day,e.time,e.title]), [
    ['2027-01-04','','Ferien'], ['2027-01-05','','Pass läuft ab'], ['2027-01-05','14:30','Zahnarzt'], ['2027-01-06','','Frist: Hausrat'],
  ])
})
test('month grid starts on Monday and covers the whole month', () => {
  const days = monthDays(2027, 1)
  assert.equal(days.length, 42)
  assert.equal(days[0].key, '2027-02-01')
  assert.equal(days.filter(d => d.inMonth).length, 28)
  assert.equal(monthDays(2026, 10)[0].key, '2026-10-26')
  assert.equal(new Set(monthDays(2026, 9).map(d => d.key)).size, 42)
})
test('all-day events remind in the morning and invalid dates are rejected', () => {
  assert.equal(new Date(eventStart('2027-03-01','')).getHours(), 8)
  assert.equal(dayKey(eventStart('2027-03-01','23:59')), '2027-03-01')
  assert.throws(() => eventStart('', ''))
})
test('transcript messages explain the real state', () => {
  assert.equal(transcriptMessage({ transcript_status:'done' }), '')
  assert.match(transcriptMessage({ transcript_status:'pending', transcript_error:'Direct transcription: no_spoken_transcript' }), /nicht gesprochen/)
  assert.match(transcriptMessage({ transcript_status:'pending', transcript_error:'downloader_failed: ERROR: Cannot parse data' }), /nicht geladen/)
  assert.match(transcriptMessage({ transcript_status:'pending', transcript_error:'authentication_required: x' }), /Anmeldung/)
  assert.match(transcriptMessage({ transcript_status:'pending' }), /wartet/)
  assert.match(transcriptMessage({ transcript_status:'processing', transcript_error:'downloader_failed' }), /in Verarbeitung/)
})
test('the compact month shows only its own weeks', () => {
  assert.deepEqual([[2027, 1], [2026, 11], [2026, 10]].map(([y, m]) => monthWeeks(y, m).length), [4, 5, 6])
})
