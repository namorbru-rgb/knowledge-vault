import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { analyseRequest, checkRequest, isPause, material, readAnalysis, readCheck, readPost, xPostId, youtubeId } from '../supabase/functions/knowledge-insight/insight.mjs'

const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002', C = '00000000-0000-4000-8000-000000000003'
const id = n => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`
const long = 'Knoblauch und Zitrone in Wasser kochen, danach eine Woche lang jeden Morgen ein kleines Glas trinken'

test('sources are recognised and only readable entries reach the model', () => {
  assert.equal(youtubeId('https://youtu.be/abcdefghijk?si=x'), 'abcdefghijk')
  assert.equal(youtubeId('https://www.youtube.com/shorts/abcdefghijk'), 'abcdefghijk')
  assert.equal(youtubeId('https://youtube.com.example.com/watch?v=abcdefghijk'), null)
  assert.equal(xPostId('https://x.com/someone/status/2135873544299172211?s=46'), '2135873544299172211')
  assert.equal(xPostId('https://example.com/a/status/2135873544299172211'), null)
  assert.match(readPost({ tweet: { text: 'Hallo', author: { name: 'Mara' }, quote: { text: 'Zitat', author: { name: 'Ben' } } } }), /Mara[\s\S]*Hallo[\s\S]*Ben[\s\S]*Zitat/)
  assert.equal(readPost(null), '')

  assert.equal(analyseRequest({ type: 'video', url: 'https://facebook.com/reel/1', title: 'Wow #health #tipps', description: 'https://a.b/c' }), null)
  assert.equal(material({ url: 'u', title: long, description: long }).match(/Knoblauch/g).length, 1)
  const text = analyseRequest({ type: 'video', url: 'https://facebook.com/reel/1', title: 'Hausmittel', spoken: long })
  assert.equal(text.provider.zdr, true)
  const video = analyseRequest({ type: 'video', url: 'https://youtu.be/abcdefghijk', title: 'geheim' })
  assert.equal(video.messages[1].content[1].video_url.url, 'https://www.youtube.com/watch?v=abcdefghijk')
  assert.doesNotMatch(JSON.stringify(video), /geheim/)
})

test('answers are cleaned and a verdict needs a source the search really returned', () => {
  assert.equal(readAnalysis('kein json'), null)
  const { result } = readAnalysis(JSON.stringify({ titel: 'T', zusammenfassung: 'Heisst: gross wie Strasse ß', kernaussagen: ['a', 'a', 3], behauptungen: ['1', '2', '3', '4', '5'] }))
  assert.match(result.zusammenfassung, /ss$/)
  assert.deepEqual(result.kernaussagen, ['a'])
  assert.equal(result.behauptungen.length, 4)
  assert.deepEqual(result.zutaten, [])

  const claims = [{ aussage: 'eins' }, { aussage: 'zwei' }, { aussage: 'drei' }]
  assert.match(checkRequest(claims).messages[1].content, /2\. zwei/)
  const seen = [{ type: 'url_citation', url_citation: { url: 'https://www.bag.admin.ch/a/', title: 'BAG' } }]
  const checked = readCheck(JSON.stringify({ urteile: [
    { nr: 1, urteil: 'widerlegt', grund: 'Nein.', quellen: ['https://bag.admin.ch/a'] },
    { nr: 2, urteil: 'belegt', grund: 'Ja.', quellen: ['https://erfunden.example/x', 'javascript:alert(1)'] },
  ] }), seen, claims)
  assert.deepEqual(checked[0], { aussage: 'eins', urteil: 'widerlegt', grund: 'Nein.', quellen: [{ url: 'https://www.bag.admin.ch/a/', titel: 'BAG' }] })
  assert.deepEqual(checked.slice(1).map(c => c.urteil), ['nicht überprüfbar', 'nicht überprüfbar'])
  assert.equal(readCheck('{}', seen, claims), null)
  assert.ok(isPause(402, '') && isPause(403, 'Key limit exceeded') && !isPause(500, ''))
})

async function setup() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema fh_private; grant usage on schema auth, fh_private to authenticated, service_role;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function fh_private.live_session() returns boolean language sql stable as $$select auth.uid() is not null$$;
    create table fh_members(family_id uuid,user_id uuid);
    create table fh_knowledge_shares(owner_id uuid,recipient_id uuid);
    create table kv_videos(id uuid primary key,user_id uuid,url text,title text,description text,transcript_status text,created_at timestamptz default now());
    create table kv_video_segments(id uuid primary key default gen_random_uuid(),video_id uuid,text text,start_time float8);
    create table kv_links(id uuid primary key,user_id uuid,url text,title text,description text,main_text text,summary text,status text,created_at timestamptz default now());
    insert into auth.users values('${A}'),('${B}'),('${C}');
    insert into fh_members values('${id(90)}','${A}'),('${id(90)}','${B}'),('${id(91)}','${C}');
    insert into fh_knowledge_shares values('${A}','${B}');
    insert into kv_videos values
      ('${id(1)}','${A}','https://www.facebook.com/reel/1','Hausmittel','Text','done',now()-interval '40 days'),
      ('${id(2)}','${A}','https://www.facebook.com/reel/2','Wartet','','pending',now()-interval '5 minutes'),
      ('${id(3)}','${A}','https://youtu.be/abcdefghijk','Neu','','pending',now()-interval '5 minutes'),
      ('${id(4)}','${A}','https://youtu.be/abcdefghijl','Zu frisch','','pending',now());
    insert into kv_video_segments(video_id,text,start_time) values('${id(1)}','mit Ingwer',5),('${id(1)}','Tee',1);
    insert into kv_links values('${id(5)}','${B}','https://beispiel.ch','Seite','','Inhalt',null,'done',now()-interval '30 days'),
      ('${id(6)}','${B}','https://x.com/a/status/12345','Archiviert','',null,'x.com · Linkarchiv · K-16c70c3f · Recherche','done',now()-interval '1 hour');`)
  await db.exec(await readFile(new URL('../supabase/migrations/20261228070000_knowledge_insights.sql', import.meta.url), 'utf8'))
  return db
}
async function as(db, who, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${who === 'service_role' ? '' : who}',false); set role ${who === 'service_role' ? who : 'authenticated'}`)
  return Object.values((await db.query(sql, params)).rows[0] ?? {})[0]
}
const result = { titel: 'Ingwertee', zusammenfassung: 'Ein Tee gegen Übelkeit.', kernaussagen: ['Warm trinken'], schlagworte: ['Hausmittel'], zutaten: ['Ingwer'], behauptungen: [{ aussage: 'Hilft sofort' }] }
const claim = db => as(db, 'service_role', 'select kv_insight_claim(5)')
const save = (db, type, item, value) => as(db, 'service_role', 'select kv_insight_save($1,$2,$3,null,$4,0.01)', [type, item, value && JSON.stringify(value), 'm'])

