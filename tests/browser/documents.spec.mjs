import { test, expect } from '@playwright/test'
import { backend, login, me, members, other } from '../helpers/browser.mjs'
const pid = '00000000-0000-4000-8000-000000000011'
const text = (title, id, details, more = {}) => ({ id, owner_id: me, person_id: pid, title, occurred_at: '2026-12-01T08:00:00Z', created_at: '2026-12-01T08:00:00Z', expires_on: null, intensity: null, details, ...more })
const doc = (title, id, category = 'Ausweis') => text(title, id, { category }, { kind: 'document', mime_type: 'image/jpeg', storage_path: `${me}/${id}` })

async function open(page, rows, { failUpload = () => false } = {}) {
  const state = { rows, grants: [], uploads: [], removed: [] }
  const picture = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 760
    const x = c.getContext('2d'); x.fillStyle = '#cfe3dc'; x.fillRect(0, 0, 1200, 760); x.fillStyle = '#1f6658'; x.fillRect(80, 160, 300, 400); x.font = '90px sans-serif'; x.fillText('MUSTER', 460, 300)
    return c.toDataURL('image/jpeg').split(',')[1]
  }), 'base64')
  const ids = value => value.replace(/^(eq\.|in\.\()|\)$/g, '').split(',').map(id => id.replaceAll('"', ''))
  await backend(page, (path, method, body, url) => {
    if (path === '/rest/v1/kv_persons') return [{ id: pid, user_id: me, name: 'Mara', fh_kind: 'self' }]
    if (path === '/rest/v1/rpc/fh_selectable_profiles') return [{ id: pid, profile_owner_id: me, name: 'Mara', fh_kind: 'self' }]
    if (path === '/rest/v1/fh_members') return members
    if (path === '/rest/v1/fh_grants') {
      if (method === 'POST') state.grants.push(...[body].flat())
      return state.grants
    }
    if (path === '/rest/v1/fh_resources') {
      if (method === 'POST') { const row = text(body.title, body.id, body.details, body); state.rows.push(row); return row }
      if (method === 'PATCH') { const row = state.rows.find(r => r.id === ids(url.searchParams.get('id'))[0]); Object.assign(row, body); return row }
      if (method === 'DELETE') { const gone = ids(url.searchParams.get('id')); state.rows = state.rows.filter(r => !gone.includes(r.id)); return null }
      return state.rows
    }
    if (path.startsWith('/storage/v1/object/sign/fh-vault/')) return { signedURL: `/object/file/${path.split('/').pop()}?token=synthetic` }
    if (path.startsWith('/storage/v1/object/fh-vault') && method === 'DELETE') { state.removed.push(...body.prefixes); return [] }
    if (path.startsWith('/storage/v1/object/') && method === 'POST') {
      state.uploads.push(path)
      return failUpload(state.uploads.length) ? { refused: 'synthetic failure' } : { Key: path }
    }
    if (path.startsWith('/storage/v1/object/')) return { file: picture, type: 'image/jpeg' }
    return undefined
  })
  await login(page)
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Mehr' }).click()
  await page.getByRole('link', { name: /Dokumente/ }).click()
  await expect(page.getByRole('heading', { name: 'Dokumente', exact: true })).toBeVisible()
  state.picture = picture
  return state
}
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000a2', S = '00000000-0000-4000-8000-0000000000a3'
const symptom = () => text('Synthetic pain', S, {}, { kind: 'symptom' })

