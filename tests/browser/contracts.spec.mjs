import { test, expect } from '@playwright/test'
import { backend, login, me, members, other } from '../helpers/browser.mjs'
const pid = '00000000-0000-4000-8000-000000000011'

test('add, share, finish and delete a contract; its deadline is in the calendar', async ({ page }) => {
  const rows = [], grants = []
  await backend(page, (path, method, body, url) => {
    if (path === '/rest/v1/kv_persons') return [{ id: pid, user_id: me, name: 'Mara', fh_kind: 'self' }]
    if (path === '/rest/v1/rpc/fh_selectable_profiles') return [{ id: pid, profile_owner_id: me, name: 'Mara', fh_kind: 'self' }]
    if (path === '/rest/v1/fh_members') return members
    if (path === '/rest/v1/fh_grants') { if (method === 'POST') grants.push(body); return method === 'POST' ? null : grants }
    if (path === '/rest/v1/fh_resources') {
      const id = url.searchParams.get('id')?.slice(3), row = rows.find(r => r.id === id)
      if (method === 'POST') { const saved = { ...body, id: `r${rows.length + 1}`, occurred_at: new Date().toISOString() }; rows.push(saved); return saved }
      if (method === 'PATCH') return Object.assign(row, body)
      if (method === 'DELETE') { rows.splice(rows.indexOf(row), 1); return null }
      return rows
    }
  })
  await login(page)
  const nav = page.getByRole('navigation', { name: 'Hauptnavigation' })
  await nav.getByRole('link', { name: 'Mehr' }).click()
  await page.getByRole('link', { name: /Verträge & Fristen/ }).click()
  await expect(page.getByText('Noch nichts erfasst.', { exact: false })).toBeVisible()

  const soon = new Date(); soon.setDate(soon.getDate() + 7)
  const day = [soon.getFullYear(), String(soon.getMonth() + 1).padStart(2, '0'), String(soon.getDate()).padStart(2, '0')].join('-')
  await page.getByRole('button', { name: 'Eintrag hinzufügen' }).click()
  await page.getByLabel('Was?').fill('Hausrat')
  await page.getByLabel('Betrag in CHF').fill('viel')
  await page.getByLabel(/Nächste Frist/).fill(day)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('alert')).toContainText('Betrag wie')
  await page.getByLabel('Betrag in CHF').fill("1'200")
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('status')).toHaveText('Gespeichert.')
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({ kind: 'contract', person_id: pid, owner_id: me, expires_on: day, details: { category: 'insurance', interval: 'yearly', amount: 1200 } })
  expect(grants).toEqual([{ resource_id: 'r1', recipient_id: other, permission: 'edit' }])

  const card = page.getByRole('article', { name: 'Hausrat' })
  await expect(card).toContainText('in 7 Tagen')
  await expect(page.getByLabel('Laufende Kosten')).toContainText('100.00 im Monat')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: 'test-results/mobile-contracts.png', fullPage: true, animations: 'disabled' })
  await card.getByRole('button', { name: 'Ändern' }).click()
  await page.screenshot({ path: 'test-results/mobile-contracts-form.png', fullPage: true, animations: 'disabled' })
  await page.getByRole('button', { name: 'Abbrechen' }).click()

  // A tapped notification opens this address and must lead to the deadline.
  await page.goto('/knowledge-vault/?open=health')
  await page.getByRole('link', { name: 'Frist: Hausrat, in 7 Tagen' }).click()
  await expect(card).toBeVisible()
  await nav.getByRole('link', { name: 'Gesundheit' }).click()
  await expect(page.getByRole('heading', { name: 'Gesundheit', exact: true })).toBeVisible()
  await expect(page.getByText('Frist: Hausrat')).toHaveCount(0)
  await nav.getByRole('link', { name: 'Mehr' }).click()
  await page.getByRole('link', { name: /Verträge & Fristen/ }).click()

  await nav.getByRole('link', { name: 'Kalender' }).click()
  await expect(page.getByText('Frist: Hausrat')).toBeVisible()
  await page.goBack()
  await card.getByRole('button', { name: 'Frist erledigt' }).click()
  await expect(page.getByRole('status')).toContainText('Nächste Frist')
  expect(rows[0].expires_on.slice(0, 4)).toBe(String(soon.getFullYear() + 1))
  page.once('dialog', dialog => dialog.accept())
  await card.getByRole('button', { name: 'Löschen' }).click()
  await expect(card).toHaveCount(0)
})
