import { keyHash } from '../../supabase/functions/knowledge-inbox/capture.mjs'
import { test, expect } from '@playwright/test'
import { backend, login, me, members, other } from '../helpers/browser.mjs'

const id = n => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`
const sample = [
  ['video', 'Kartoffelbrot aus dem Topf, ganz ohne Kneten', 'Rezepte', ['#c98f4e', '#6e4423']],
  ['video', 'Drei Übungen gegen verspannte Schultern', 'Bewegung', ['#7fb0c6', '#2d5870']],
  ['note', 'Geschenkideen für den Frühling', null, null, 'Samenmischung, Holzkelle und ein Buch über Wildkräuter'],
  ['video', 'Tomaten vorziehen: der richtige Zeitpunkt', 'Garten & Natur', ['#8db56a', '#32562f']],
  ['link', 'Basteln mit Kastanien und Eicheln', 'Basteln', ['#b7895f', '#59391f']],
  ['video', null, 'Gesundheit', null],
  ['video', 'Lavendelsalbe selber machen', 'Haut & Haare', ['#a18cc4', '#4f3f78']],
  ['video', 'Ordnung im Vorratsschrank in 20 Minuten', 'Haushalt', ['#d9cdb8', '#7f7460']],
].map(([type, title, topic, colors, excerpt], n) => ({
  type, id: id(n), title, excerpt: excerpt || null, url: type === 'note' ? null : type === 'link' ? 'https://bastelseite.example.com/kastanien' : `https://www.facebook.com/share/r/synthetic${n}/`,
  preview_path: colors ? `${me}/${type}/${id(n)}` : null, topics: topic ? [topic] : [], created_at: `2026-12-${20 - n}T10:00:00Z`,
  transcribed: type === 'video', mine: true, owner_name: 'Mara', spoken: null, colors,
}))
const picture = ([a, b]) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="400" height="500" fill="url(#g)"/><circle cx="200" cy="270" r="112" fill="${a}" opacity=".75"/><circle cx="200" cy="270" r="70" fill="${b}" opacity=".45"/></svg>`

function world() {
  const state = { items: sample.map(item => ({ ...item })), writes: [], ai: [], calls: [], people: [{ owner_id: me, recipient_id: other }] }
  state.answer = (path, method, body, url) => {
    if (path.startsWith('/storage/v1/object/sign/kv-previews') && method === 'POST')
      return body.paths.map(p => ({ path: p, signedURL: `/object/sign/kv-previews/${p}?token=synthetic`, error: null }))
    if (path.startsWith('/storage/v1/object/sign/')) return { type: 'image/svg+xml', file: picture(state.items.find(i => path.endsWith(i.id)).colors) }
    if (path === '/rest/v1/fh_members') return members
    if (path === '/rest/v1/fh_knowledge_shares') { if (method === 'POST') state.people.push(body); if (method === 'DELETE') state.people = []; return state.people }
    if (path === '/rest/v1/kv_mcp_shares') { if (method === 'POST') state.ai.push(body); if (method === 'DELETE') state.ai = []; return state.ai }
    if (path === '/rest/v1/rpc/kv_library') {
      state.calls.push(body)
      if (body.p_owner && state.private?.includes(body.p_owner)) return { refused: 'Not shared' }
      const q = body.p_query.trim().toLowerCase()
      let items = state.items.filter(i => !q || `${i.title} ${i.excerpt}`.toLowerCase().includes(q))
      if (q === 'verspannt') items = [state.items[1]]
      if (q === 'rücken') items = [{ ...state.items[5], spoken: { start: 12, text: 'Bei Rückenschmerzen hilft Wärme und langsames Dehnen' } }]
      const topics = ['Rezepte', 'Gesundheit', 'Bewegung', 'Garten & Natur', 'Basteln', 'Haushalt'].map(name => ({ name, count: items.filter(i => i.topics.includes(name)).length })).filter(t => t.count)
      if (body.p_owner) items = items.filter(i => i.mine === (body.p_owner === me))
      if (body.p_topic) items = items.filter(i => i.topics.includes(body.p_topic))
      return { total: items.length, has_more: false, fuzzy: false, topics, items }
    }
    if (path === '/rest/v1/rpc/kv_library_item') {
      const item = state.items.find(i => i.id === body.p_id)
      return item && { ...item, content: item.excerpt, description: item.type === 'video' ? 'Schonend und ohne Geräte.' : null, notes: item.notes || null, transcript_status: 'done',
        segments: item.type === 'video' ? ['Heute zeige ich euch etwas Einfaches.', 'Bei Rückenschmerzen hilft Wärme und langsames Dehnen.', 'Nehmt euch dafür jeden Abend zehn Minuten Zeit.'].map((text, i) => ({ start: i * 5, text })) : [] }
    }
    if (path === '/rest/v1/rpc/kv_find_url') { const found = state.items.find(i => i.url === body.p_url); return found ? { type: found.type, id: found.id } : null }
    if (path === '/functions/v1/knowledge-inbox') { state.items[0].title = 'Neues Suppenrezept'; return { results: [] } }
    if (path === '/functions/v1/family-admin') return { allowed: false }
    if (path === '/rest/v1/kv_links' && method === 'GET') {
      const part = (url.searchParams.get('url') || '').replace(/^ilike\.%|%$/g, '').replace(/\\(.)/g, '$1')
      return (state.links || []).filter(row => row.url.includes(part))
    }
    if (/^\/rest\/v1\/kv_(videos|links|notes)$|^\/rest\/v1\/kv_api_keys$/.test(path) && method !== 'GET') {
      state.writes.push({ path, method, body })
      if (method !== 'POST' || path.endsWith('keys') ) return null
      const row = { type: path.endsWith('videos') ? 'video' : path.endsWith('links') ? 'link' : 'note', id: id(50 + state.writes.length), title: body.content || null, url: body.url || null, topics: [], created_at: '2026-12-27T10:00:00Z', mine: true, owner_name: 'Mara' }
      state.items.unshift(row)
      return row
    }
  }
  return state
}
const checked = {
  level: '1', heard: true, fazit: 'Dehnen kann helfen, ersetzt aber bei starken Schmerzen keine Abklärung.',
  claims: [{ aussage: 'Drei Übungen heilen jeden Bandscheibenvorfall in einer Woche.', urteil: 'widerlegt', grund: 'Ein Bandscheibenvorfall braucht meist Wochen bis Monate.', quellen: [{ url: 'https://klinik.example.org/ruecken', titel: 'Bandscheibenvorfall: Verlauf' }] },
    { aussage: 'Wärme entspannt verspannte Muskeln.', urteil: 'belegt', grund: 'Das ist gut untersucht.', quellen: [{ url: 'https://studie.example.org/waerme', titel: 'Wärme bei Rückenschmerzen' }] }],
}
test('the fake check shows bars on the wall, reasons and sources in the details, and checks on request', async ({ page }) => {
  const state = world(), asked = []
  await backend(page, (path, method, body, url) => {
    if (path !== '/functions/v1/knowledge-check') return state.answer(path, method, body, url)
    asked.push(body)
    if (body.action === 'levels') return { levels: { [id(0)]: 'none', [id(1)]: '1', [id(3)]: '4', [id(4)]: '3', [id(5)]: 'unclear', [id(6)]: '2' } }
    if (body.action === 'check') return { result: { ...checked, level: '2' } }
    return { result: body.id === id(1) ? checked : body.id === id(0) ? { level: 'none', claims: [], heard: true } : null }
  })
  await login(page)
  const tile = name => page.locator('.tile', { hasText: name })
  await expect(tile('verspannte Schultern').getByRole('img', { name: 'Fake-Check: Falsch, 1 von 4 Balken' })).toBeVisible()
  await expect(tile('Tomaten').getByRole('img', { name: 'Fake-Check: Stimmt, 4 von 4 Balken' })).toBeVisible()
  await expect(tile('Facebook-Video vom').getByRole('img', { name: /Nicht überprüfbar/ })).toBeVisible()
  // Nothing to check and not yet checked must not look like «false».
  for (const name of ['Kartoffelbrot', 'Geschenkideen', 'Vorratsschrank']) await expect(tile(name).locator('.truth')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Verstanden' }).click()
  await shot(page, 'fake-check-karten')

  await openDetails(page, tile('verspannte Schultern'))
  const box = page.getByRole('region', { name: 'Fake-Check' })
  await expect(box.getByText('Dehnen kann helfen')).toBeVisible()
  await expect(box.getByText('ob die Aussagen stimmen, nicht ob das Video echt ist')).toBeVisible()
  await expect(box.getByRole('link', { name: 'Bandscheibenvorfall: Verlauf' })).toHaveAttribute('href', 'https://klinik.example.org/ruecken')
  await box.scrollIntoViewIfNeeded()
  await page.screenshot({ path: 'test-results/fake-check-details.png', fullPage: true, animations: 'disabled' })
  await page.getByRole('button', { name: 'Zurück' }).click()

  await openDetails(page, tile('Kartoffelbrot'))
  await expect(box.getByText('keine Information drin')).toBeVisible()
  await page.getByRole('button', { name: 'Zurück' }).click()

  await openDetails(page, tile('Vorratsschrank'))
  await box.getByRole('button', { name: 'Jetzt prüfen' }).click()
  await expect(box.getByText('Nur teilweise wahr')).toBeVisible()
  await page.getByRole('button', { name: 'Zurück' }).click()
  await expect(tile('Vorratsschrank').getByRole('img', { name: /2 von 4 Balken/ })).toBeVisible()
  expect(asked.filter(body => body.action === 'check')).toEqual([{ action: 'check', id: id(7) }])
})

/** Long press (here its desktop twin, the right click), then «Details». */
async function openDetails(page, tile) {
  await tile.click({ button: 'right' })
  await page.getByRole('dialog', { name: 'Optionen' }).getByRole('button', { name: 'Details' }).click()
}
const shot = (page, name) => page.screenshot({ path: `test-results/${name}.png`, animations: 'disabled' })

test('Wissen opens as a picture wall, finds spoken words and keeps the place', async ({ page }) => {
  const state = world()
  await backend(page, state.answer)
  await login(page)
  const wall = page.locator('.wall')
  await expect(wall.locator('.tile')).toHaveCount(8)
  await expect(wall.locator('img').first()).toBeVisible()
  await expect(wall.getByText('Facebook-Video vom 15. Dezember 2026')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  const ask = page.getByRole('region', { name: 'KI-Assistenten' })
  await shot(page, 'wissen-frage')
  await ask.getByRole('button', { name: 'Ja, erlauben' }).click()
  await expect(ask).toHaveCount(0)
  expect(state.ai).toEqual([{ owner_id: me, recipient_id: other }])
  await shot(page, 'wissen')

  await page.getByRole('button', { name: /^Rezepte/ }).click()
  await expect(wall.locator('.tile')).toHaveCount(1)
  await page.getByRole('button', { name: 'Alles' }).click()
  await page.getByLabel('Wissen durchsuchen').fill('Rücken')
  await expect(page.getByText('1 Treffer zu «Rücken»')).toBeVisible()
  await expect(wall.locator('mark')).toHaveText('Rückenschmerzen')
  await shot(page, 'wissen-suche')
  await openDetails(page, wall.locator('.tile'))
  await expect(page.getByRole('heading', { name: 'Was im Video gesagt wird' })).toBeVisible()
  await expect(page.locator('.reading mark').first()).toHaveText('Rückenschmerzen')
  await page.getByRole('button', { name: 'Zurück' }).click()
  await expect(page.getByLabel('Wissen durchsuchen')).toHaveValue('Rücken')
  await page.getByLabel('Wissen durchsuchen').fill('gibtesnicht')
  await expect(page.getByText('Nichts zu «gibtesnicht» gefunden')).toBeVisible()
})

test('one plus saves links and notes and recognises duplicates', async ({ page }) => {
  const state = world()
  await backend(page, state.answer)
  await login(page)
  const add = () => page.locator('.app-add').click()
  await add()
  await shot(page, 'merken')
  await page.getByLabel('Link oder Notiz').fill('Schau mal https://www.facebook.com/share/v/neu123/')
  await page.getByRole('button', { name: 'Link merken' }).click()
  await expect(page.getByText('Neues Suppenrezept').first()).toBeVisible()
  expect(state.writes[0]).toMatchObject({ path: '/rest/v1/kv_videos', body: { url: 'https://www.facebook.com/share/v/neu123/', user_id: me, transcript_status: 'pending' } })
  expect(state.writes[1].body).toEqual({ notes: 'Schau mal' })
  await page.getByRole('button', { name: 'Noch etwas merken' }).click()
  await page.getByLabel('Link oder Notiz').fill('https://www.facebook.com/share/r/synthetic1/')
  await page.getByRole('button', { name: 'Link merken' }).click()
  await expect(page.getByRole('heading', { name: 'Das hast du schon' })).toBeVisible()
  expect(state.writes).toHaveLength(2)
  await page.getByRole('button', { name: 'Noch etwas merken' }).click()
  await page.getByLabel('Link oder Notiz').fill('Milch kaufen')
  await page.getByRole('button', { name: 'Merken', exact: true }).last().click()
  await expect(page.getByRole('heading', { name: 'Gemerkt' })).toBeVisible()
  expect(state.writes[2]).toMatchObject({ path: '/rest/v1/kv_notes', body: { content: 'Milch kaufen' } })
})

test('a link from the chat of an assistant opens the filled field, also after signing in, and saves only on request', async ({ page }) => {
  const state = world()
  await backend(page, state.answer)
  await page.goto(`/knowledge-vault/#merken=${encodeURIComponent('Notiz aus dem Chat\nMit 100% Süssem')}`)
  await page.getByLabel('E-Mail', { exact: true }).fill('synthetic@example.invalid')
  await page.getByLabel('Passwort', { exact: true }).fill('synthetic-password')
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  await expect(page.getByLabel('Link oder Notiz')).toHaveValue('Notiz aus dem Chat\nMit 100% Süssem')
  expect(state.writes).toHaveLength(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Merken', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Gemerkt' })).toBeVisible()
  expect(state.writes[0].body.content).toBe('Notiz aus dem Chat\nMit 100% Süssem')
  await page.getByRole('button', { name: 'Schliessen' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')
  await page.locator('.app-add').click()
  await expect(page.getByLabel('Link oder Notiz')).toHaveValue('')
})

