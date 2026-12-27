import { test, expect } from '@playwright/test'
import { backend, login, me, members } from '../helpers/browser.mjs'
const pid = '00000000-0000-4000-8000-000000000011'
const day = days => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

async function open(page, { chat, plus = 'Neuer Termin', company = { linked: false, entries: [] } }) {
  const rows = [], shares = [], asked = []
  await page.addInitScript(() => {
    // Künstliches Mikrofon mit einem Ton.
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext(), tone = context.createOscillator(), out = context.createMediaStreamDestination()
      tone.connect(out); tone.start(); return out.stream
    }
  })
  await backend(page, (path, method, body) => {
    if (path === '/rest/v1/fh_members') return members
    if (path === '/rest/v1/rpc/fh_selectable_profiles') return [{ id: pid, profile_owner_id: me, name: 'Mara', fh_kind: 'self' }]
    if (path === '/rest/v1/rpc/fh_create_for_person') {
      const id = `00000000-0000-4000-8000-0000000001${String(rows.length).padStart(2, '0')}`
      rows.push({ id, person_id: body.p_person, owner_id: me, kind: body.p_kind, title: body.p_title, occurred_at: body.p_at, details: body.p_details })
      return id
    }
    if (path === '/rest/v1/fh_resources' && method === 'DELETE') { rows.pop(); return [] }
    if (path === '/rest/v1/fh_resources' && method === 'PATCH') return Object.assign(rows[0], body)
    if (path === '/rest/v1/fh_resources') return rows
    if (path === '/rest/v1/fh_grants' && method === 'POST') { shares.push(body); return [] }
    if (path === '/functions/v1/family-calendar') return company
    if (path === '/functions/v1/family-chat' && method === 'POST') { asked.push(body); return chat(body) }
  })
  await login(page)
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Kalender' }).click()
  await expect(page.getByText('Lade Termine…')).toHaveCount(0)
  if (plus) await page.getByRole('button', { name: plus, exact: true }).click()
  return { rows, shares, asked }
}