test('entries are analysed once, newest first, and claims wait for a wish unless the entry is new', async () => {
  const db = await setup()
  try {
    const jobs = await claim(db)
    assert.deepEqual(jobs.map(j => j.id), [id(3), id(5), id(1)])
    assert.equal(jobs[2].spoken, 'Tee mit Ingwer')
    assert.deepEqual(await claim(db), [])
    assert.equal(await save(db, 'video', id(1), result), true)
    assert.equal(await save(db, 'video', id(3), result), true)
    assert.equal(await save(db, 'link', id(5), null), true)

    const next = await claim(db)
    assert.deepEqual(next.map(j => [j.mode, j.id]), [['check', id(3)]])
    assert.equal(await as(db, 'service_role', 'select kv_insight_save_check($1,$2,$3,0.01)', ['video', id(3), JSON.stringify([{ aussage: 'Hilft sofort', urteil: 'widerlegt' }])]), true)

    // Die Person, mit der geteilt wird, darf lesen und prüfen lassen; Fremde sehen nichts.
    const read = who => as(db, who, 'select kv_insight($1,$2)', ['video', id(1)])
    assert.equal((await read(B)).result.titel, 'Ingwertee')
    assert.equal((await read(B)).check_status, 'open')
    assert.equal(await read(C), null)
    assert.equal(await as(db, C, 'select kv_insight_request_check($1,$2)', ['video', id(1)]), null)
    assert.equal(await as(db, B, 'select kv_insight_request_check($1,$2)', ['video', id(1)]), 'wanted')
    const search = async (who, q) => (await as(db, who, 'select kv_insight_search($1)', [q])).map(x => x.id).sort()
    assert.deepEqual(await search(A, 'übelkeit ingwer'), [id(1), id(3)])
    assert.deepEqual(await search(A, 'Hausmittel Text'), [id(1)])
    assert.deepEqual(await search(C, 'ingwer'), [])
    assert.deepEqual(await search(A, '%'), [])
    await assert.rejects(as(db, A, 'select count(*) from kv_insights'), /permission denied/)
    await assert.rejects(as(db, A, 'select kv_insight_claim(1)'), /permission denied/)

    await db.exec(`reset role; delete from kv_videos where id='${id(1)}'`)
    assert.equal(await read(A), null)
  } finally { await db.close() }
})

test('a used up budget pauses everything, errors give up after three tries, late transcripts count', async () => {
  const db = await setup()
  try {
    await claim(db)
    const fail = (item, pause) => as(db, 'service_role', "select kv_insight_fail('video',$1,'analyse','X',$2)", [item, pause])
    await fail(id(3), true)
    await db.exec(`reset role; update kv_videos set created_at=now()-interval '1 hour' where id='${id(4)}'`)
    assert.deepEqual(await claim(db), [])
    await db.exec("reset role; update kv_insights set next_at=now()")
    assert.ok((await claim(db)).some(j => j.id === id(3)))
    for (let i = 0; i < 3; i++) { await fail(id(1), false); await db.exec("reset role; update kv_insights set next_at=now()"); await claim(db) }
    assert.equal((await as(db, A, 'select kv_insight($1,$2)', ['video', id(1)])).status, 'failed')

    await save(db, 'video', id(3), null)
    await db.exec(`reset role; update kv_videos set transcript_status='done' where id='${id(3)}'`)
    assert.ok((await claim(db)).some(j => j.id === id(3)))
  } finally { await db.close() }
})