test('an entry can be annotated, sorted and removed', async ({ page }) => {
  const state = world()
  await backend(page, state.answer)
  state.links = [{ id: id(70), url: 'https://m.facebook.com/share/r/synthetic0?x=1' }, { id: id(71), url: 'https://www.facebook.com/share/r/synthetic01/' }]
  await login(page)
  await openDetails(page, page.locator('.tile', { hasText: 'Kartoffelbrot' }))
  await expect(page.getByRole('link', { name: 'Video bei Facebook ansehen' })).toHaveAttribute('href', /facebook\.com/)
  await shot(page, 'wissen-detail')
  await page.getByLabel('Meine Notiz').fill('Mit Dinkelmehl probieren')
  await expect(page.getByText('Gespeichert')).toBeVisible()
  await page.getByRole('button', { name: 'Haushalt', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Haushalt', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(state.writes.map(w => w.body)).toEqual([{ notes: 'Mit Dinkelmehl probieren' }, { topics: ['Rezepte', 'Haushalt'], topics_fixed: true }])
  page.on('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Löschen' }).click()
  await expect(page.getByLabel('Wissen durchsuchen')).toBeVisible()
  // The original link behind a copied video goes too, otherwise it would reappear.
  expect(state.writes.filter(w => w.method === 'DELETE').map(w => w.path)).toEqual(['/rest/v1/kv_links', '/rest/v1/kv_videos'])
})

test('sharing, iPhone setup, dark view and logout live under Mehr', async ({ page }) => {
  const state = world()
  await backend(page, state.answer)
  await login(page)
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' })
  await nav.getByRole('link', { name: 'Mehr' }).click()
  await shot(page, 'mehr')
  await page.getByRole('link', { name: /Direkt teilen/ }).click()
  await page.getByRole('button', { name: 'Einrichtung starten' }).click()
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Bauplan kopieren' }).click()
  await expect(page.getByRole('button', { name: 'Kopiert' })).toBeVisible()
  const plan = await page.evaluate(() => navigator.clipboard.readText())
  await expect(page.getByRole('group', { name: 'So sieht der fertige Kurzbefehl aus' })).toContainText('Kurzbefehleingabe')
  await page.screenshot({ path: 'test-results/teilen.png', fullPage: true, animations: 'disabled' })
  await page.getByText('Von Hand einrichten').click()
  const address = await page.locator('code').innerText()
  // The address stands alone on its line, so nothing sticks to its end.
  expect(plan.split('\n')).toContain(address)
  expect(address).toMatch(/\/functions\/v1\/knowledge-inbox\?k=merk_[A-Za-z0-9_-]{43}&u=$/)
  // The server must recognise exactly this key, and only its hash is stored.
  expect(state.writes[0].body).toMatchObject({ key_hash: await keyHash(address.match(/merk_[\w-]+/)[0]), user_id: me })
  expect(JSON.stringify(state.writes[0].body)).not.toContain('merk_')
  await expect(page.getByRole('link', { name: 'Kurzbefehle öffnen' })).toHaveAttribute('href', 'shortcuts://create-shortcut')
  await page.screenshot({ path: 'test-results/teilen-hand.png', fullPage: true, animations: 'disabled' })
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Teilen ausschalten' }).click()
  await expect(page.getByRole('button', { name: 'Einrichtung starten' })).toBeVisible()
  expect(state.writes.at(-1).method).toBe('DELETE')
  await nav.getByRole('link', { name: 'Mehr' }).click()
  await page.getByRole('link', { name: /Familie/ }).click()
  const ai = page.getByRole('switch', { name: 'KI-Assistenten von Tom dürfen mein Wissen lesen' })
  await expect(ai).toHaveAttribute('aria-checked', 'false')
  await ai.click()
  await expect(ai).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('switch', { name: 'Tom darf mein Wissen lesen' }).click()
  await expect(page.getByRole('switch', { name: 'Tom darf mein Wissen lesen' })).toHaveAttribute('aria-checked', 'false')
  await expect(ai).toHaveAttribute('aria-checked', 'false')
  await shot(page, 'familie')
  await nav.getByRole('link', { name: 'Mehr' }).click()
  await page.getByRole('button', { name: 'Dunkle Ansicht' }).click()
  await nav.getByRole('link', { name: 'Wissen' }).click()
  await expect(page.locator('.wall img').first()).toBeVisible()
  await shot(page, 'wissen-dunkel')
  await page.setViewportSize({ width: 1440, height: 900 })
  await shot(page, 'wissen-desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await nav.getByRole('link', { name: 'Mehr' }).click()
  await page.getByRole('button', { name: 'Abmelden' }).click()
  await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await shot(page, 'login')
})

test('installed on an iPhone nothing sits under the status bar or home indicator', async ({ page }) => {
  const state = world()
  await backend(page, state.answer)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, topMax: 59, bottom: 34, bottomMax: 34 } })
  await login(page)
  const box = locator => locator.boundingBox()
  await expect(page.locator('.tile').first()).toBeVisible()
  const search = await box(page.getByLabel('Wissen durchsuchen'))
  expect(search.y).toBeGreaterThanOrEqual(59)
  expect(search.y).toBeLessThan(80)
  const label = await box(page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Mehr' }))
  expect(label.y + label.height).toBeLessThanOrEqual(844 - 34)
  await shot(page, 'iphone-installiert')
  await page.evaluate(() => scrollTo(0, 300))
  await expect.poll(async () => page.evaluate(() => scrollY)).toBeGreaterThan(100)
  expect((await box(page.getByLabel('Wissen durchsuchen'))).y).toBeCloseTo(search.y, 0)
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Mehr' }).click()
  const heading = await box(page.getByRole('heading', { name: 'Mehr' }))
  expect(heading.y).toBeGreaterThanOrEqual(59)
  expect(heading.y).toBeLessThan(95)
  await page.locator('.app-add').click()
  // The sheet slides in first.
  await expect.poll(async () => { const save = await box(page.getByRole('dialog').getByRole('button', { name: 'Merken', exact: true })); return save.y + save.height }).toBeLessThanOrEqual(844 - 34)
})