test('Termin sprechen, sehen, teilen, ändern', async ({ page }) => {
  const state = await open(page, {
    chat: () => ({ heard: 'Zahnarzt übermorgen um 14 Uhr', reply: 'Ist eingetragen.', events: [{ title: 'Zahnarzt', kind: 'visit', person_id: pid, day: day(2), time: '14:00', end_time: '15:00', notes: '' }] }),
    company: { linked: true, entries: [{ id: 'k1', owner: 'Tom', title: 'Musterbesprechung', place: 'Musterweg 1', day: day(2), last_day: day(2), time: '09:00', end_time: '10:00' }] },
  })
  await page.getByRole('button', { name: 'Sprechen' }).click()
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: 'Fertig' }).click()
  await expect(page.getByText('✓ Zahnarzt')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(state.asked[0].mode).toBe('calendar')
  expect(state.asked[0].audio.length).toBeGreaterThan(1000)
  expect(state.rows[0]).toMatchObject({ kind: 'visit', title: 'Zahnarzt', details: { all_day: false, end_time: '15:00' } })
  const today = page.locator('section[aria-labelledby="calendar-day"]')
  await expect(today.getByText('Musterbesprechung')).toBeVisible()
  await expect(today.getByText('KAMA-net · Tom')).toBeVisible()
  await expect(today.getByText('Musterweg 1')).toBeVisible()
  await expect(today.getByRole('button', { name: 'Musterbesprechung ändern' })).toHaveCount(0)
  await page.screenshot({ path: 'test-results/calendar-voice.png', fullPage: true, animations: 'disabled' })
  await today.getByRole('button', { name: 'Zahnarzt ändern' }).click()
  await page.getByRole('button', { name: 'Für die Familie sichtbar machen' }).click()
  await expect(page.getByText('Der Termin ist für die Familie sichtbar.')).toBeVisible()
  expect(state.shares).toHaveLength(1)
  await page.getByLabel('Beginn (optional)').fill('16:30')
  await page.getByRole('button', { name: 'Termin speichern' }).click()
  await expect(page.getByText('Das Ende muss nach dem Beginn liegen.')).toBeVisible()
  await page.getByLabel('Ende (optional)').fill('')
  await page.getByRole('button', { name: 'Termin speichern' }).click()
  await expect(page.getByText('Termin geändert.')).toBeVisible()
  expect(new Date(state.rows[0].occurred_at).getHours()).toBe(16)
  expect(state.rows[0].details.end_time).toBeUndefined()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
test('ohne KI: Satz wird trotzdem eingetragen, ohne Tag kommt das Formular', async ({ page }) => {
  const state = await open(page, { chat: () => ({ error: 'aus' }) })
  const field = page.getByPlaceholder('Zahnarzt am Dienstag um 14 Uhr')
  await field.fill('Coiffeur morgen um 9 Uhr')
  await page.getByRole('button', { name: 'Eintragen' }).click()
  await expect(page.getByText('✓ Coiffeur')).toBeVisible()
  expect(new Date(state.rows[0].occurred_at).getHours()).toBe(9)
  await page.getByRole('button', { name: 'Coiffeur rückgängig machen' }).click()
  await expect(page.getByText('✓ Coiffeur')).toHaveCount(0)
  await page.getByRole('button', { name: 'Termin hinzufügen' }).click()
  await field.fill('Steuern abgeben')
  await page.getByRole('button', { name: 'Eintragen' }).click()
  await expect(page.getByText('An welchem Tag ist «Steuern abgeben»?')).toBeVisible()
  await expect(page.getByLabel('Was?')).toHaveValue('Steuern abgeben')
  expect(state.rows).toHaveLength(0)
})
test('Aufnahme bleibt erhalten, wenn die KI ausfällt', async ({ page }) => {
  let up = false
  const state = await open(page, { chat: () => (up ? { heard: 'Brunch morgen', reply: '', events: [{ title: 'Brunch', kind: 'reminder', person_id: pid, day: day(1), time: null, end_time: null, notes: '' }] } : { error: 'aus' }) })
  await page.getByRole('button', { name: 'Sprechen' }).click()
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: 'Fertig' }).click()
  await expect(page.getByText('Die Aufnahme bleibt hier')).toBeVisible()
  up = true
  await page.getByRole('button', { name: 'Aufnahme nochmals senden' }).click()
  await expect(page.getByText('✓ Brunch')).toBeVisible()
  expect(state.rows[0].details.all_day).toBe(true)
})
test('Tag antippen zeigt die Termine ohne Scrollen, wie auf dem iPhone', async ({ page }) => {
  // 402x874 abzüglich Statusleiste und Home-Balken.
  await page.setViewportSize({ width: 402, height: 781 })
  const now = new Date(), key = d => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const item = (id, title, time, more = {}) => ({ id, owner: 'Tom', title, place: '', day: key(10), last_day: key(10), time, end_time: '', ...more })
  await open(page, { plus: '', chat: () => ({}), company: { linked: true, entries: [
    item('1', 'Besprechung Muster', '10:00', { end_time: '11:00' }), item('2', 'Rechnungen', ''), item('3', 'Vereinsabend', '18:00', { place: 'Lokal am See' }),
    item('4', 'Messe', '', { day: key(12), last_day: key(14) }) ] } })
  await expect(page.getByRole('heading', { name: now.toLocaleDateString('de-CH', { month: 'long' }), exact: true })).toBeVisible()
  await page.getByRole('button', { name: / 10\. .*3 Einträge/ }).click()
  await expect(page.locator('section[aria-labelledby="calendar-day"] li strong')).toHaveText(['Rechnungen', 'Besprechung Muster', 'Vereinsabend'])
  const bar = await page.getByRole('navigation', { name: 'Hauptnavigation' }).boundingBox()
  const last = await page.getByText('Lokal am See').boundingBox()
  expect(last.y + last.height).toBeLessThan(bar.y)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.screenshot({ path: 'test-results/calendar-iphone.png', animations: 'disabled' })
  await page.getByRole('button', { name: 'Neuer Termin', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Neuer Termin' })).toBeVisible()
  await expect(page.getByLabel('Tag', { exact: true })).toHaveValue(key(10))
  await page.screenshot({ path: 'test-results/calendar-sheet.png', animations: 'disabled' })
  await page.getByRole('button', { name: 'Schliessen' }).click()
  await page.getByRole('button', { name: 'Nächster Monat' }).click()
  await expect(page.getByText('Keine Termine')).toBeVisible()
  await page.getByRole('button', { name: 'Heute', exact: true }).click()
})