test('saved documents first with preview; front and back become one document and can be separated', async ({ page }) => {
  const state = await open(page, [doc('Karte-Front', A), doc('Karte-Rückseite', B), symptom()])
  state.grants.push({ resource_id: A, recipient_id: other, permission: 'read' })
  await page.reload()
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const front = page.getByRole('article', { name: 'Karte-Front' })
  await expect(front.locator('.doc-preview img')).toBeVisible()
  await page.screenshot({ path: 'test-results/dokumente.png', animations: 'disabled' })
  await front.getByText('Verwalten').click()
  await expect(front.getByText('Mit Gesundheitseintrag verknüpfen')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: 'test-results/dokumente-verwalten.png', animations: 'disabled', fullPage: true })
  page.on('dialog', dialog => dialog.accept())
  await front.getByRole('button', { name: 'Mit «Karte-Rückseite» zusammenfügen' }).click()
  const card = page.getByRole('article', { name: 'Karte', exact: true })
  await expect(card.getByText('2 Seiten', { exact: true })).toBeVisible()
  await expect(page.getByRole('article')).toHaveCount(1)
  expect(state.rows.find(r => r.id === B).details).toMatchObject({ page_of: A, page: 2 })
  expect(state.grants).toContainEqual({ resource_id: B, recipient_id: other, permission: 'read' })
  await card.getByRole('button', { name: 'Karte öffnen' }).click()
  await expect(page.getByRole('dialog').getByRole('img')).toHaveCount(2)
  await page.screenshot({ path: 'test-results/dokumente-ansicht.png', animations: 'disabled' })
  await page.getByRole('button', { name: 'Schliessen' }).click()
  if (!await card.getByRole('button', { name: 'Seite 2 abtrennen' }).isVisible()) await card.getByText('Verwalten').click()
  await card.getByRole('button', { name: 'Seite 2 abtrennen' }).click()
  await expect(page.getByRole('article')).toHaveCount(2)
  expect(state.rows.find(r => r.id === B).details).toEqual({ category: 'Ausweis' })
})

test('several photos make one document; a failed page leaves nothing behind; delete removes all pages', async ({ page }) => {
  const state = await open(page, [symptom()], { failUpload: n => n === 2 })
  await page.getByRole('button', { name: 'Neues Dokument' }).click()
  const sheet = page.getByRole('dialog', { name: 'Neues Dokument' })
  const photo = name => ({ name, mimeType: 'image/jpeg', buffer: state.picture })
  await sheet.locator('input[type=file]').setInputFiles([photo('a.jpg')])
  await sheet.locator('input[type=file]').setInputFiles([photo('b.jpg')])
  await expect(sheet.getByRole('listitem')).toHaveCount(2)
  await sheet.getByLabel('Bezeichnung (optional)').fill('Synthetic card')
  await page.screenshot({ path: 'test-results/dokumente-neu.png', animations: 'disabled' })
  await sheet.getByRole('button', { name: 'Privat speichern' }).click()
  await expect(sheet.getByRole('alert')).toBeVisible()
  expect(state.rows).toHaveLength(1)
  await sheet.getByRole('button', { name: 'Privat speichern' }).click()
  const card = page.getByRole('article', { name: 'Synthetic card' })
  await expect(card.getByText('2 Seiten', { exact: true })).toBeVisible()
  await expect(sheet).toHaveCount(0)
  await card.getByText('Verwalten').click()
  await card.locator('input[type=file]').setInputFiles([photo('c.jpg')])
  await expect(card.getByText('3 Seiten', { exact: true })).toBeVisible()
  state.removed = []
  page.on('dialog', dialog => dialog.accept())
  await card.getByRole('button', { name: 'Löschen', exact: true }).click()
  await expect(page.getByText('Noch keine Dokumente.')).toBeVisible()
  expect(state.removed).toHaveLength(3)
  expect(state.rows.map(r => r.id)).toEqual([S])
})

test('medical documents still link to health entries, and identity cards stay out of the health history', async ({ page }) => {
  await open(page, [doc('Synthetic report', A, 'Arztbericht'), doc('Karte', B), symptom()])
  const report = page.getByRole('article', { name: 'Synthetic report' })
  await report.getByText('Verwalten').click()
  await expect(report.getByLabel('Mit Gesundheitseintrag verknüpfen').locator('option')).toHaveText(['Auswählen', 'Beschwerde · Synthetic pain'])
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Gesundheit' }).click()
  const history = page.getByRole('region', { name: 'Was war wann?' })
  await expect(history).toContainText('Synthetic report')
  await expect(history).not.toContainText('Karte')
})
