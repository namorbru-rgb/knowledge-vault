import assert from 'node:assert/strict'
import test from 'node:test'
import { UNDO_MS, move, takeBack } from '../supabase/functions/knowledge-inbox/move.mjs'

// A small stand-in for the database client: tables of rows and folders of files, all synthetic.
const video = more => ({ id: 'v1', user_id: 'tom', url: 'https://www.facebook.com/share/r/abc/?mibextid=1', title: 'Brot', description: 'Mehl', notes: 'meins', created_at: '2026-01-02', person_id: 'p', category_id: 'c', ...more })
function world({ fail } = {}) {
  const tables = {
    fh_members: [{ user_id: 'tom', family_id: 1 }, { user_id: 'mara', family_id: 1 }, { user_id: 'lea', family_id: 2 }],
    kv_videos: [video(), { ...video(), id: 'v2', url: 'https://www.facebook.com/share/r/other/' }],
    kv_links: [{ ...video(), id: 'l1', url: 'https://m.facebook.com/share/r/abc', notes: null }],
    kv_video_segments: [{ id: 's1', video_id: 'v1', user_id: 'tom', text: 'eins' }, { id: 's2', video_id: 'v2', user_id: 'tom', text: 'zwei' }],
  }
  const files = { 'kv-media': new Set(['tom/previews/v1', 'tom/previews/v2', 'tom/translations/v1-aa', 'mara/previews/v1']), 'kv-previews': new Set() }
  const from = name => {
    const tests = []; let patch
    const run = () => {
      if (patch && fail?.(name, patch)) return { data: null, error: new Error('down') }
      const rows = tables[name].filter(row => tests.every(ok => ok(row)))
      if (patch) rows.forEach(row => Object.assign(row, patch))
      return { data: rows.map(row => ({ ...row })), error: null }
    }
    const chain = { select: () => chain, update: value => { patch = value; return chain }, eq: (c, v) => { tests.push(row => row[c] === v); return chain }, in: (c, v) => { tests.push(row => v.includes(row[c])); return chain },
      ilike: (c, v) => { const part = v.slice(1, -1).replace(/\\(.)/g, '$1').toLowerCase(); tests.push(row => row[c].toLowerCase().includes(part)); return chain }, then: (yes, no) => Promise.resolve().then(run).then(yes, no) }
    return chain
  }
  const storage = { from: bucket => ({
    list: async (folder, { search }) => ({ data: [...files[bucket]].filter(p => p.startsWith(`${folder}/${search}`)).map(p => ({ name: p.slice(folder.length + 1) })), error: null }),
    remove: async paths => { paths.forEach(p => files[bucket].delete(p)); return { data: [], error: null } },
    move: async (a, b) => { if (fail?.(bucket, { a, b }) || !files[bucket].has(a) || files[bucket].has(b)) return { error: new Error('down') }; files[bucket].delete(a); files[bucket].add(b); return { error: null } },
  }) }
  return { tables, files, from, storage }
}
const state = w => structuredClone({ ...w.tables, media: [...w.files['kv-media']].sort(), previews: [...w.files['kv-previews']] })
const ask = { from: 'tom', to: 'mara', type: 'video', id: 'v1', secret: 'synthetic', now: 1000 }