for (const migrated of [true, false]) test(`something shared meanwhile shows up on return, ${migrated ? 'with' : 'without'} the migration`, async ({ page }) => {
  const state = world()
  let offline = false
  await backend(page, (path, method, body, url) => {
    if (offline && /kv_library|fh_knowledge_feed/.test(path)) { offline = false; return { refused: 'Offline' } }
    if (!migrated && /\/rpc\/kv_library/.test(path)) return { missing: true }
    if (path === '/functions/v1/knowledge-inbox') return { results: [] }
    if (path === '/rest/v1/rpc/fh_knowledge_feed') return body.p_offset ? [] : state.items.map(i => ({ record_id: i.id, record_type: i.type, record_owner: me, owner_name: 'Mara', mine: true, title: i.title || i.url, summary: '', link_url: i.url, created_at: i.created_at }))
    return state.answer(path, method, body, url)
  })
  const back = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const share = (n, title) => state.items.unshift({ type: 'link', id: id(n), title, excerpt: null, url: `https://x.com/synthetic/status/${n}`, preview_path: null, topics: [], created_at: `2026-12-28T10:00:${n}Z`, mine: true, owner_name: 'Mara' })
  await login(page)
  await expect(page.locator('.tile')).toHaveCount(8)
  share(40, 'Eben geteilt')
  offline = true // The first request after waking up often fails.
  await back()
  await expect(page.locator('.tile').first()).toContainText('Eben geteilt')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await openDetails(page, page.locator('.tile', { hasText: 'Lavendelsalbe' }))
  share(41, 'Danach geteilt')
  await back()
  await page.getByRole('button', { name: 'Zurück' }).click()
  await expect(page.locator('.tile').first()).toContainText('Danach geteilt')
})

