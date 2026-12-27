import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setup } from './helpers/database.mjs'

const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', C='00000000-0000-4000-8000-000000000003'
const P='00000000-0000-4000-8000-000000000011', CARE='00000000-0000-4000-8000-000000000041'
const migration = name => readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8')
async function as(db, id, sql) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); set role authenticated`)
  return (await db.query(sql)).rows
}
const create = (person, kind, title, intensity = 'null') =>
  `select fh_create_for_person('${person}','${kind}','${title}',now(),${intensity},'{"notes":"synthetic"}') as id`

test('care profiles are shared with caregivers only; own profiles stay private', async () => {
  const db = await setup()
  try {
    await db.exec(`alter table auth.users add email text;
      create function fh_private.live_session() returns boolean language sql stable as $$select true$$;
      grant execute on function fh_private.live_session() to authenticated;`)
    await db.exec(await migration('20261018170000_family_profile_delegation.sql'))
    // Another migration may have added a kind in the meantime; it must survive.
    await db.exec(`alter table fh_resources drop constraint fh_resources_kind_check;
      alter table fh_resources add constraint fh_resources_kind_check check (kind in
      ('symptom','case','visit','hospital','examination','prescription','medication','nutrition','reminder','document','contract'))`)
    const sql = await migration('20261227140000_health_care_profiles.sql')
    await db.exec(sql); await db.exec(sql)

    const family = (await as(db, A, `select fh_create_family('Synthetic','A') as id`))[0].id
    await as(db, A, `select fh_add_member('${family}','${B}','B','member')`)
    await as(db, A, `select fh_add_member('${family}','${C}','C','member')`)
    await as(db, A, `update kv_persons set fh_kind='self' where id='${P}'`)
    await as(db, A, `insert into kv_persons(id,user_id,name,fh_kind) values('${CARE}','${A}','Synthetic relative','care')`)
    await as(db, A, `insert into fh_resources(owner_id,person_id,kind,title) values('${A}','${P}','contract','Other kind')`)
    const old = (await as(db, A, create(CARE, 'visit', 'Older visit')))[0].id
    const own = (await as(db, A, create(P, 'symptom', 'Private complaint')))[0].id
    await assert.rejects(as(db, A, create(P, 'symptom', 'Out of range', 11)))
    await assert.rejects(as(db, A, create(P, 'unknown', 'Unknown kind')))

    assert.equal((await as(db, B, 'select * from fh_resources')).length, 0, 'no access before the owner appoints a caregiver')
    await assert.rejects(as(db, B, create(CARE, 'note', 'Not yet allowed')))
    await as(db, A, `insert into fh_profile_care(person_id,caregiver_id) values('${CARE}','${B}'),('${P}','${B}')`)

    assert.deepEqual((await as(db, B, 'select id from fh_resources')).map(r => r.id), [old],
      'caregiver reads the care profile, not the owner’s own older entries')
    assert.deepEqual((await as(db, B, 'select name from fh_selectable_profiles()')).map(r => r.name), ['Synthetic relative', 'Synthetic A'])
    assert.equal((await as(db, B, `update fh_resources set details='{"notes":"edited"}' where id='${old}' returning id`)).length, 1)
    assert.equal((await as(db, B, `update fh_resources set title='x' where id='${own}' returning id`)).length, 0)
    assert.equal((await as(db, B, `delete from fh_resources where id='${old}' returning id`)).length, 0, 'entries of others stay')
    const note = (await as(db, B, create(CARE, 'note', 'Quiet night')))[0].id
    assert.equal((await as(db, A, `select * from fh_resources where id='${note}'`)).length, 1)
    assert.equal((await as(db, B, `delete from fh_resources where id='${note}' returning id`)).length, 1, 'own entry can be undone')
    await as(db, B, create(CARE, 'note', 'Second note'))

    assert.equal((await as(db, C, 'select * from fh_resources')).length, 0, 'other family members see nothing')
    assert.equal((await as(db, C, 'select * from fh_selectable_profiles()')).length, 0)
    await assert.rejects(as(db, C, `insert into fh_profile_care(person_id,caregiver_id) values('${CARE}','${C}')`))

    await as(db, A, `delete from fh_profile_care where person_id='${CARE}'`)
    assert.equal((await as(db, B, `select * from fh_resources where person_id='${CARE}'`)).length, 0, 'ending care ends all access')
  } finally { await db.close() }
})
