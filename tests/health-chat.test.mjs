import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPrompt, readAnswer, readFailure, readLimit, readRequest, REGIONS } from '../supabase/functions/family-chat/chat.mjs'
import { bodyRegions } from '../frontend/src/lib/bodyRegions.js'
import { entryChange, entryRecord } from '../frontend/src/lib/healthEntry.js'
import { encodeWav } from '../frontend/src/lib/recorder.js'

const persons = [{ id: 'a', name: 'Anna' }, { id: 'b', name: 'Berta' }]
const context = { persons, person: 'Anna', personId: 'a', today: '2026-12-27', entries: [{ nr: 1, title: 'Husten', person: 'Anna' }],
  cases: [{ id: 'case-a', title: 'Testfall', person_id: 'a' }, { id: 'case-b', title: 'Anderer', person_id: 'b' }] }
const answer = value => readAnswer(JSON.stringify(value), context)

test('Chat und App kennen dieselben Körperstellen', () => {
  assert.deepEqual([...REGIONS].sort(), Object.keys(bodyRegions).sort())
})
test('Anfragen werden begrenzt', () => {
  assert.equal(readRequest(null), null)
  assert.equal(readRequest({ messages: [{ role: 'assistant', content: 'x' }] }), null)
  assert.equal(readRequest({ messages: [], audio: 'kein base64!' }), null)
  assert.equal(readRequest({ messages: [{ role: 'system', content: 'x' }] }).messages[0].role, 'user')
  assert.ok(buildPrompt(context).includes('Heute ist Sonntag, 2026-12-27'))
})
test('Antworten des Modells werden geprüft, bevor etwas gespeichert wird', () => {
  const result = answer({ antwort: 'Ist notiert.', profil: 'Anna', eintraege: [
    { art: 'beschwerde', titel: 'Kribbeln', stelle: 'Lippe', staerke: 99, von: '2027-05-01', dauert_an: true, vorfall: 2 },
    { art: 'arzttermin', titel: 'Kontrolle', von: '2027-01-13', uhrzeit: '08:00', vorfall: '1' },
    { art: 'loeschen', titel: 'Unbekannte Art' }, { art: 'befinden', titel: '' }],
  aenderungen: [{ nr: 1, staerke: 5 }, { nr: 7, loeschen: true }, { nr: 1, von: 'gestern' }] })
  assert.equal(result.create.length, 2)
  assert.deepEqual([result.create[0].from_date, result.create[0].intensity, result.create[0].case_id], ['2026-12-27', null, null],
    'keine Zukunft, keine erfundene Stärke, kein Vorfall einer anderen Person')
  assert.deepEqual([result.create[1].from_date, result.create[1].time, result.create[1].case_id], ['2027-01-13', '08:00', 'case-a'])
  assert.deepEqual(result.change, [{ nr: 1, intensity: 5 }])
  assert.equal(answer({ antwort: 'x', profil: 'Fremd' }).personId, 'a')
  assert.equal(answer({ antwort: 'x', profil: 'Berta' }).personId, 'b')
  assert.equal(readAnswer('kein JSON', context), null)
  assert.equal(answer({}), null)
})
test('Einträge und Korrekturen im Format der Datenbank', () => {
  const now = new Date(2026, 11, 27, 12)
  const record = entryRecord({ title: 'Husten', from_date: '2026-12-26', ongoing: true }, 'Seit gestern Husten', now)
  assert.equal(record.kind, 'symptom')
  assert.equal(record.details.said, 'Seit gestern Husten')
  assert.equal(record.details.period.ongoing, true)
  const ended = entryChange(record, { nr: 1, to_date: '2026-12-27', intensity: 0 }, now)
  assert.equal(ended.intensity, 0)
  assert.equal(ended.details.period.ongoing, false)
  assert.equal(entryChange(record, { nr: 1, ongoing: false }, now).details.period.to_date, '2026-12-26')
  const task = entryRecord({ kind: 'reminder', title: 'Formular', from_date: '2026-12-30' }, '', now)
  assert.deepEqual([task.details.todo, task.details.all_day, new Date(task.occurred_at).getHours()], [true, true, 8])
})
test('Aufnahme wird gültiges WAV', () => {
  const wav = encodeWav(Float32Array.from([0, 1, -1]))
  assert.equal(Buffer.from(wav.slice(0, 4)).toString(), 'RIFF')
  assert.equal(wav.length, 50)
  assert.equal(new DataView(wav.buffer).getInt16(46, true), 32767)
})
test('Termine lassen sich im Gespräch verschieben, Beschwerden nicht in die Zukunft', () => {
  const now = new Date(2026, 11, 27, 12)
  const [change] = answer({ antwort: 'Verschoben.', aenderungen: [{ nr: 1, von: '2027-01-15', uhrzeit: '10:30' }] }).change
  assert.deepEqual(change, { nr: 1, from_date: '2027-01-15', time: '10:30' })
  const visit = entryRecord({ kind: 'visit', title: 'Kontrolle', from_date: '2027-01-13' }, '', now)
  const moved = entryChange(visit, change, now)
  assert.equal(new Date(moved.occurred_at).getTime(), new Date(2027, 0, 15, 10, 30).getTime())
  assert.equal(moved.details.all_day, undefined)
  assert.equal(new Date(entryChange(visit, { nr: 1, from_date: '2027-01-20' }, now).occurred_at).getTime(), new Date(2027, 0, 20, 8).getTime())
  const cough = entryRecord({ title: 'Husten', from_date: '2026-12-26', ongoing: true }, '', now)
  assert.equal(entryChange(cough, { nr: 1, from_date: '2027-01-15' }, now).occurred_at, undefined)
})
test('Berichtigungen an offenen Vorfällen', () => {
  assert.deepEqual(answer({ antwort: 'Berichtigt.', aenderungen: [{ vorfall: 1, seite: 'links' }, { vorfall: 9, seite: 'links' }, { vorfall: 2 }] }).change,
    [{ case_id: 'case-a', side: 'links' }])
  const row = { kind: 'symptom', title: 'Schmerzen im Knie (rechts)', details: { side: 'rechts' } }
  assert.deepEqual(entryChange(row, { nr: 1, side: 'links' }), { title: 'Schmerzen im Knie (links)', details: { side: 'links' } })
})
test('Aufgebrauchtes Guthaben ist von einer Störung unterscheidbar', () => {
  assert.deepEqual(readFailure(403, 'Key limit exceeded; resets 2026-12-28T00:00:00.000Z.'), { stage: 'provider_limit', resets: '2026-12-28T00:00:00.000Z' })
  assert.deepEqual(readFailure(403, 'Forbidden'), { stage: 'provider_403', resets: null })
  const sunday = new Date('2026-12-27T17:00:00Z'), monday = new Date('2026-12-28T10:00:00Z')
  assert.equal(readLimit({ limit_remaining: 0, limit_reset: 'weekly' }, sunday).resets, '2026-12-28T00:00:00.000Z')
  assert.equal(readLimit({ limit_remaining: 0, limit_reset: 'weekly' }, monday).resets, '2027-01-04T00:00:00.000Z')
  assert.deepEqual(readLimit({ limit_remaining: 3, limit_reset: 'weekly' }, sunday), { ready: true, resets: null })
  assert.equal(readLimit({ limit_remaining: null }).ready, true)
})