test('every tile shows when it was saved, archived links their own date', async ({ page }) => {
  const state = world()
  state.items[2] = { ...state.items[2], type: 'link', url: 'https://beispiel.ch/a', title: '13.12.2026 · Werkbank selber bauen', excerpt: 'beispiel.ch · Linkarchiv · K-1234abcd · Gesendet am 13.12.2026' }
  state.items[4] = { ...state.items[4], preview_path: null, excerpt: 'Facebook · Linkarchiv · K-1234abce · Versanddatum offen' }
  await backend(page, state.answer)
  await login(page)
  const meta = text => page.locator('.tile', { hasText: text }).locator('.tile-meta')
  await expect(meta('Kartoffelbrot')).toHaveText('20.12.2026 · Facebook · Mara')
  await expect(meta('Werkbank')).toHaveText('13.12.2026 · beispiel.ch · Mara')
  await expect(meta('Kastanien')).toHaveText('Datum offen · bastelseite.example.com · Mara')
  await expect(page.locator('.tile h3', { hasText: 'Werkbank' })).toHaveText('Werkbank selber bauen')
  await expect(page.getByText('Linkarchiv')).toHaveCount(0)
  await shot(page, 'wissen-datum')
})

test.describe('by finger', () => {
  test.use({ hasTouch: true })
  test('a tap opens the link, a long press offers details and editing', async ({ page, context }) => {
    const state = world()
    state.items.find(item => item.title.startsWith('Tomaten')).mine = false
    const answer = (path, method, body, url) => {
      const at = state.items.findIndex(item => url.searchParams.get('id') === `eq.${item.id}`)
      if (at >= 0 && method === 'PATCH') Object.assign(state.items[at], body)
      if (at >= 0 && method === 'DELETE') state.items.splice(at, 1)
      return state.answer(path, method, body, url)
    }
    await context.route('https://www.facebook.com/**', route => route.fulfill({ contentType: 'text/html', body: 'Facebook' }))
    await backend(page, answer)
    await login(page)
    const tile = page.locator('.tile', { hasText: 'Lavendelsalbe' }), open = tile.locator('.tile-open')
    const hint = page.getByRole('note'), menu = page.getByRole('dialog', { name: 'Optionen' })
    await expect(hint).toContainText('Lange drücken')
    await shot(page, 'wissen-hinweis')
    await tile.scrollIntoViewIfNeeded()
    const place = await page.evaluate(() => scrollY)
    const [link] = await Promise.all([context.waitForEvent('page'), open.tap()])
    expect(link.url()).toBe('https://www.facebook.com/share/r/synthetic6/')
    await link.close()
    expect(await page.evaluate(() => scrollY)).toBe(place)
    await expect(menu).toHaveCount(0)

    // Real touches: scrolling must not open the menu, holding must not open the link.
    const finger = await context.newCDPSession(page), box = await open.boundingBox()
    const x = box.x + box.width / 2, y = box.y + Math.min(60, box.height / 2)
    const touch = (type, dy = 0) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }] })
    await touch('touchStart'); await touch('touchMove', -15); await touch('touchMove', -40)
    await page.waitForTimeout(600)
    await touch('touchEnd')
    await expect(menu).toHaveCount(0)
    await tile.scrollIntoViewIfNeeded()
    const pages = context.pages().length, again = await open.boundingBox()
    const hold = type => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: again.x + 40, y: again.y + 40 }] })
    await hold('touchStart')
    await expect(menu).toBeVisible()
    await hold('touchEnd')
    await page.waitForTimeout(400)
    await expect(menu).toBeVisible()
    expect(context.pages().length).toBe(pages)
    await expect(hint).toHaveCount(0)
    await shot(page, 'wissen-menue')

    await menu.getByRole('button', { name: 'Bearbeiten' }).click()
    const form = page.getByRole('dialog', { name: 'Bearbeiten' })
    await form.getByLabel('Titel').fill('Lavendelsalbe für den Winter')
    await form.getByLabel('Meine Notiz').fill('Im Januar ausprobieren')
    await shot(page, 'wissen-bearbeiten')
    await form.getByRole('button', { name: 'Speichern' }).click()
    await expect(form).toHaveCount(0)
    await expect(page.locator('.tile', { hasText: 'Lavendelsalbe für den Winter' })).toBeInViewport()
    expect(state.writes.at(-1)).toMatchObject({ path: '/rest/v1/kv_videos', method: 'PATCH', body: { title: 'Lavendelsalbe für den Winter', notes: 'Im Januar ausprobieren' } })

    // Someone else's entry can be looked at, not edited.
    const vegetable = page.locator('.tile', { hasText: 'Tomaten' })
    await vegetable.click({ button: 'right' })
    await expect(menu.getByRole('button', { name: 'Details' })).toBeVisible()
    await expect(menu.getByRole('button', { name: 'Bearbeiten' })).toHaveCount(0)
    await menu.getByRole('button', { name: 'Schliessen' }).click()

    // Deleting removes this one tile.
    await page.locator('.tile', { hasText: 'Kastanien' }).click({ button: 'right' })
    await menu.getByRole('button', { name: 'Bearbeiten' }).click()
    page.once('dialog', dialog => dialog.accept())
    await form.getByRole('button', { name: 'Löschen' }).click()
    await expect(page.locator('.tile')).toHaveCount(7)
    expect(state.writes.at(-1)).toMatchObject({ path: '/rest/v1/kv_links', method: 'DELETE' })

    // Notes have no link and open their own view; the button serves keyboard and screen reader.
    await page.getByRole('button', { name: /^Optionen zu Kartoffelbrot/ }).press('Enter')
    await expect(menu).toBeVisible()
    await page.keyboard.press('Escape')
    await page.locator('.tile', { hasText: 'Geschenkideen' }).locator('.tile-open').tap()
    await expect(page.getByRole('textbox', { name: 'Notiz' })).toBeVisible()
    await page.reload()
    await page.getByRole('button', { name: 'Zurück' }).click()
    await expect(page.locator('.tile')).toHaveCount(7)
    await expect(hint).toHaveCount(0)
  })
})

