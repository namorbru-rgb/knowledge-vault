import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCalendarPrompt, readCalendarAnswer } from '../supabase/functions/family-chat/calendar.mjs'
import { readLink, readShared, toEntries } from '../supabase/functions/family-calendar/entries.mjs'
import { parseEventSentence } from '../frontend/src/lib/eventSentence.js'
import { companyEntries } from '../frontend/src/lib/calendar.js'

const persons = [{ id: 'a', name: 'Anna' }, { id: 'b', name: 'Berta' }], context = { persons, person: 'Anna', personId: 'a', today: '2026-12-27' }
const now = new Date(2026, 11, 27, 18), parse = text => { const e = parseEventSentence(text, { now, persons }); return [e.title, e.day, e.time] }

test('einfache Terminsätze gehen auch ohne KI', () => {
  assert.deepEqual(parse('Zahnarzt am Dienstag um 14 Uhr'), ['Zahnarzt', '2026-12-29', '14:00'])
  assert.deepEqual(parse('Elternabend morgen Abend um halb acht'), ['Elternabend', '2026-12-28', '19:30'])
  assert.deepEqual(parse('Fussball Samstagmorgen um 9'), ['Fussball', '2027-01-02', '09:00'])
  assert.deepEqual(parse('Termin beim Coiffeur am 5. Januar 9:30'), ['Coiffeur', '2027-01-05', '09:30'])
  assert.deepEqual(parse('Kontrolle am 3.2. viertel vor drei'), ['Kontrolle', '2027-02-03', '14:45'])
  assert.deepEqual(parse('Sonntag Brunch'), ['Brunch', '2027-01-03', null])
  assert.deepEqual(parse('Steuern abgeben'), ['Steuern abgeben', null, null])
  assert.deepEqual(parse('Regal in Raum 3 am Montag'), ['Regal in Raum 3', '2026-12-28', null])
  const lunch = parseEventSentence('Mittagessen übermorgen von 12 bis 13:30 Uhr mit Berta', { now, persons })
  assert.deepEqual([lunch.day, lunch.time, lunch.end_time, lunch.person_id], ['2026-12-29', '12:00', '13:30', 'b'])
})
test('Terminvorschläge der KI werden geprüft', () => {
  assert.match(buildCalendarPrompt(context), /Heute ist Sonntag 2026-12-27\..*Dienstag 2026-12-29/)
  const { events } = readCalendarAnswer(JSON.stringify({ antwort: 'Ist eingetragen.', termine: [
    { titel: 'Zahnarzt', art: 'arztbesuch', person: 'Berta', datum: '2026-12-29', uhrzeit: '14:00', bis_uhrzeit: '13:00' },
    { titel: 'Ausflug', art: 'unbekannt', person: 'Fremd', datum: '2026-02-31', uhrzeit: '25:00' }, { titel: '' }] }), context)
  assert.equal(events.length, 2)
  assert.deepEqual(events[0], { title: 'Zahnarzt', kind: 'visit', person_id: 'b', day: '2026-12-29', time: '14:00', end_time: null, notes: '' })
  assert.deepEqual([events[1].kind, events[1].person_id, events[1].day, events[1].time], ['reminder', 'a', null, null])
  assert.equal(readCalendarAnswer('kein JSON', context), null)
  assert.equal(readCalendarAnswer('{}', context), null)
})
test('KAMA-net-Termine nur mit gültiger Verknüpfung', () => {
  const id = '00000000-0000-4000-8000-000000000001'
  assert.equal(readLink(undefined), null)
  assert.equal(readLink({ kama_calendar: { users: ['x),id.neq.(y'], employees: 'alle' } }), null)
  assert.deepEqual(readLink({ kama_calendar: { users: [id] } }), { users: [id], employees: [] })
})
test('KAMA-net-Termine in Schweizer Zeit, ohne Doppel und Abgesagtes', () => {
  const entries = toEntries([
    { id: '1', title: 'Privat', start_time: '2027-01-05T13:00:00Z', end_time: '2027-01-05T14:00:00Z', status: 'planned' },
    { id: '2', title: 'Muster', start_time: '2027-01-05T13:00:00Z', end_time: null, status: 'planned' },
    { id: '3', title: 'Abgesagt', start_time: '2027-01-05T13:00:00Z', end_time: null, status: 'cancelled' },
    { id: '4', title: 'Messe', start_time: '2027-07-05T22:00:00Z', end_time: '2027-07-07T22:00:00Z', status: 'planned' },
  ], [{ entry_id: '1', title: 'Muster', description: 'Notiz\n\nOrt: Musterweg 1' }])
  assert.deepEqual(entries, [
    { id: '1', owner: '', title: 'Muster', place: 'Musterweg 1', day: '2027-01-05', last_day: '2027-01-05', time: '14:00', end_time: '15:00' },
    { id: '4', owner: '', title: 'Messe', place: '', day: '2027-07-06', last_day: '2027-07-07', time: '', end_time: '' },
  ])
  assert.deepEqual(companyEntries(entries).map(e => [e.day, e.time, e.until]), [['2027-01-05', '14:00', '15:00'], ['2027-07-06', '', ''], ['2027-07-07', '', '']])
})
test('Freigegebene KAMA-net-Termine zeigen private Titel nur mit ausdrücklicher Erlaubnis', () => {
  const owner = '00000000-0000-4000-8000-000000000001'
  assert.deepEqual(readShared(undefined), [])
  assert.deepEqual(readShared({ kama_calendar_shared: [{ owner: 'x' }, null, { owner, private_titles: 'true' }] }), [{ owner, privateTitles: false }])
  assert.equal(readShared({ kama_calendar_shared: [{ owner, private_titles: true }] })[0].privateTitles, true)
  const rows = [
    { id: '1', title: 'Geheim', is_private: true, start_time: '2027-01-05T13:00:00Z', end_time: null },
    { id: '2', title: 'Geheim', entry_type: 'private', start_time: '2027-01-06T13:00:00Z', end_time: null },
    { id: '3', title: 'Sitzung', is_private: false, entry_type: 'internal', start_time: '2027-01-07T13:00:00Z', end_time: null },
  ]
  const shown = toEntries(rows, [{ entry_id: '1', title: 'Geheim', description: 'Ort: Geheim' }], { owner: 'Tom', privateTitles: false })
  assert.deepEqual(shown.map(e => [e.owner, e.title, e.place]), [['Tom', 'Privat', ''], ['Tom', 'Privat', ''], ['Tom', 'Sitzung', '']])
})
test('Mit Erlaubnis sieht die Familie Titel und Ort privater Termine', () => {
  const [entry] = toEntries([{ id: '1', title: 'Privat', is_private: true, start_time: '2027-01-05T13:00:00Z' }],
    [{ entry_id: '1', title: 'Coiffeur', description: 'Ort: Musterweg 1' }], { owner: 'Tom', privateTitles: true })
  assert.deepEqual([entry.owner, entry.title, entry.place], ['Tom', 'Coiffeur', 'Musterweg 1'])
})
