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

test('a care profile shows the linked records, and nobody else can read them', async () => {
  const db = await setup()
  const PATIENT = '00000000-0000-4000-8000-000000000051', OTHER = '00000000-0000-4000-8000-000000000052', ARCHIVE = '00000000-0000-4000-8000-000000000061'
  const records = id => as(db, id, `select fh_care_records('${CARE}') as r`).then(rows => rows[0].r)
  try {
    await db.exec(`alter table auth.users add email text;
      create function fh_private.live_session() returns boolean language sql stable as $$select true$$;
      grant execute on function fh_private.live_session() to authenticated;
      alter table storage.objects add created_at timestamptz default now();
      drop policy existing_broad_storage on storage.objects;
      create table med_events(id text,patient_id uuid,event_type text,title text,description text,event_time timestamptz default now(),is_uncertain boolean,created_at timestamptz default now());
      create table luzia_imaging(id int,patient_name text,study_date date,modality text,study_description text,body_region text,findings text,impression text,created_at timestamptz default now());
      create table med_symptoms(id text,patient_id uuid,symptom_name text,localisation text,duration_text text,onset_at timestamptz,notes text,created_at timestamptz default now());
      create table med_state_snapshots(id text,patient_id uuid,snapshot_date date,general_condition text,summary_text text,created_at timestamptz default now());
      create table med_lab_values(patient_id uuid,parameter_name text,value_num numeric,value_text text,unit text,ref_low numeric,ref_high numeric,ref_text text,status text,sample_time timestamptz);
      create table med_medication_courses(patient_id uuid,drug_name text,dosage text,unit text,frequency text,indication text,started_at date,ended_at date,is_active boolean,created_at timestamptz default now());
      create table luzia_project_archives(id uuid,patient_id uuid);
      create table luzia_archive_extractions(archive_id uuid,category text,event_date text,data jsonb);
      create table clone_wiki_pages(slug text,content_md text,updated_at timestamptz default now());`)
    await db.exec(await migration('20261018170000_family_profile_delegation.sql'))
    const sql = await migration('20261227140000_health_care_profiles.sql')
    await db.exec(sql); await db.exec(sql)
    const family = (await as(db, A, `select fh_create_family('Synthetic','A') as id`))[0].id
    await as(db, A, `select fh_add_member('${family}','${B}','B','member')`)
    await as(db, A, `select fh_add_member('${family}','${C}','C','member')`)
    await as(db, A, `insert into kv_persons(id,user_id,name,fh_kind) values('${CARE}','${A}','Synthetic relative','care')`)
    await as(db, A, `insert into fh_profile_care(person_id,caregiver_id) values('${CARE}','${B}')`)
    assert.equal(await records(A), null, 'no link, no records')
    await assert.rejects(as(db, A, `insert into fh_care_sources(person_id,patient_id) values('${CARE}','${OTHER}')`), /permission denied/)

    await db.exec(`reset role;
      insert into fh_care_sources values('${CARE}','${PATIENT}','Test, T','private/test/','test-page',now()-interval '1 day');
      insert into med_events(id,patient_id,event_type,title,created_at) values('old','${PATIENT}','lab','Reviewed',now()-interval '2 days');
      insert into med_events(id,patient_id,event_type,title) values('new','${PATIENT}','image','New picture'),('known','${PATIENT}','note','Already there'),('foreign','${OTHER}','note','Other patient');
      insert into fh_resources(owner_id,person_id,kind,title,details) values('${A}','${CARE}','note','Already there','{"source":"med_events:known"}');
      insert into luzia_imaging(id,patient_name,study_date,modality) values(1,'Test, T','2026-01-02','CT'),(2,'Someone else','2026-01-02','MRI');
      insert into med_lab_values values('${PATIENT}','Hb',100,null,'g/l',120,160,null,'L','2026-01-02'),('${OTHER}','Hb',1,null,'g/l',1,2,null,null,'2026-01-02');
      insert into luzia_project_archives values('${ARCHIVE}','${PATIENT}');
      insert into luzia_archive_extractions values('${ARCHIVE}','photo_lab_value','2026-01-03','{"parameter":"Test value","value_text":"9.9","unit":"%"}'),('${ARCHIVE}','photo_lab_value',null,'{}');
      insert into med_medication_courses(patient_id,drug_name,is_active,ended_at) values('${PATIENT}','Medicine one',true,null),('${PATIENT}','Medicine two',true,'2026-01-01');
      insert into clone_wiki_pages values('test-page',E'# Title\n\nIntro\n\n## Lead\n\nMain text.\n\n## Notes\n\nInternal');
      insert into storage.objects(bucket_id,name) values('kama-wissen','private/test/a/scan.jpg'),('kama-wissen','private/test/a/raw.json'),('kama-wissen','private/other/b.jpg'),('kama-chat','private/test/c.jpg');`)
    for (const id of [A, B]) {
      const r = await records(id)
      assert.deepEqual(r.entries.map(e => [e.id, e.kind]).sort(), [['luzia_imaging:1', 'examination'], ['med_events:new', 'examination']])
      assert.deepEqual(r.labs.map(l => [l.name, l.value, l.reference ?? null, l.checked]), [['Test value', '9.9', null, false], ['Hb', '100', '120–160', true]])
      assert.deepEqual(r.medications.map(m => [m.name, m.active]), [['Medicine one', true], ['Medicine two', false]])
      assert.deepEqual(r.files.map(f => f.name), ['scan.jpg'])
      assert.equal(r.summary.text, 'Main text.')
      assert.equal((await as(db, id, 'select * from storage.objects')).length, 2, 'only the linked folder opens')
    }
    await assert.rejects(records(C), /keine Freigabe/)
    assert.equal((await as(db, C, 'select * from storage.objects')).length, 0)
    await as(db, A, `delete from fh_profile_care where person_id='${CARE}'`)
    await assert.rejects(records(B), /keine Freigabe/)
    assert.equal((await as(db, B, 'select * from storage.objects')).length, 0, 'ending care closes the files')
  } finally { await db.close() }
})