test('an entry that no longer matches leaves long search results, the rest and the place stay', async ({ page }) => {
  const state = world()
  state.items = Array.from({ length: 45 }, (_, n) => ({ ...sample[6], id: id(100 + n), title: `Salbe Nummer ${n}`, url: `https://www.facebook.com/share/r/viele${n}/`, preview_path: null }))
  await backend(page, (path, method, body, url) => {
    const result = state.answer(path, method, body, url)
    if (path === '/rest/v1/rpc/kv_library') return { ...result, items: result.items.slice(body.p_offset, body.p_offset + 30), has_more: result.items.length > body.p_offset + 30 }
    if (method === 'PATCH') Object.assign(state.items.find(item => url.searchParams.get('id') === `eq.${item.id}`), body)
    return result
  })
  await login(page)
  await page.getByRole('searchbox').fill('Salbe')
  await expect(page.getByRole('status')).toContainText('45 Treffer')
  const tiles = page.locator('.tile')
  await expect(async () => { await tiles.last().scrollIntoViewIfNeeded(); await expect(tiles).toHaveCount(45, { timeout: 200 }) }).toPass()
  const tile = tiles.filter({ hasText: /Nummer 40/ })
  await tile.scrollIntoViewIfNeeded()
  const place = await page.evaluate(() => scrollY)
  expect(place).toBeGreaterThan(500)
  await tile.click({ button: 'right' })
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  await page.getByLabel('Titel').fill('Etwas anderes')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(tiles).toHaveCount(44)
  await expect(page.getByText('Etwas anderes')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('44 Treffer')
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(place - 400)
})

test('a translated entry reads German, the original is folded away and still found', async ({ page }) => {
  const state = world()
  const text = 'Mehl und Wasser mischen.\n\n— Original (Französisch) —\nLea: Comment faire du pain\n\nFarine et eau.'
  state.items[2] = { ...state.items[2], type: 'video', title: 'Lea: Wie man Brot backt', excerpt: text }
  await backend(page, (path, method, body, url) => {
    const result = state.answer(path, method, body, url)
    return path === '/rest/v1/rpc/kv_library_item' && body.p_id === state.items[2].id ? { ...result, description: text } : result
  })
  await login(page)
  const tile = page.locator('.tile', { hasText: 'Wie man Brot backt' })
  await expect(tile).not.toContainText('Comment')
  const details = async () => { await tile.click({ button: 'right' }); await page.getByRole('button', { name: 'Details' }).click() }
  await details()
  await expect(page.getByText('Mehl und Wasser mischen.')).toBeVisible()
  await expect(page.getByText('Farine et eau.')).toBeHidden()
  await page.getByText('Original auf Französisch').click()
  await expect(page.getByText('Farine et eau.')).toBeVisible()
  await page.getByRole('button', { name: 'Zurück' }).click()
  await page.getByRole('searchbox').fill('farine')
  await expect(page.locator('.tile')).toHaveCount(1)
  await details()
  await expect(page.locator('details[open]')).toContainText('Farine')
})

test('every tile has a picture: the real one uncropped, otherwise a cover that fits the subject', async ({ page }) => {
  const state = world()
  const link = (n, title, url, live) => ({ type: 'link', id: id(n), title, url, live, excerpt: `Quelle · Linkarchiv · K-1234ab${n} · Gesendet am 21.11.2026`, preview_path: null, topics: [], created_at: '2026-12-28T10:00:00Z', mine: true, owner_name: 'Mara' })
  state.items = [
    link(20, '21.11.2026 · Prompts für das neue Modell', 'https://x.com/beispielkonto/status/2122778563829174468', [1232, 1536]),
    link(21, 'Sprachmodell erklärt', 'https://www.youtube.com/watch?v=abcdefghijk'),
    link(22, 'CVE-2026-0001 · Sicherheitsupdate prüfen', 'https://sicher.example.com/a'),
    link(23, 'Breites Seitenbild', 'https://breit.example.com/a', [1200, 630]),
    link(24, 'Drei Agenten im Team', 'https://x.com/beispielkonto/status/2122778563829174469'),
    link(25, 'Hohes Seitenbild', 'https://hoch.example.com/a', [600, 1000]),
    link(26, 'Fünfachs-Bearbeitung · CAM-Software', 'https://x.com/i/status/2122778563829174470'),
    link(27, 'Bild kaputt', 'https://kaputt.example.com/a', 'weg'),
    ...state.items.slice(0, 6),
    link(28, 'Negative Strompreise', 'https://strom.example.com/a'), link(29, 'Kurs zur Schaltungstechnik', 'https://kurs.example.com/a'),
  ].map(item => ({ ...item, live_picture: ['video', 'link'].includes(item.type) }))
  const asked = []
  const art = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#d7c6a8"/><rect x="2%" y="2%" width="96%" height="96%" fill="none" stroke="#7a5b2e" stroke-width="12"/><text x="50%" y="52%" font-size="${w / 9}" text-anchor="middle">Seitenbild</text></svg>`
  await backend(page, (path, method, body, url) => {
    if (path === '/functions/v1/knowledge-inbox') {
      asked.push(...body.ids)
      return { results: body.ids.map(one => { const live = state.items.find(item => item.id === one)?.live; return { id: one, picture: live ? `https://bilder.example.com/${live === 'weg' ? live : live.join('x')}` : null } }) }
    }
    return state.answer(path, method, body, url)
  })
  await page.route(/^https:\/\/(i\.ytimg\.com|bilder\.example\.com)\//, route => {
    const [, w, h] = route.request().url().match(/(\d+)x(\d+)/) || [0, 480, 360]
    return route.request().url().includes('weg') ? route.fulfill({ status: 404 }) : route.fulfill({ contentType: 'image/svg+xml', body: art(+w, +h) })
  })
  await login(page)
  const tile = text => page.locator('.tile', { hasText: text }), motif = text => tile(text).locator('.cover')
  await expect(motif('Sicherheitsupdate')).toHaveAttribute('data-motif', 'shield')
  await expect(motif('Drei Agenten')).toHaveAttribute('data-motif', 'nodes')
  await expect(motif('Drei Agenten')).toContainText('X · @beispielkonto')
  await expect(motif('Fünfachs')).toHaveAttribute('data-motif', 'cube')
  await expect(motif('Bild kaputt')).toBeVisible()
  await expect(tile('Sprachmodell erklärt').locator('img')).toHaveAttribute('src', 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg')
  // Pictures keep their own proportions.
  for (const [text, shape] of [['Breites Seitenbild', 1200 / 630], ['Hohes Seitenbild', .6], ['Prompts für das neue Modell', 1232 / 1536], ['Sprachmodell', 16 / 9]]) {
    const box = await tile(text).locator('.tile-picture').boundingBox()
    expect(Math.abs(box.width / box.height - shape)).toBeLessThan(.03)
  }
  await expect(page.locator('.tile-picture.is-waiting')).toHaveCount(0)
  for (const one of await page.locator('.tile-picture').all()) expect(await one.locator('img, .cover').count()).toBe(1)
  // Posts on X get the drawn picture from our store; YouTube videos need no request of ours.
  expect(asked).toContain(id(20)); expect(asked).not.toContain(id(21))
  await page.setViewportSize({ width: 390, height: 1900 })
  await shot(page, 'wissen-bilder')
})

test('a picture that is still being drawn appears by itself, long titles get four lines', async ({ page }) => {
  await page.clock.install()
  const state = world()
  state.items = [{ type: 'link', id: id(60), title: 'Lea: Unglaublich! Eine Kamera kann echte Gegenstände gleichzeitig verfolgen und sie als Modell nachbauen, ganz ohne Studio und ohne besondere Ausrüstung', url: 'https://x.com/beispielkonto/status/2122778563829174468', live_picture: true, excerpt: null, preview_path: null, topics: [], created_at: '2026-12-29T06:36:00Z', mine: true, owner_name: 'Mara' }]
  let asked = 0
  await backend(page, (path, method, body, url) => {
    if (path !== '/functions/v1/knowledge-inbox') return state.answer(path, method, body, url)
    return { results: [++asked > 1 ? { id: id(60), picture: 'https://bilder.example.com/neu' } : { id: id(60), picture: null, soon: true }] }
  })
  await page.route('https://bilder.example.com/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="#a87"/></svg>' }))
  await login(page)
  await expect(page.locator('.tile .cover')).toBeVisible()
  const lines = await page.locator('.tile h3').evaluate(title => Math.round(title.clientHeight / parseFloat(getComputedStyle(title).lineHeight)))
  expect(lines).toBe(4)
  await page.clock.fastForward(22_000)
  await expect(page.locator('.tile img')).toBeVisible()
  expect(asked).toBe(2)
})

