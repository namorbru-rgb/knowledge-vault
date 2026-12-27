import { test, expect } from '@playwright/test'
import { backend, login, members } from '../helpers/browser.mjs'

async function open(page, allowed = true) {
  const messages = [], asked = []
  await page.addInitScript(() => {
    window.asked = 0; window.streams = []
    navigator.mediaDevices.getUserMedia = async () => {
      window.asked++
      const context = new AudioContext(), tone = context.createOscillator(), out = context.createMediaStreamDestination()
      tone.connect(out); tone.start(); window.streams.push(out.stream); return out.stream
    }
    window.spoken = []
    speechSynthesis.speak = utterance => { if (utterance.volume) window.spoken.push(utterance.text) }
    localStorage.setItem('kv_anthropic_key', 'synthetic')
  })
  await backend(page, (path, method, body) => {
    if (path === '/rest/v1/fh_members') return members
    if (path !== '/functions/v1/family-puk') return
    if (!allowed) return { allowed: false }
    if (body.op === 'state') {
      const result = { allowed: true, online: true, messages: structuredClone(messages) }
      // Beim nächsten Blick ist die Antwort da.
      for (const m of messages) if (m.status === 'working') Object.assign(m, { status: 'done', answer: 'Um **14 Uhr** ist die Besprechung.' })
      return result
    }
    if (body.op === 'clear') { messages.length = 0; return { ok: true } }
    asked.push(body)
    messages.push({ id: body.id, question: body.text || 'Wann ist die Besprechung?', answer: null, status: 'working', created_at: new Date().toISOString() })
    return { id: body.id, question: messages.at(-1).question }
  })
  await login(page)
  await page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('link', { name: 'Mehr' }).click()
  return { asked }
}

test('mit Puk sprechen und tippen, Antwort als Text und Stimme', async ({ page }) => {
  const { asked } = await open(page)
  await page.getByRole('link', { name: /Puk/ }).click()
  await expect(page.getByText('Bereit')).toBeVisible()
  await page.getByRole('button', { name: 'Sprechen' }).click()
  await page.waitForTimeout(900)
  await page.getByRole('button', { name: 'Fertig' }).click()
  await expect(page.getByText('Puk denkt nach …')).toBeVisible()
  await expect(page.getByText('Um 14 Uhr ist die Besprechung.')).toBeVisible()
  expect(asked[0].audio.length).toBeGreaterThan(1000)
  expect(await page.evaluate(() => window.spoken)).toEqual(['Um 14 Uhr ist die Besprechung.'])
  await page.screenshot({ path: 'test-results/puk.png', fullPage: true, animations: 'disabled' })
  await page.getByRole('button', { name: 'Stimme an' }).click()
  await page.getByLabel('Nachricht an Puk').fill('Und morgen?')
  await page.getByRole('button', { name: 'Senden' }).click()
  await expect(page.getByRole('button', { name: 'Vorlesen' })).toHaveCount(2)
  expect(asked[1].text).toBe('Und morgen?')
  expect(await page.evaluate(() => window.spoken.length)).toBe(1)
  expect(await page.evaluate(() => localStorage.getItem('kv_anthropic_key'))).toBeNull()
  page.on('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Verlauf löschen' }).click()
  await expect(page.getByText('Tippe auf Sprechen')).toBeVisible()
})
test('ohne Freigabe ist Puk nicht da', async ({ page }) => {
  await open(page, false)
  await expect(page.getByRole('link', { name: /Dokumente/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Puk/ })).toHaveCount(0)
  await page.goto('/knowledge-vault/voice')
  await expect(page.getByText('Puk ist für dein Konto nicht eingerichtet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sprechen' })).toHaveCount(0)
})
test('das Mikrofon bleibt freigegeben und ist zwischen den Aufnahmen stumm', async ({ page }) => {
  const { asked } = await open(page)
  await page.getByRole('link', { name: /Puk/ }).click()
  await page.getByRole('button', { name: 'Stimme an' }).click()
  for (let i = 1; i <= 2; i++) {
    await page.getByRole('button', { name: 'Sprechen' }).click()
    await page.waitForTimeout(800)
    expect(await page.evaluate(() => window.streams[0].getTracks()[0].enabled)).toBe(true)
    await page.getByRole('button', { name: 'Fertig' }).click()
    await expect(page.getByRole('button', { name: 'Vorlesen' })).toHaveCount(i)
    expect(asked[i - 1].audio.length).toBeGreaterThan(1000)
    expect(await page.evaluate(() => { const [track] = window.streams[0].getTracks(); return [window.asked, track.readyState, track.enabled] })).toEqual([1, 'live', false])
  }
  // Fürs Vorlesen schliesst es sich, damit die Stimme laut genug ist.
  await page.getByRole('button', { name: 'Vorlesen' }).first().click()
  expect(await page.evaluate(() => window.streams[0].getTracks()[0].readyState)).toBe('ended')
})
