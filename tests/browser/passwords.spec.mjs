import { test, expect } from '@playwright/test'
import { backend, login, me, members } from '../helpers/browser.mjs'
const pid = '00000000-0000-4000-8000-000000000011'
const ids = 'a=ACCOUNT1&v=vault2&i=item3&h=my.1password.eu'

test('link a contract to its login in 1Password; a typed password is never sent', async ({ page }) => {
  const rows = [{ id: 'r1', owner_id: me, person_id: pid, kind: 'contract', title: 'Hausrat', occurred_at: new Date().toISOString(), expires_on: null, details: { category: 'insurance', interval: 'yearly', amount: null, provider: 'Beispiel AG' } }]
  const sent = []
  await backend(page, (path, method, body) => {
    if (path === '/rest/v1/kv_persons') return [{ id: pid, user_id: me, name: 'Mara', fh_kind: 'self' }]
    if (path === '/rest/v1/fh_members') return members
    if (path === '/rest/v1/fh_resources') {
      if (method === 'PATCH') { sent.push(body); return Object.assign(rows[0], body) }
      return rows
    }
  })
  await login(page)
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Mehr' }).click()
  await page.getByRole('link', { name: /Logins in 1Password öffnen/ }).click()
  await expect(page.getByRole('link', { name: '1Password öffnen' })).toHaveAttribute('href', 'onepassword://')
  await page.getByRole('link', { name: 'Verträge & Fristen' }).click()

  const card = page.getByRole('article', { name: 'Hausrat' })
  await card.getByRole('button', { name: 'Ändern' }).click()
  const field = page.getByLabel(/Login in 1Password/)
  await field.fill('https://share.1password.com/s#geheim')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('alert')).toContainText('kein privater 1Password-Link')
  expect(sent).toEqual([])
  await field.fill(`https://start.1password.com/open/i?${ids}`)
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('status')).toHaveText('Gespeichert.')
  expect(sent[0].details).toMatchObject({ provider: 'Beispiel AG', onepassword: `https://start.1password.com/open/i?${ids}` })
  await expect(card.getByRole('link', { name: 'Login in 1Password' })).toHaveAttribute('href', `onepassword://open/i?${ids}`)
  await page.screenshot({ path: 'test-results/mobile-contract-login.png', fullPage: true, animations: 'disabled' })

  await page.goBack()
  await expect(page.getByRole('navigation', { name: 'Logins' }).getByRole('link', { name: /Hausrat/ })).toHaveAttribute('href', `onepassword://open/i?${ids}`)
  await page.getByText('1Password einrichten').click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: 'test-results/mobile-passwords.png', fullPage: true, animations: 'disabled' })
})
