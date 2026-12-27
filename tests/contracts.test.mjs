import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setup } from './helpers/database.mjs'
import { byDeadline, deadlineText, nextDeadline, parseAmount, remindedContracts, yearlyCost } from '../frontend/src/lib/contracts.js'

const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', C='00000000-0000-4000-8000-000000000003', P='00000000-0000-4000-8000-000000000011'
const migration = name => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8')

test('amounts accept Swiss notation and reject anything unclear', () => {
  assert.deepEqual(["1'250.50", '1’250,50'.replace(',', '.'), '1250,5', 'CHF 90.–', ' 12 '].map(parseAmount), [1250.5, 1250.5, 1250.5, 90, 12])
  assert.equal(parseAmount(''), null)
  for (const bad of ['1.250.50', '-5', 'viel', '1,250']) assert.throws(() => parseAmount(bad), /Betrag/)
})
test('yearly cost adds recurring amounts only', () => {
  const row = (amount, interval) => ({ details: { amount, interval } })
  assert.equal(yearlyCost([row(10, 'monthly'), row(100, 'quarterly'), row(50, 'half_yearly'), row(200, 'yearly'), row(999, 'once'), row(null, 'yearly')]), 820)
})
test('a finished deadline moves on by its interval, past today and to the end of short months', () => {
  assert.equal(nextDeadline('2026-12-31', 'yearly', '2026-12-20'), '2027-12-31')
  assert.equal(nextDeadline('2027-01-31', 'monthly', '2027-01-31'), '2027-02-28')
  assert.equal(nextDeadline('2024-02-29', 'yearly', '2027-03-01'), '2028-02-29')
  assert.equal(nextDeadline('2026-11-30', 'quarterly', '2026-11-20'), '2027-02-28')
  assert.equal(nextDeadline('2027-02-28', 'monthly', '2027-02-28', 31), '2027-03-31', 'returns to the original day')
  assert.equal(nextDeadline('2027-02-28', 'yearly', '2027-02-28', 29), '2028-02-29')
  assert.equal(nextDeadline('2027-01-31', 'once', '2027-01-31'), null)
  assert.deepEqual(['2027-01-01', '2027-01-02', '2027-01-08', '2026-12-31', '2026-12-29'].map(d => deadlineText(d, '2027-01-01')),
    ['heute', 'morgen', 'in 7 Tagen', 'seit gestern überfällig', 'seit 3 Tagen überfällig'])
  assert.deepEqual([{ title: 'c' }, { title: 'b', expires_on: '2027-02-01' }, { title: 'a' }].sort(byDeadline).map(r => r.title), ['b', 'a', 'c'])
})
test('after a reminder only the contracts it was about are shown', () => {
  const row = (title, expires_on, details = {}, kind = 'contract') => ({ title, expires_on, details, kind })
  assert.deepEqual(remindedContracts([row('week', '2027-01-08'), row('month', '2027-01-31'), row('later', '2027-01-15'), row('tomorrow', '2027-01-02'),
    row('muted', '2027-01-08', { notify: false }), row('none', null), row('file', '2027-01-08', {}, 'document')], '2027-01-01').map(r => r.title), ['tomorrow', 'week', 'month'])
})
test('contracts: private until shared, checked details, reminders 30, 7 and 1 day ahead', async () => {
  const db = await setup()
  const as = async (id, sql) => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); set role authenticated`)
    try { return (await db.query(sql)).rows } finally { await db.exec('reset role') }
  }
  try {
    await db.exec(`create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id),not_after timestamptz);
      alter table auth.users add banned_until timestamptz;
      create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
      create schema vault; create table vault.decrypted_secrets(name text,decrypted_secret text);
      insert into auth.sessions values('${A}','${A}',null),('${B}','${B}',null),('${C}','${C}',null);`)
    await db.exec(await migration('20261013200054_family_hub_runtime.sql'))
    await db.exec(`create or replace function fh_private.live_session() returns boolean language sql stable as $$select true$$;`)
    // Kinds added by other migrations must survive.
    await db.exec(`alter table fh_resources drop constraint fh_resources_kind_check;
      alter table fh_resources add constraint fh_resources_kind_check check (kind in
      ('symptom','case','visit','hospital','examination','prescription','medication','nutrition','reminder','document','note'))`)
    const sql = await migration('20261227180000_contracts.sql')
    await db.exec(sql); await db.exec(sql)
    await db.exec(`update kv_persons set fh_kind='self' where id='${P}'`)

    const add = (details, title = 'Synthetic insurance') => as(A, `insert into fh_resources(owner_id,person_id,kind,title,expires_on,details)
      values('${A}','${P}','contract','${title}','2027-03-31','${JSON.stringify(details)}') returning id`)
    const good = { category: 'insurance', interval: 'yearly', amount: 420.5 }
    const [{ id }] = await add(good)
    await add({ ...good, amount: null, notify: false }, 'No reminder')
    for (const bad of [{}, { ...good, category: 'other' }, { ...good, interval: 'daily' }, { ...good, amount: '420' }, { ...good, amount: -1 }])
      await assert.rejects(add(bad), /fh_contract_details/)
    await as(A, `insert into fh_resources(owner_id,person_id,kind,title) values('${A}','${P}','note','Other kind')`)

    assert.equal((await as(B, 'select id from fh_resources')).length, 0)
    const family = (await as(A, `select fh_create_family('Synthetic','A') as id`))[0].id
    await as(A, `select fh_add_member('${family}','${B}','B','member')`)
    assert.equal((await as(B, 'select id from fh_resources')).length, 0, 'membership alone shows nothing')
    await as(A, `insert into fh_grants(resource_id,recipient_id,permission) values('${id}','${B}','edit')`)
    assert.equal((await as(B, `update fh_resources set expires_on='2027-04-30' where id='${id}' returning id`)).length, 1)
    assert.equal((await as(B, `delete from fh_resources where id='${id}' returning id`)).length, 0)
    assert.equal((await as(C, 'select id from fh_resources')).length, 0)

    for (const [n, user] of [A, B, C].entries())
      await db.query(`insert into fh_push_subscriptions(user_id,endpoint,p256dh,auth,session_id,timezone)
        values('${user}','https://fcm.googleapis.com/${n}','${'a'.repeat(87)}','${'b'.repeat(22)}','${user}','Europe/Zurich')`)
    const queued = async at => (await db.query(`select fh_queue_reminders('${at}') as n`)).rows[0].n
    assert.equal(await queued('2027-03-31T07:01:00Z'), 2, '30 days ahead, 09:00 summer time, owner and recipient')
    assert.equal(await queued('2027-03-31T07:02:00Z'), 0, 'only once')
    assert.equal(await queued('2027-04-01T07:01:00Z'), 0)
    assert.equal(await queued('2027-04-23T07:01:00Z'), 2)
    assert.equal(await queued('2027-04-29T07:01:00Z'), 2)
    await assert.rejects(as(A, 'select fh_queue_reminders()'), /permission denied/)
  } finally { await db.close() }
})
