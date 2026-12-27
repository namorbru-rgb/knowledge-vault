import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { cleanTitle, fetchPreview, findUrl, kindOf, publicUrl, readPreview } from '../supabase/functions/knowledge-inbox/preview.mjs'

const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002', C = '00000000-0000-4000-8000-000000000003'
const V = n => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`

async function setup() {
  const db = new PGlite({ extensions: { pg_trgm } })
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage; create schema extensions; create schema fh_private;
    grant usage on schema auth, storage, fh_private to authenticated, service_role;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function fh_private.live_session() returns boolean language sql stable as $$select auth.uid() is not null$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security; grant select,delete on storage.objects to authenticated;
    create table fh_members(family_id uuid,user_id uuid,display_name text,role text);
    create table fh_knowledge_shares(owner_id uuid,recipient_id uuid);
    create table kv_mcp_shares(owner_id uuid,recipient_id uuid);
    create table kv_videos(id uuid primary key default gen_random_uuid(),user_id uuid,url text,title text,description text,notes text,person_id uuid,category_id uuid,duration_seconds int,thumbnail_url text,transcript_status text,transcript_error text,created_at timestamptz default now());
    create table kv_video_segments(id uuid primary key default gen_random_uuid(),video_id uuid,user_id uuid,text text,start_time float8,end_time float8);
    create table kv_links(id uuid primary key default gen_random_uuid(),user_id uuid,url text,title text,description text,summary text,main_text text,notes text,tags text[],person_id uuid,category_id uuid,created_at timestamptz default now());
    create table kv_photos(id uuid primary key default gen_random_uuid(),user_id uuid,storage_path text,filename text,description text,ocr_text text,objects_detected text[],created_at timestamptz default now());
    create table kv_notes(id uuid primary key default gen_random_uuid(),user_id uuid,content text,created_at timestamptz default now());
    insert into auth.users values('${A}'),('${B}'),('${C}');
    insert into fh_members values('${V(90)}','${A}','Anna','member'),('${V(90)}','${B}','Ben','admin');
    insert into kv_videos(id,user_id,url,title,description,transcript_status) values
      ('${V(1)}','${A}','https://www.facebook.com/share/r/AAA/?mibextid=x','Übungen gegen Rückenschmerzen','Drei Übungen für den Nacken','done'),
      ('${V(2)}','${A}','https://www.facebook.com/share/r/BBB/','1M views · 15K reactions | Pinecone reindeer craft','Cute #diy','done'),
      ('${V(3)}','${A}','https://www.facebook.com/share/r/CCC/','https://www.facebook.com/share/r/CCC/',null,'pending'),
      ('${V(4)}','${A}','https://www.facebook.com/share/r/DDD/','Kurzes Video','ohne Text','done'),
      ('${V(5)}','${C}','https://www.facebook.com/share/r/EEE/','Rückenschmerzen fremd','','done');
    insert into kv_video_segments(video_id,user_id,text,start_time) values
      ('${V(4)}','${A}','Zuerst die Nüsse',0),('${V(4)}','${A}','dann den Olivenölkuchen backen',7);
    insert into kv_links(user_id,url,title) values
      ('${A}','https://m.facebook.com/share/r/BBB?x=1','doppelt'),('${A}','https://www.facebook.com/share/v/FFF/','https://www.facebook.com/share/v/FFF/'),
      ('${A}','https://beispiel.ch/zopf','Zopf Rezept');
    insert into kv_notes(user_id,content) values('${A}','Geschenkidee für Omi: Vogelhaus');
  `)
  await db.exec(await readFile(new URL('../supabase/migrations/20261227130000_knowledge_library.sql', import.meta.url), 'utf8'))
  return db
}
async function as(db, id, sql, params) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id || ''}',false); set role ${id ? 'authenticated' : 'anon'}`)
  return (await db.query(sql, params)).rows
}
const find = async (db, id, query) => (await as(db, id, 'select kv_library($1) as r', [query]))[0].r