test('an entry changes hands completely, keeps its date and comes back unchanged', async () => {
  const w = world()
  w.files['kv-media'].delete('mara/previews/v1')
  const before = state(w)
  const { receipt, already } = await move(w, ask)
  assert.equal(already, false)
  assert.deepEqual(w.tables.kv_videos[0], video({ user_id: 'mara', person_id: null, category_id: null }))
  assert.equal(w.tables.kv_links[0].user_id, 'mara') // the same link, saved twice
  assert.equal(w.tables.kv_videos[1].user_id, 'tom')
  assert.deepEqual(w.tables.kv_video_segments.map(s => s.user_id), ['mara', 'tom'])
  assert.deepEqual(state(w).media, ['mara/previews/v1', 'mara/translations/v1-aa', 'tom/previews/v2'])
  assert.deepEqual(await takeBack(w, { user: 'tom', receipt, secret: 'synthetic', now: 2000 }), { ok: true })
  assert.deepEqual(state(w), before)
  assert.deepEqual(await takeBack(w, { user: 'tom', receipt, secret: 'synthetic', now: 2000 }), { refused: 404 })
})
test('a leftover file at the target does not block the move, lasting pictures go along', async () => {
  const w = world()
  w.tables.kv_videos[0].preview_path = 'tom/video/v1'; w.files['kv-previews'].add('tom/video/v1')
  const { receipt } = await move(w, ask)
  assert.equal(w.tables.kv_videos[0].preview_path, 'mara/video/v1')
  assert.deepEqual(state(w).previews, ['mara/video/v1'])
  await takeBack(w, { user: 'tom', receipt, secret: 'synthetic', now: 2000 })
  assert.equal(w.tables.kv_videos[0].preview_path, 'tom/video/v1')
  assert.deepEqual(state(w).previews, ['tom/video/v1'])
})
test('only own entries, only to the family, only with a true and fresh receipt', async () => {
  const w = world(), before = state(w)
  assert.deepEqual(await move(w, { ...ask, to: 'lea' }), { refused: 403 })
  assert.deepEqual(await move(w, { ...ask, to: 'tom' }), { refused: 400 })
  assert.deepEqual(await move(w, { ...ask, type: 'photo' }), { refused: 400 })
  assert.deepEqual(await move(w, { ...ask, from: 'mara', to: 'tom' }), { refused: 404 })
  assert.deepEqual(state(w), before)
  const { receipt } = await move(w, ask), [body, sign] = receipt.split('.')
  const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), from: 'lea' })).toString('base64url')
  for (const [user, text] of [['mara', receipt], ['lea', `${forged}.${sign}`], ['tom', 'x'], ['tom', undefined]])
    assert.deepEqual(await takeBack(w, { user, receipt: text, secret: 'synthetic', now: 2000 }), { refused: 403 })
  assert.deepEqual(await takeBack(w, { user: 'tom', receipt, secret: 'synthetic', now: 1001 + UNDO_MS }), { refused: 410 })
  assert.equal(w.tables.kv_videos[0].user_id, 'mara')
})
test('a note of the other person for the same link stays visible, and later changes survive the undo', async () => {
  const w = world()
  w.tables.kv_links.push({ ...video(), id: 'l2', user_id: 'mara', url: 'https://facebook.com/share/r/abc/', notes: 'ihres' })
  const { receipt, already } = await move(w, ask)
  assert.equal(already, true)
  assert.deepEqual([w.tables.kv_videos[0].notes, w.tables.kv_links[0].notes], ['meins\n\nihres', 'ihres'])
  assert.equal(w.tables.kv_links[1].notes, 'ihres\n\nmeins')
  w.tables.kv_links[0].notes = 'neu'
  await takeBack(w, { user: 'tom', receipt, secret: 'synthetic', now: 2000 })
  assert.deepEqual([w.tables.kv_videos[0].notes, w.tables.kv_links[0].notes, w.tables.kv_links[1].user_id, w.tables.kv_links[1].notes], ['meins', 'neu', 'mara', 'ihres'])
})
test('a failure half way leaves everything as it was', async () => {
  for (const [what, fail] of Object.entries({
    transcript: (name, patch) => name === 'kv_video_segments' && patch.user_id === 'mara',
    file: (name, patch) => name === 'kv-media' && patch.b === 'mara/translations/v1-aa',
    'second entry': (name, patch) => name === 'kv_links' && patch.user_id === 'mara',
  })) {
    const w = world({ fail }); w.tables.kv_links.push({ ...video(), id: 'l2', user_id: 'mara', notes: 'ihres' }); w.files['kv-media'].delete('mara/previews/v1')
    const before = state(w)
    await assert.rejects(move(w, ask), what)
    assert.deepEqual(state(w), before, what)
  }
})
