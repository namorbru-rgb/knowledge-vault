import assert from 'node:assert/strict'
import test from 'node:test'
import { density, drawPicture, isPlain, picturePrompt, pictureTitle, sizeOf } from '../supabase/functions/knowledge-inbox/illustrate.mjs'

const png = (w, h, length) => { const b = new Uint8Array(length); b.set([0x89, 0x50, 0x4e, 0x47]); new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return b }
test('a drawn picture gets the bare title and no address', () => {
  assert.equal(pictureTitle('21.11.2026 · Agenten im Team https://x.com/a/status/1'), 'Agenten im Team')
  assert.equal(pictureTitle('https://x.com/a/status/1'), '')
  assert.equal(picturePrompt('A', '1'), picturePrompt('A', '1'))
})
test('a logo on an empty background counts as plain, a photograph does not', () => {
  assert.deepEqual(sizeOf(png(1200, 630, 20000)), [1200, 630])
  assert.equal(isPlain(png(1200, 630, 20000)), true)
  assert.equal(isPlain(png(1200, 630, 400000)), false)
  const jpeg = new Uint8Array(4000); jpeg.set([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, 0, 100, 0, 200])
  assert.deepEqual(sizeOf(jpeg), [200, 100])
  assert.equal(density(new Uint8Array(50)), null)
})
test('drawing reports the cost, and a refusal without throwing', async () => {
  let sent
  const answer = (status, body) => async (url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify(body), { status }) }
  const made = await drawPicture({ title: 'Brot backen', id: '1', key: 'synthetic', fetcher: answer(200, { data: [{ b64_json: btoa('bild'), media_type: 'image/jpeg' }], usage: { cost: .01 } }) })
  assert.equal(made.cost, .01); assert.equal(made.bytes.length, 4)
  assert.match(sent.prompt, /Brot backen/)
  assert.equal((await drawPicture({ title: 'x', id: '1', key: 'synthetic', fetcher: answer(402, { error: 'limit' }) })).failed, 402)
})