test('library finds word parts, umlauts, synonyms, speech and typos, and lists each link once', async () => {
  const db = await setup()
  try {
    const all = await find(db, A, '')
    assert.equal(all.total, 7)
    assert.equal(all.items.filter(i => i.url?.includes('BBB')).length, 1)
    assert.equal(all.items.find(i => i.url?.includes('FFF')).type, 'video', 'misfiled video links join the transcription queue')
    assert.equal(all.items.find(i => i.id === V(2)).title, 'Pinecone reindeer craft')
    assert.equal(all.items.find(i => i.id === V(3)).title, null)
    const ids = async q => (await find(db, A, q)).items.map(i => i.id)
    for (const q of ['Rücken', 'rucken', 'RUECKENSCHMERZEN', 'schmerzen', 'Übung Nacken']) assert.deepEqual(await ids(q), [V(1)], q)
    assert.deepEqual(await ids('basteln'), [V(2)])
    const spoken = await find(db, A, 'Olivenöl')
    assert.equal(spoken.items[0].id, V(4))
    assert.equal(spoken.items[0].spoken.start, 7)
    const typo = await find(db, A, 'Rükenschmertzen')
    assert.equal(typo.fuzzy, true)
    assert.equal(typo.items[0].id, V(1))
    assert.equal((await find(db, A, 'Quantenphysik')).total, 0)
    assert.equal((await find(db, A, 'Omi')).items[0].type, 'note')
    const topic = (await as(db, A, "select kv_library('', 'Basteln') as r"))[0].r
    assert.ok(topic.items.some(i => i.id === V(2)) && topic.total < all.total)
  } finally { await db.close() }
})
test('sharing: family sees shared knowledge, AI only after the separate permission', async () => {
  const db = await setup()
  try {
    assert.equal((await find(db, B, '')).total, 0)
    assert.equal((await find(db, C, '')).total, 1)
    await db.exec(`reset role; insert into fh_knowledge_shares values('${A}','${B}'),('${A}','${C}'); insert into storage.objects values('kv-previews','${A}/video/${V(1)}')`)
    const shared = await find(db, B, 'Rücken')
    assert.equal(shared.items[0].owner_name, 'Anna')
    assert.equal(shared.items[0].mine, false)
    const only = async (id, owner) => (await as(db, id, 'select kv_library(p_owner => $1) as r', [owner]))[0].r.total
    assert.equal(await only(B, A), 7)
    assert.equal(await only(B, B), 0)
    await assert.rejects(only(A, B), /Not shared/)
    assert.equal((await as(db, B, "select kv_library_item('video',$1) as r", [V(4)]))[0].r.segments.length, 2)
    assert.equal((await find(db, C, 'Rücken')).total, 1, 'a share outside the family has no effect')
    assert.equal((await as(db, C, "select kv_library_item('video',$1) as r", [V(4)]))[0].r, null)
    assert.equal((await as(db, B, 'select * from storage.objects')).length, 1)
    assert.equal((await as(db, C, 'select * from storage.objects')).length, 0)
    assert.equal((await as(db, B, "select kv_mcp_find('Rücken') as r"))[0].r.total, 0)
    await db.exec(`reset role; insert into kv_mcp_shares values('${A}','${B}')`)
    assert.equal((await as(db, B, "select kv_mcp_find('Rücken') as r"))[0].r.results[0].saved_by, 'Anna')
    const people = (await as(db, B, 'select kv_mcp_overview() as r'))[0].r.people
    assert.ok(people[0].interests.some(i => i.topic === 'Basteln'))
    await assert.rejects(as(db, null, 'select kv_library()'), /permission denied/)
    for (const sql of ["select kv_capture('x','note','y')", 'select * from kv_preview_claim()', 'select fh_private.kv_items(array[auth.uid()])'])
      await assert.rejects(as(db, A, sql), /permission denied/)
  } finally { await db.close() }
})
test('capture key adds once, previews fill gaps only, chosen topics stay', async () => {
  const db = await setup()
  const hash = 'a'.repeat(64)
  try {
    await as(db, A, 'insert into kv_capture_keys(key_hash,user_id) values($1,$2)', [hash, A])
    await assert.rejects(as(db, A, 'insert into kv_capture_keys(key_hash,user_id) values($1,$2)', ['b'.repeat(64), B]))
    await db.exec('reset role; set role service_role')
    await db.exec('reset role')
    const add = async (key, url) => (await db.query("select kv_capture($1,'video',$2) as r", [key, url])).rows[0].r
    assert.equal(await add('c'.repeat(64), 'https://www.facebook.com/share/r/NEU/'), null)
    assert.equal((await add(hash, 'https://www.facebook.com/share/r/NEU/')).existing, false)
    assert.equal((await add(hash, 'https://m.facebook.com/share/r/NEU?mibextid=1')).existing, true)
    const claimed = (await db.query('select * from kv_preview_claim(20)')).rows
    assert.ok(claimed.some(r => r.id === V(3)))
    assert.equal((await db.query('select * from kv_preview_claim(20)')).rows.length, 0)
    await db.query("select kv_preview_save('video',$1,'p','Gefundener Titel','Text')", [V(3)])
    await db.query("select kv_preview_save('video',$1,'p','Anderer Titel','Text')", [V(1)])
    const rows = (await db.query('select id,title,preview_path from kv_videos where id = any($1) order by id', [[V(1), V(3)]])).rows
    assert.deepEqual(rows.map(r => r.title), ['Übungen gegen Rückenschmerzen', 'Gefundener Titel'])
    await db.query("update kv_videos set topics='{Geschenke}', topics_fixed=true where id=$1", [V(1)])
    await db.query("update kv_videos set notes='Kuchen Rezept' where id=$1", [V(1)])
    assert.deepEqual((await db.query('select topics from kv_videos where id=$1', [V(1)])).rows[0].topics, ['Geschenke'])
  } finally { await db.close() }
})
test('preview reader decodes, cleans and refuses private addresses', async () => {
  const html = `<title>Facebook</title><meta property="og:title" content="8&#xa0;Mio.&#xa0;Aufrufe &#xb7; 60&#xa0;Reaktionen | Der &quot;Geheimtipp&quot; f&#xfc;r Stecklinge | Garten"/><meta content='https://cdn.beispiel.ch/b.jpg?a=1&amp;b=2' property='og:image'>`
  assert.deepEqual(readPreview(html, 'https://beispiel.ch'), { image: 'https://cdn.beispiel.ch/b.jpg?a=1&b=2', title: 'Der "Geheimtipp" für Stecklinge', description: null })
  assert.equal(cleanTitle('Bei Facebook anmelden'), null)
  for (const bad of ['http://127.0.0.1/', 'https://localhost/', 'https://[::1]/', 'https://x.internal/', 'file:///etc/passwd', 'https://a:b@beispiel.ch/', 'https://nixakeaiibzhesdwtelw.supabase.co/', 'https://2130706433/']) assert.equal(publicUrl(bad), null, bad)
  assert.equal(findUrl('Schau mal: https://fb.watch/abc/.'), 'https://fb.watch/abc/')
  assert.equal(kindOf('https://www.facebook.com/share/r/abc/'), 'video')
  assert.equal(kindOf('https://www.facebook.com/share/p/abc/'), 'link')
  const visited = []
  const result = await fetchPreview('https://beispiel.ch/a', async url => { visited.push(url); return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }) })
  assert.equal(result.picture, null)
  assert.deepEqual(visited, ['https://beispiel.ch/a'])
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1])
  const ok = await fetchPreview('https://beispiel.ch/a', async url => url.includes('cdn') ? new Response(jpeg) : new Response(html, { headers: { 'content-type': 'text/html' } }))
  assert.equal(ok.picture.type, 'image/jpeg')
})

test('app and server sort links the same way', async () => {
  const source = await readFile(new URL('../frontend/src/lib/library.js', import.meta.url), 'utf8')
  const start = source.indexOf('const VIDEO'), end = source.indexOf('/** Speichert einen Link')
  const { readInput } = await import(`data:text/javascript,${encodeURIComponent(source.slice(start, end))}`)
  for (const url of ['https://www.facebook.com/share/r/abc/', 'https://www.facebook.com/share/p/abc/', 'https://m.facebook.com/someone/videos/1/', 'https://fb.watch/x/',
    'https://youtu.be/abc', 'https://www.youtube.com/@kanal', 'https://www.instagram.com/reel/abc/', 'https://vm.tiktok.com/abc/', 'https://www.srf.ch/news'])
    assert.equal(readInput(`Schau: ${url}`).kind, kindOf(url), url)
  assert.deepEqual(readInput('  Milch kaufen '), { kind: 'note', url: null, words: 'Milch kaufen' })
})
