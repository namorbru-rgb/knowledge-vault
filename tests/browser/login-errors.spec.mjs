import { test, expect } from '@playwright/test'

async function attempt(page, status, body) {
  await page.route(url => url.hostname.endsWith('.supabase.co'), route => route.fulfill({
    status, contentType:'application/json', headers:{ 'access-control-allow-origin':'*', 'access-control-allow-headers':'*' },
    body:JSON.stringify(body),
  }))
  await page.goto('/knowledge-vault/')
  await page.getByLabel('E-Mail', { exact:true }).fill('test@example.test')
  await page.getByLabel('Passwort', { exact:true }).fill('synthetic-password')
  await page.getByRole('button', { name:'Anmelden', exact:true }).click()
  return page.getByRole('alert')
}

test('wrong credentials are reported as such', async ({ page }) => {
  const alert = await attempt(page, 400, { code:'invalid_credentials', error_code:'invalid_credentials', msg:'Invalid login credentials' })
  await expect(alert).toContainText('E-Mail oder Passwort ist falsch')
})

test('a disabled API key is not reported as a wrong password', async ({ page }) => {
  const alert = await attempt(page, 401, { message:'Legacy API keys are disabled' })
  await expect(alert).toContainText('gerade nicht möglich')
  await expect(alert).not.toContainText('ist falsch')
})
