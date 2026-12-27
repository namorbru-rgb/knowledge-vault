import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appLink, parseItemLink } from '../frontend/src/lib/onepassword.js'

const ids = 'a=ACCOUNT1&v=vault2&i=item3&h=my.1password.eu'
const link = `https://start.1password.com/open/i?${ids}`

test('keeps only the identifiers of a private 1Password link', () => {
  assert.equal(parseItemLink(` ${link}&note=extra#more `), link)
  assert.equal(parseItemLink('  '), null)
  assert.equal(appLink(link), `onepassword://open/i?${ids}`)
})
test('rejects passwords, public share links and foreign addresses without repeating them', () => {
  for (const bad of ['Geheim-1234!', 'https://share.1password.com/s#abc', link.replace('https', 'http'), link.replace('start.1password.com', 'start.1password.com.example.org'),
    link.replace('my.1password.eu', 'example.org'), link.replace('&i=item3', ''), 'javascript:alert(1)']) {
    assert.throws(() => parseItemLink(bad), error => /kein privater/.test(error.message) && !error.message.includes(bad))
    assert.equal(appLink(bad), null)
  }
  assert.equal(appLink(undefined), null)
})
