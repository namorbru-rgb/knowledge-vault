import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { addNote, entryLink, looseSearch, saveLink, searchTerms, spellings, wholeEntry } from '../supabase/functions/knowledge-mcp/library.mjs'

const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002', C = '00000000-0000-4000-8000-000000000003'

/** The real search function and row security; `client` speaks to them like the person's own database client. */
async function setup() {
  const db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema fh_private;
    grant usage on schema auth, fh_private to authenticated;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create function fh_private.live_session() returns boolean language sql stable as $$select auth.uid() is not null$$;
    create table kv_videos(id uuid primary key default gen_random_uuid(),user_id uuid,url text,title text,description text,notes text,duration_seconds int,transcript_status text,created_at timestamptz default now());
    create table kv_video_segments(id uuid primary key default gen_random_uuid(),video_id uuid,user_id uuid,text text,start_time float8,end_time float8,created_at timestamptz default now());
    create table kv_links(id uuid primary key default gen_random_uuid(),user_id uuid,url text,title text,description text,summary text,main_text text,notes text,tags text[],status text,created_at timestamptz default now());
    create table kv_photos(id uuid primary key default gen_random_uuid(),user_id uuid,filename text,description text,ocr_text text,objects_detected text[],status text,created_at timestamptz default now());
    create table kv_notes(id uuid primary key default gen_random_uuid(),user_id uuid,content text,video_id uuid,link_id uuid,photo_id uuid,created_at timestamptz default now());
    insert into auth.users values('${A}'),('${B}'),('${C}');`)
  await db.exec(await readFile(new URL('../supabase/migrations/20261017203000_knowledge_mcp_read_grants.sql', import.meta.url), 'utf8'))
  for (const table of ['kv_videos', 'kv_video_segments', 'kv_links', 'kv_photos', 'kv_notes']) await db.exec(`alter table ${table} enable row level security; grant select,insert,update on ${table} to authenticated;
    create policy own on ${table} for all to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());`)
  await db.exec(`insert into kv_mcp_shares values('${B}','${A}');
    insert into kv_videos(id,user_id,url,title,description) values('${A.replace(/1$/, '7')}','${A}','https://youtu.be/a','Drei Übungen für den Nacken','kurz');
    insert into kv_video_segments(video_id,user_id,text,start_time) values('${A.replace(/1$/, '7')}','${A}','Das hilft bei Rückenschmerzen am Morgen',3);
    insert into kv_links(user_id,url,title,main_text) values('${B}','https://b.example.com/','Rückenschmerz verstehen','Text'),('${C}','https://c.example.com/','Rückenschmerzen fremd','geheim'),
      ('${A}','https://a.example.com/','Zopf backen','Mit Butter');`)
  const client = user => {
    const run = async (sql, params) => {
      await db.exec(`reset role; select set_config('request.jwt.claim.sub','${user}',false); set role authenticated`)
      try { return { data: (await db.query(sql, params)).rows, error: null } } catch (error) { return { data: null, error } } finally { await db.exec('reset role') }
    }
    return {
      rpc: async (name, p) => { const values = Object.values(p), { data, error } = await run(`select ${name}(${values.map((_, i) => `$${i + 1}`)}) as r`, values); return { data: data?.[0].r, error } },
      from: table => {
        const where = [], params = []; let head = columns => `select ${columns} from ${table}`, columns = '*', tail = false
        const put = value => `$${params.push(value)}`
        const all = () => run(tail ? `${head()}${where.length ? ` where ${where.join(' and ')}` : ''} returning ${columns}` : `${head(columns)}${where.length ? ` where ${where.join(' and ')}` : ''}`, params)
        const q = {
          select: list => { columns = list; return q },
          insert: row => { const values = Object.values(row).map(put); head = () => `insert into ${table}(${Object.keys(row)}) values(${values})`; tail = true; return q },
          update: row => { const set = Object.entries(row).map(([k, v]) => `${k}=${put(v)}`); head = () => `update ${table} set ${set}`; tail = true; return q },
          eq: (c, v) => { where.push(`${c}=${put(v)}`); return q }, is: c => { where.push(`${c} is null`); return q },
          like: (c, v) => { where.push(`${c} like ${put(v)}`); return q }, ilike: (c, v) => { where.push(`${c} ilike ${put(v)}`); return q },
          in: (c, v) => { where.push(`${c}=any(${put(v)})`); return q },
          single: async () => { const r = await all(); return { ...r, data: r.data?.[0] } }, maybeSingle: async () => { const r = await all(); return { ...r, data: r.data?.[0] || null } },
          then: (done, fail) => all().then(done, fail),
        }
        return q
      },
    }
  }
  return { db, client }
}

test('a question finds loosely matching entries, best first, and never those of strangers', async () => {
  assert.deepEqual(searchTerms('Was habe ich über Übungen für den Rücken?'), ['übungen', 'rücken'])
  assert.ok(spellings('ruecken').includes('r_cken'))
  assert.deepEqual(spellings('übungen'), ['_bung'])
  assert.ok(spellings('aktuell').includes('aktuell'))
  const { db, client } = await setup()
  try {
    const found = await looseSearch(client(A), A, 'Was hilft mir gegen Rückenschmerzen im Nacken?')
    assert.deepEqual(found.results.map(r => [r.title, r.mine]), [['Drei Übungen für den Nacken', true], ['Rückenschmerz verstehen', false]])
    assert.match(found.results[0].spoken || found.results[0].snippet, /Rückenschmerzen/)
    assert.equal(found.results[1].match, 'nur ein Teil der Wörter')
    assert.equal((await looseSearch(client(A), A, 'rueckenschmerzen')).total, 2)
    assert.equal((await looseSearch(client(A), A, 'rueckenschmerzen', { limit: 1 })).has_more, true)
    assert.deepEqual((await looseSearch(client(B), B, 'Zopf Nacken geheim')).results, [])
    assert.deepEqual((await looseSearch(client(A), A, '%')).results, [])
  } finally { await db.close() }
})

test('an assistant adds to the own Wissen only and never replaces a word', async () => {
  const { db, client } = await setup()
  try {
    const mine = client(A)
    const made = await saveLink(mine, A, { url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw', note: 'Für Omi' })
    assert.deepEqual([made.saved, made.type, made.note_added], [true, 'video', true])
    const again = await saveLink(mine, A, { url: 'https://youtube.com/watch?v=jNQXAC9IVRw&si=x', note: 'Nochmals' })
    assert.deepEqual([again.saved, again.already_there, again.id], [false, true, made.id])
    await addNote(mine, A, { type: 'video', id: made.id, text: `lang 100%_ ${'ä'.repeat(1500)}` })
    await addNote(mine, A, { type: 'video', id: made.id, text: 'Schluss' })
    const { rows: [video] } = await db.query('select user_id,notes,transcript_status from kv_videos where id=$1', [made.id])
    assert.equal(video.user_id, A)
    assert.equal(video.transcript_status, 'pending')
    assert.match(video.notes, /^Für Omi\n— Aus dem KI-Chat, [\d.]+\n\nNochmals\n[^]*100%_[^]*\n\nSchluss\n— Aus dem KI-Chat/)

    const { rows: [foreign] } = await db.query(`select id from kv_links where user_id='${B}'`)
    assert.equal((await addNote(mine, A, { type: 'link', id: foreign.id, text: 'x' })).saved, false)
    assert.equal((await db.query(`select notes from kv_links where user_id='${B}'`)).rows[0].notes, null)
    const note = await addNote(mine, A, { text: 'Idee aus dem Chat\nMehr dazu' })
    assert.match((await db.query('select content from kv_notes where id=$1 and user_id=$2', [note.id, A])).rows[0].content, /^Idee aus dem Chat\nMehr dazu\n— Aus/)
    for (const url of ['http://127.0.0.1/', 'javascript:alert(1)', 'kein Link', 'https://nixak.supabase.co/x', undefined]) await assert.rejects(saveLink(mine, A, { url }), /Invalid url/)
    await assert.rejects(addNote(mine, A, { text: ' ' }), /Invalid text/)
    await assert.rejects(addNote(mine, A, { text: 'x'.repeat(8001) }), /Invalid text/)
    await assert.rejects(addNote(mine, A, { text: 'x', id: made.id }), /Invalid item/)
  } finally { await db.close() }
})

test('a prepared link carries the words unchanged and is safe inside a chat answer', () => {
  const link = entryLink('https://app.example/', { url: 'https://a.example.com/x_(y)?a=1&b=2', text: 'Süss (wirklich) & gut' })
  assert.doesNotMatch(link, /[()\s]/)
  assert.equal(decodeURIComponent(link.split('#merken=')[1]), 'https://a.example.com/x_(y)?a=1&b=2\nSüss (wirklich) & gut')
  assert.throws(() => entryLink('https://app.example/', {}), /Invalid/)
})

test('videos with the same title stay apart and each keeps its own words', async () => {
  const { db, client } = await setup()
  try {
    const V = n => `00000000-0000-4000-8000-0000000002${n}`
    for (const [n, owner, said] of [[10, A, 'Lavendel trocknen'], [11, A, 'Lavendel schneiden'], [12, B, 'Lavendel giessen']]) {
      await db.query('insert into kv_videos(id,user_id,url,title) values($1,$2,$3,$4)', [V(n), owner, `https://youtu.be/${n}`, 'Garten'])
      await db.query('insert into kv_video_segments(video_id,user_id,text,start_time) values($1,$2,$3,0)', [V(n), owner, said])
    }
    const found = await looseSearch(client(A), A, 'Lavendel Garten')
    assert.deepEqual(found.results.map(r => [r.type, r.id, r.spoken, r.mine]).sort(), [['video', V(10), 'Lavendel trocknen', true], ['video', V(11), 'Lavendel schneiden', true], ['video', V(12), 'Lavendel giessen', false]])
    assert.ok(found.results.every(r => r.match === 'alle Wörter'))
  } finally { await db.close() }
})

test('the full text of an entry comes complete, and nothing of strangers', async () => {
  const { db, client } = await setup()
  try {
    const video = A.replace(/1$/, '7')
    for (let i = 0; i < 230; i++) await db.query('insert into kv_video_segments(video_id,user_id,text,start_time) values($1,$2,$3,$4)', [video, A, `Satz ${i}.`, 10 + i])
    const { text, url } = await wholeEntry(client(A), 'video', video)
    assert.equal(url, 'https://youtu.be/a')
    for (const part of ['Satz 0.', 'Satz 99.', 'Satz 100.', 'Satz 229.']) assert.equal(text.split(part).length, 2, part)
    const { rows: [mine] } = await db.query(`update kv_links set main_text=$1 where user_id='${A}' returning id`, [`${'x'.repeat(60000)}ENDE`])
    assert.match((await wholeEntry(client(A), 'link', mine.id)).text, /ENDE$/)
    const { rows: [strange] } = await db.query(`select id from kv_links where user_id='${C}'`)
    assert.equal(await wholeEntry(client(A), 'link', strange.id), null)
  } finally { await db.close() }
})