test('pictures that arrive late do not move what is being read', async ({ page }) => {
  const state = world()
  state.items = Array.from({ length: 24 }, (_, n) => ({ type: 'link', id: id(30 + n), title: `Seite ${n}`, url: `https://seite${n}.example.com/`, live_picture: true, excerpt: null, preview_path: null, topics: [], created_at: '2026-12-28T10:00:00Z', mine: true, owner_name: 'Mara' }))
  let release
  const held = new Promise(done => { release = done })
  await backend(page, async (path, method, body, url) => {
    if (path !== '/functions/v1/knowledge-inbox') return state.answer(path, method, body, url)
    await held
    return { results: body.ids.map(one => ({ id: one, picture: `https://bilder.example.com/${one}` })) }
  })
  await page.route('https://bilder.example.com/**', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="1000"><rect width="600" height="1000" fill="#a87"/></svg>' }))
  await login(page)
  await expect(page.locator('.tile')).toHaveCount(24)
  await page.addStyleTag({ content: '* { overflow-anchor: none !important }' }) // As in Safari.
  const read = page.locator('.tile', { hasText: 'seite12.' })
  await read.evaluate(tile => window.scrollBy(0, tile.getBoundingClientRect().top - 170))
  const top = async () => Math.round((await read.boundingBox()).y)
  const before = await top()
  release()
  await expect(read.locator('img')).toBeVisible()
  await expect(page.locator('.tile img')).toHaveCount(24)
  expect(Math.abs(await top() - before)).toBeLessThanOrEqual(1)
})

test('newest first by the date shown, across both columns, for every person', async ({ page }) => {
  const state = world()
  const dates = ['2026-12-28', '21.11.2026', null, '2026-12-20', '09.12.2026', '2026-12-10', '01.10.2026', '27.12.2026', '2026-11-30', '15.12.2026', '03.12.2026', '2026-12-24']
  const rows = dates.map((date, n) => ({ record_id: id(30 + n), record_type: n % 3 ? 'link' : 'video', record_owner: me, owner_name: 'Mara', mine: true, title: `Eintrag ${n}`, link_url: `https://seite${n}.example.com/`,
    summary: date?.includes('-') ? 'Text' : `X · Linkarchiv · K-1234ab${10 + n} · ${date ? `Gesendet am ${date}` : 'Versanddatum offen'}`, created_at: date?.includes('-') ? `${date}T10:00:00Z` : '2026-12-28T06:55:00Z' }))
  await backend(page, (path, method, body, url) => {
    if (/\/rpc\/kv_library/.test(path)) return { missing: true }
    if (path === '/rest/v1/rpc/fh_knowledge_feed') return body.p_offset ? [] : rows
    if (path === '/functions/v1/knowledge-inbox') return { results: [] }
    return state.answer(path, method, body, url)
  })
  await login(page)
  for (const who of ['Alle', 'Mara']) {
    await page.getByRole('button', { name: who, exact: true }).click()
    await expect(page.locator('.tile')).toHaveCount(12)
    await expect(page.locator('.tile-picture.is-waiting')).toHaveCount(0)
    const shown = await page.locator('.tile').evaluateAll(tiles => tiles.map(tile => ({ top: tile.getBoundingClientRect().top, date: tile.querySelector('.tile-meta').textContent.split(' · ')[0] })))
    const time = date => (date === 'Datum offen' ? 0 : Date.parse(date.split('.').reverse().join('-')))
    const order = [...shown].sort((a, b) => time(b.date) - time(a.date))
    expect(order.at(-1).date).toBe('Datum offen')
    // No entry may stand clearly below an older one.
    order.forEach((one, i) => order.slice(i + 1).forEach(older => expect(one.top).toBeLessThanOrEqual(older.top + 160)))
  }
})

test('the app also works before the library migration is installed', async ({ page }) => {
  const state = world(), asked = []
  const rows = state.items.map(i => ({ record_id: i.id, record_type: i.type, record_owner: i.type === 'link' ? other : me, owner_name: i.type === 'link' ? 'Tom' : 'Mara', mine: i.type !== 'link',
    title: i.title ? (i.type === 'video' ? `8 Mio. Aufrufe · 60 Reaktionen | ${i.title}` : i.title) : i.url, summary: i.excerpt || '', link_url: i.url, created_at: i.created_at }))
  await backend(page, (path, method, body, url) => {
    if (/\/rpc\/kv_(library|find_url)/.test(path)) return { missing: true }
    if (path === '/rest/v1/rpc/fh_knowledge_feed') return body.p_offset ? [] : rows
    if (path === '/rest/v1/rpc/kv_full_text_search') return { results: [], has_more: false }
    if (path === '/functions/v1/knowledge-inbox' && body.action === 'heard') return { videos: body.query === 'Wärme' ? { [id(5)]: { words: ['warme'], start: 3, text: 'Da hilft Wärme am Abend\n\n— Original (Französisch) —\nLa chaleur aide le soir' } } : body.query === 'schulter abend' ? { [id(5)]: { words: ['abend'], start: 3, text: 'Da hilft Wärme am Abend' } } : {} }
    if (path === '/functions/v1/knowledge-inbox' && body.action === 'transcript') return { transcript_status: 'done', segments: [{ start_time: 0, text: 'Guten Tag.' }] }
    if (path === '/functions/v1/knowledge-inbox') { asked.push(...body.ids); return { results: body.ids.map(i => ({ id: i, picture: i === id(5) ? null : `https://synthetic.supabase.co/picture/${i}` })) } }
    if (path.startsWith('/picture/')) return { type: 'image/svg+xml', file: picture(state.items.find(i => path.endsWith(i.id)).colors) }
    if (path === '/rest/v1/kv_videos' && method === 'GET') return { id: id(0), title: 'x', description: 'Zutaten und Anleitung', notes: null, transcript_status: 'done', segments: [{ start_time: 4, text: 'Dann backen.\n\n— Original (Englisch) —\nThen bake.' }, { start_time: 0, text: 'Zuerst mischen.\n\n— Original (Englisch) —\nMix first.' }] }
    return state.answer(path, method, body, url)
  })
  await login(page)
  await expect(page.locator('.tile')).toHaveCount(8)
  await expect(page.getByRole('heading', { name: 'Kartoffelbrot aus dem Topf, ganz ohne Kneten', exact: true })).toBeVisible()
  await expect(page.locator('.tile img')).toHaveCount(6)
  expect(new Set(asked).size).toBe(asked.length)
  await shot(page, 'wissen-vorher')
  await page.getByLabel('Wissen durchsuchen').fill('schulter')
  await expect(page.locator('.tile')).toHaveCount(1)
  await page.getByLabel('Wissen durchsuchen').fill('Wärme')
  await expect(page.locator('mark')).toHaveText('Wärme')
  await expect(page.locator('.tile-spoken')).toHaveText('Im Video gesagt: «Da hilft Wärme am Abend»')
  await page.getByLabel('Wissen durchsuchen').fill('')
  await expect(page.locator('.tile')).toHaveCount(8)
  await openDetails(page, page.locator('.tile', { hasText: 'Kartoffelbrot' }))
  await expect(page.getByText('Zuerst mischen. Dann backen.')).toBeVisible()
  await expect(page.getByText('Mix first. Then bake.')).toBeHidden()
  await page.getByText('Gesprochen auf Englisch').click()
  await expect(page.getByText('Mix first. Then bake.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Themen' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Zurück' }).click()
  const who = page.getByRole('group', { name: 'Wessen Wissen' })
  await who.getByRole('button', { name: 'Tom' }).click()
  await expect(page.locator('.tile')).toHaveCount(1)
  await page.getByLabel('Wissen durchsuchen').fill('schulter')
  await expect(page.getByText('Nichts zu «schulter» bei Tom gefunden')).toBeVisible()
  await who.getByRole('button', { name: 'Alle' }).click()
  await expect(page.locator('.tile')).toHaveCount(1)
  await page.getByLabel('Wissen durchsuchen').fill('')
  await openDetails(page, page.locator('.tile', { hasText: 'Kastanien' }))
  await expect(page.getByText('von Tom')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Löschen' })).toHaveCount(0)
  await page.locator('.app-add').click()
  await page.getByLabel('Link oder Notiz').fill('https://www.facebook.com/share/r/synthetic1/?mibextid=abc')
  await page.getByRole('button', { name: 'Link merken' }).click()
  await expect(page.getByRole('heading', { name: 'Das hast du schon' })).toBeVisible()
  await page.getByRole('button', { name: 'Schliessen' }).click()
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Mehr' }).click()
  await expect(page.getByRole('link', { name: /KI-Assistenten/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Direkt teilen/ })).toBeVisible()
})

test('switching the account in another tab shows nothing of the previous person', async ({ page, context }) => {
  const state = world()
  await backend(page, state.answer)
  await login(page)
  await expect(page.locator('.tile')).toHaveCount(8)
  const second = await context.newPage()
  await backend(second, state.answer)
  await second.goto('/knowledge-vault/mehr')
  await second.getByRole('button', { name: 'Abmelden' }).click()
  await expect(page.getByRole('button', { name: 'Anmelden', exact: true })).toBeVisible()
  state.items = []
  // Hold the new list back: until it arrives, nothing remembered may show.
  let release
  const held = new Promise(resolve => { release = resolve })
  await page.route('**/rest/v1/rpc/kv_library', async route => { await held; await route.fallback() })
  await page.getByLabel('E-Mail', { exact: true }).fill('zweite@example.invalid')
  await page.getByLabel('Passwort', { exact: true }).fill('synthetic-password')
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  await expect(page.getByLabel('Wissen durchsuchen')).toBeVisible()
  expect(await page.locator('.tile').count()).toBe(0)
  release()
  await expect(page.getByText('Noch nichts gemerkt')).toBeVisible()
  await expect(page.locator('.tile')).toHaveCount(0)
})

test('deleting a video also removes its link with a tracking parameter in the middle', async ({ page }) => {
  const state = world(), url = 'https://www.youtube.com/watch?v=synthetic&utm_source=share&t=30'
  state.items[0].url = url
  state.links = [{ id: id(72), url }, { id: id(73), url: 'https://www.youtube.com/watch?v=another&t=30' }]
  await backend(page, state.answer)
  await login(page)
  await openDetails(page, page.locator('.tile').filter({ hasText: state.items[0].title }))
  page.on('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Löschen' }).click()
  await expect(page.getByLabel('Wissen durchsuchen')).toBeVisible()
  expect(state.writes.filter(w => w.method === 'DELETE').map(w => w.path)).toEqual(['/rest/v1/kv_links', '/rest/v1/kv_videos'])
})

test('the wall can be limited to one person, for browsing and searching', async ({ page }) => {
  const state = world()
  for (const item of state.items.filter(i => i.type === 'link' || i.title?.includes('Lavendel'))) Object.assign(item, { mine: false, owner_name: 'Tom' })
  await backend(page, state.answer)
  await login(page)
  const who = page.getByRole('group', { name: 'Wessen Wissen' }), tiles = page.locator('.tile')
  await expect(who.getByRole('button')).toHaveText(['Alle', 'Mara', 'Tom'])
  await expect(who.getByRole('button', { name: 'Alle' })).toHaveAttribute('aria-pressed', 'true')
  await expect(tiles).toHaveCount(8)
  await expect(tiles.filter({ has: page.locator('.tile-meta', { hasText: /Mara$/ }) })).toHaveCount(6)
  await expect(tiles.filter({ has: page.locator('.tile-meta', { hasText: /Tom$/ }) })).toHaveCount(2)
  await shot(page, 'wissen-personen')
  await who.getByRole('button', { name: 'Tom' }).click()
  await expect(tiles).toHaveCount(2)
  await page.getByLabel('Wissen durchsuchen').fill('lavendel')
  await expect(tiles).toHaveCount(1)
  expect(state.calls.at(-1)).toMatchObject({ p_query: 'lavendel', p_owner: other })
  // Coming back from an entry keeps the chosen person.
  await openDetails(page, tiles)
  await page.getByRole('button', { name: 'Zurück' }).click()
  await expect(who.getByRole('button', { name: 'Tom' })).toHaveAttribute('aria-pressed', 'true')
  await expect(tiles).toHaveCount(1)
  await page.getByLabel('Wissen durchsuchen').fill('')
  await who.getByRole('button', { name: 'Mara' }).click()
  await expect(tiles).toHaveCount(6)
  // Someone who does not share is simply empty, not an error.
  state.private = [other]
  await who.getByRole('button', { name: 'Tom' }).click()
  await expect(page.getByText('Von Tom ist hier noch nichts')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

for (const from of ['the long press', 'editing', 'the details']) test(`an own link moves to the other person from ${from} and comes back`, async ({ page }) => {
  const state = world(), sent = []
  let broken = from === 'editing'
  await backend(page, async (path, method, body, url) => {
    if (method === 'PATCH') await new Promise(done => setTimeout(done, 300))
    if (path === '/functions/v1/knowledge-inbox' && ['move', 'takeback'].includes(body.action)) {
      if (broken) { broken = false; return { refused: 'down' } }
      sent.push({ ...body, saved: state.writes.length })
      const item = state.items.find(entry => entry.id === (body.id || id(6)))
      Object.assign(item, body.action === 'move' ? { mine: false, owner_name: 'Tom' } : { mine: true, owner_name: 'Mara' })
      return body.action === 'move' ? { receipt: 'synthetic.receipt', already: false } : { ok: true }
    }
    if (method === 'PATCH') Object.assign(state.items.find(item => url.searchParams.get('id') === `eq.${item.id}`), body)
    return state.answer(path, method, body, url)
  })
  await login(page)
  const tile = page.locator('.tile', { hasText: 'Lavendelsalbe' }), button = page.getByRole('button', { name: 'Zu Tom verschieben' })
  await page.getByRole('group', { name: 'Wessen Wissen' }).getByRole('button', { name: 'Mara' }).click()
  await tile.click({ button: 'right' })
  await expect(button).toBeVisible()
  await shot(page, 'wissen-verschieben-menue')
  if (from === 'editing') {
    await page.getByRole('button', { name: 'Bearbeiten' }).click()
    await page.getByLabel('Meine Notiz').fill('Für Tom')
    await shot(page, 'wissen-verschieben')
    await button.click()
    await expect(page.getByRole('alert')).toContainText('Verschieben hat nicht geklappt')
    await expect(tile).toHaveCount(1)
  }
  if (from === 'the details') {
    await page.getByRole('button', { name: 'Details' }).click()
    await page.getByLabel('Meine Notiz').fill('Für Tom')
  }
  await button.click()
  const bar = page.locator('.moved-bar')
  await expect(bar).toContainText('Zu Tom verschoben')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(tile).toHaveCount(0)
  // What was typed is saved before the entry leaves.
  if (from !== 'the long press') expect(state.writes[0].body).toEqual({ notes: 'Für Tom' })
  await shot(page, 'wissen-verschoben')
  await bar.getByRole('button', { name: 'Rückgängig' }).click()
  await expect(bar).toHaveCount(0)
  await expect(tile).toHaveCount(1)
  // The try that failed had already saved the note; the second one saves it again.
  const saves = { 'the long press': 0, editing: 2, 'the details': 1 }[from]
  expect(sent).toEqual([{ action: 'move', type: 'video', id: id(6), to: other, saved: saves }, { action: 'takeback', receipt: 'synthetic.receipt', saved: saves }])

  // Notes and other people's entries stay where they are.
  await page.locator('.tile', { hasText: 'Geschenkideen' }).click({ button: 'right' })
  await expect(page.getByRole('button', { name: 'Details' })).toBeVisible()
  await expect(button).toHaveCount(0)
})
