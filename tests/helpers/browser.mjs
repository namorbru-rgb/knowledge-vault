import { expect } from '@playwright/test'
// Synthetic account and backend for browser tests. No real address, name or entry.
export const me = '00000000-0000-4000-8000-000000000001', other = '00000000-0000-4000-8000-000000000002', fam = '00000000-0000-4000-8000-000000000009'
const user = { id: me, aud: 'authenticated', role: 'authenticated', email: 'synthetic@example.invalid', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() }
const part = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: me, exp: Math.floor(Date.now() / 1000) + 3600, role: 'authenticated' })}.synthetic`
export const members = [{ family_id: fam, user_id: me, display_name: 'Mara', role: 'member' }, { family_id: fam, user_id: other, display_name: 'Tom', role: 'admin' }]

/** `answer(path, method, body, url)` returns the response data, or undefined for an empty list. */
export async function backend(page, answer) {
  await page.route('https://**/*', async route => {
    const request = route.request(), url = new URL(request.url())
    if (!url.hostname.endsWith('.supabase.co')) return route.abort()
    const body = /json/.test(request.headers()['content-type'] || '') ? request.postDataJSON() : null
    let data
    if (url.pathname === '/auth/v1/token') data = { access_token: jwt, token_type: 'bearer', expires_in: 3600, refresh_token: 'synthetic', user }
    else if (url.pathname === '/auth/v1/user') data = user
    // Asked at every start of Wissen: translate what is new. Answers nothing for the page.
    else if (url.pathname === '/functions/v1/knowledge-inbox' && body?.action === 'heard' && !body.query) data = { videos: {} }
    // Bars and fact checks; a test answers with its own by setting `state.checks`.
    else if (url.pathname === '/functions/v1/knowledge-check') data = (await answer(url.pathname, request.method(), body, url)) || (body.action === 'levels' ? { levels: {} } : { result: null })
    else data = await answer(url.pathname, request.method(), body, url)
    if (data?.missing) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }) })
    if (data?.refused) return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: '42501', message: data.refused }) })
    if (data?.file) return route.fulfill({ status: 200, contentType: data.type, body: data.file })
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data === undefined ? [] : data) })
  })
}
export async function login(page) {
  await page.goto('/knowledge-vault/')
  await page.getByLabel('E-Mail', { exact: true }).fill(user.email)
  await page.getByLabel('Passwort', { exact: true }).fill('synthetic-password')
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click()
  await expect(page.getByRole('navigation', { name: 'Hauptnavigation' })).toBeVisible()
}
