import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const { extractPage, isLoginPage } = createRequire(import.meta.url)('../backend/src/workers/pageText.js')

test('link worker extracts title, description and visible text', async () => {
  const page = await extractPage('<html><head><title> Titel </title><meta name="description" content="Kurz &amp; gut"><style>a{}</style></head><body><nav>Menü</nav><script>x()</script><h1>H</h1><main><p>Haupt</p>\n <p>text</p></main><footer>Fuss</footer></body></html>')
  assert.deepEqual(page, { title:'Titel', description:'Kurz & gut', mainText:'HHaupt text' })
})
test('link worker falls back to the first heading and tolerates empty pages', async () => {
  assert.equal((await extractPage('<body><h1>Nur Überschrift</h1></body>')).title, 'Nur Überschrift')
  assert.deepEqual(await extractPage(undefined), { title:'', description:'', mainText:'' })
})
test('link worker ignores bare site names as titles and uses the shared description', async () => {
  const page = await extractPage('<title>Facebook</title><meta property="og:description" content="Brot ohne Hefe\nZutaten">')
  assert.equal(page.title, 'Brot ohne Hefe')
  assert.equal(page.description, 'Brot ohne Hefe\nZutaten')
  assert.equal((await extractPage('<title>Facebook</title><meta property="og:title" content="Rezept">')).title, 'Rezept')
})
test('link worker recognises login pages by address or title', () => {
  assert.equal(isLoginPage('https://www.facebook.com/login/?next=x', ''), true)
  assert.equal(isLoginPage('https://www.facebook.com/share/1', 'Войдите на Facebook'), true)
  assert.equal(isLoginPage('https://www.facebook.com/share/1', 'Log in to Facebook'), true)
  assert.equal(isLoginPage('https://www.facebook.com/share/1', 'Facebook – log in or sign up'), true)
  assert.equal(isLoginPage('https://example.com/docs', 'Sign in with Google integration guide'), false)
  assert.equal(isLoginPage('https://example.com/loginhilfe', 'Anmeldung zum Kochkurs'), false)
})
test('link worker strips view counters and shortens captions used as titles', async () => {
  const title = async text => (await extractPage(`<title>${text}</title>`)).title
  assert.equal(await title('85 тыс. просмотров · 1,1 тыс. реакций | Rezept zum Abnehmen!\n\n#roh'), 'Rezept zum Abnehmen!')
  assert.equal(await title('8,6 Tsd. Aufrufe · 60 Reaktionen | Schokomousse | Kanal'), 'Schokomousse | Kanal')
  assert.equal(await title('Brot | Rezepte'), 'Brot | Rezepte')
  assert.equal(await title('Meine Reaktionen auf Kritik | Blog'), 'Meine Reaktionen auf Kritik | Blog')
  assert.equal((await title('x'.repeat(300))).length, 120)
})
