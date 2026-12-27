import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setup } from './helpers/database.mjs'
import { readMessage, readTranscript } from '../supabase/functions/family-puk/puk.mjs'
import { prompt, readAnswer } from '../backend/puk/bridge.mjs'
import { spokenText } from '../frontend/src/lib/voice.js'

const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002'
const id = n => `00000000-0000-4000-8000-0000000003${String(n).padStart(2, '0')}`
const key = 'a'.repeat(64), otherKey = 'b'.repeat(64)

test('only a valid text or recording is accepted', () => {
  assert.deepEqual(readMessage({ id: id(1), text: ' Hallo ' }), { id: id(1), text: 'Hallo' })
  assert.deepEqual(readMessage({ id: id(1), audio: 'UklG' }), { id: id(1), audio: 'UklG' })
  for (const bad of [null, {}, { id: id(1) }, { text: 'x' }, { id: 'x', text: 'x' }, { id: id(1), text: ' ' }, { id: id(1), text: 'x'.repeat(4001) }, { id: id(1), audio: '<b>' }]) assert.equal(readMessage(bad), null)
  assert.equal(readTranscript('```json\n{"text":" Hallo Puk "}\n```'), 'Hallo Puk')
  assert.equal(readTranscript('{"text":""}'), '')
  assert.equal(readTranscript('Hallo'), null)
})
test('the bridge reads only answer texts and keeps the confirmation rule by default', () => {
  assert.equal(readAnswer('Hinweis\n{"result":{"payloads":[{"text":"Eins."},{"text":"intern","isReasoning":true},{"text":"kaputt","isError":true},{"text":" Zwei. "}]}}'), 'Eins.\n\nZwei.')
  assert.equal(readAnswer('{"payloads":[{"text":"Ja."}]}'), 'Ja.')
  for (const bad of ['', 'Fehler: secret', '{"result":{"meta":{"text":"intern"}}}']) assert.equal(readAnswer(bad), '')
  for (const mode of [undefined, 'ask', 'other']) assert.match(prompt('Frage', mode), /in Telegram bestätigen/)
  assert.doesNotMatch(prompt('Frage', 'full'), /bestätigen/)
})
test('spoken text has no markup', () => {
  assert.equal(spokenText('# Titel\n- **Eins** und [Seite](https://x.example)\nhttps://y.example'), 'Titel\nEins und Seite\nLink')
})
test('questions run once, one at a time, and only for the linked account', async () => {
  const db = await setup()
  const sql = await readFile(new URL('../supabase/migrations/20261227200000_puk.sql', import.meta.url), 'utf8')
  const claim = async hash => (await db.query('select fh_puk_claim($1) as r', [hash])).rows[0].r
  const answer = async (hash, n, text) => (await db.query('select fh_puk_answer($1,$2,$3) as r', [hash, id(n), text])).rows[0].r
  const ask = (n, age = '0 minutes', user = A) => db.query(`insert into fh_puk_messages(id,user_id,question,created_at) values('${id(n)}','${user}','Frage ${n}',now()-interval '${age}')`)
  const status = async n => (await db.query(`select status,answer from fh_puk_messages where id='${id(n)}'`)).rows[0]
  try {
    await db.exec(sql); await db.exec(sql)
    await assert.rejects(ask(1), /foreign key/, 'no access row, no message')
    await db.exec(`insert into fh_puk_access(user_id,bridge_hash) values('${A}','${key}'),('${B}','${otherKey}')`)
    assert.equal(await claim('c'.repeat(64)), null)
    assert.deepEqual(await claim(key), {})
    await ask(1, '1 minute'); await ask(2); await ask(3, '6 minutes')
    assert.deepEqual(await claim(key), { id: id(1), question: 'Frage 1' })
    assert.equal((await status(3)).status, 'failed', 'too old to run')
    assert.deepEqual(await claim(key), {}, 'one at a time')
    assert.deepEqual(await claim(otherKey), {}, 'never another account')
    assert.equal(await answer(otherKey, 1, 'fremd'), false)
    assert.equal(await answer(key, 2, 'zu früh'), false)
    assert.equal(await answer(key, 1, ' Antwort '), true)
    assert.deepEqual(await status(1), { status: 'done', answer: 'Antwort' })
    assert.equal(await answer(key, 1, 'nochmals'), false)
    assert.equal((await claim(key)).id, id(2))
    await db.exec(`update fh_puk_messages set claimed_at=now()-interval '13 minutes' where id='${id(2)}'`)
    assert.deepEqual(await claim(key), {}, 'an unclear run is not repeated')
    assert.equal((await status(2)).status, 'failed')
    assert.equal(await answer(key, 2, 'spät'), true, 'a late answer still arrives')
    for (const role of ['anon', 'authenticated']) {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','${A}',false); set role ${role}`)
      for (const q of ['select * from fh_puk_messages', 'select * from fh_puk_access', `select fh_puk_claim('${key}')`, `select fh_puk_answer('${key}','${id(1)}','x')`]) await assert.rejects(db.query(q), /permission denied/)
      await db.exec('reset role')
    }
    await db.exec(`delete from fh_puk_access where user_id='${A}'`)
    assert.equal(await claim(key), null)
    assert.equal((await db.query('select * from fh_puk_messages')).rows.length, 0)
  } finally { await db.close() }
})
