// Reads the public social-preview data (title, text, picture) of a saved link.
// Runs in the Edge runtime and in Node tests; no secrets and no database here.
const VIDEO = [
  [/(^|\.)facebook\.com$/, /^\/(share\/[rv]\/|reel\/|watch\b|[^/]+\/videos\/|videos\/)/],
  [/^fb\.watch$/, /^\/./], [/^youtu\.be$/, /^\/./],
  [/(^|\.)youtube\.com$/, /^\/(watch|shorts\/|live\/)/],
  [/(^|\.)instagram\.com$/, /^\/([^/]+\/)?(reel|reels|tv)\//],
  [/(^|\.)tiktok\.com$/, /^\/./],
]
const LOGIN = /^(bei facebook anmelden|.*anmelden oder registrieren|log in(to)? facebook|facebook|instagram|anmelden|login.*instagram.*|error|just a moment.*|youtube)$/i

export function publicUrl(raw) {
  try {
    const u = new URL(raw)
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port) return null
    const host = u.hostname.toLowerCase()
    // Never reach private networks, IP literals or this project's own services.
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':') || host.includes('[')) return null
    if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example|onion|arpa)$/.test(host)) return null
    if (/(^|\.)(supabase\.(co|com|in|net)|nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me)$/.test(host)) return null
    u.protocol = 'https:'
    return u
  } catch { return null }
}
export function kindOf(raw) {
  const u = publicUrl(raw)
  if (!u) return null
  return VIDEO.some(([host, path]) => host.test(u.hostname) && path.test(u.pathname)) ? 'video' : 'link'
}
/** A post on X. */
export const isPost = raw => /^https?:\/\/([a-z0-9-]+\.)*(x|twitter)\.com\/[^/?#]+\/status\/\d+/i.test(raw)
/** First web address in shared text. The Facebook app often adds words around it. */
export function findUrl(text) {
  const match = String(text || '').match(/https?:\/\/[^\s<>"']+/i)?.[0]?.replace(/[).,;!?]+$/, '')
  return match && publicUrl(match) ? match : null
}
export function decode(text) {
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
  return String(text).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|amp|quot|apos|lt|gt|nbsp);/gi, (all, code) => {
    if (code[0] !== '#') return named[code.toLowerCase()] ?? all
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ''
  }).replace(/\u00a0/g, ' ')
}
export function metaTags(html) {
  const out = {}
  for (const [tag] of String(html).matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi)) {
    const attr = {}
    for (const m of tag.matchAll(/([a-z:-]+)\s*=\s*("([^"]*)"|'([^']*)')/gi)) attr[m[1].toLowerCase()] = m[3] ?? m[4]
    const key = (attr.property || attr.name || '').toLowerCase()
    if (key && attr.content && !(key in out)) out[key] = decode(attr.content).trim()
  }
  const title = String(html).match(/<title[^>]*>([^<]*)/i)?.[1]
  if (title) out.title = decode(title).trim()
  return out
}
/** «8 Mio. Aufrufe · 60 Reaktionen | Titel | Seite» becomes «Titel». */
export function cleanTitle(raw) {
  let title = String(raw || '').replace(/^[^|]*(aufrufe|views|reaktionen|reactions)[^|]*\|\s*/i, '').trim()
  title = title.split('\n')[0].replace(/\s+\|\s+[^|]{1,80}$/, '').trim()
  return !title || LOGIN.test(title) ? null : title.slice(0, 300)
}
export function readPreview(html, base) {
  const meta = metaTags(html)
  const first = (...keys) => keys.map(k => meta[k]).find(Boolean) || null
  let image = first('og:image:secure_url', 'og:image', 'twitter:image', 'twitter:image:src')
  if (image) { try { image = publicUrl(new URL(image, base).href)?.href || null } catch { image = null } }
  const title = cleanTitle(first('og:title', 'twitter:title', 'title'))
  const description = first('og:description', 'twitter:description', 'description')
  return { image, title, description: title || image ? description?.slice(0, 4000) || null : null }
}

/** Author and text of a post on X from its public embed. */
export function readPost({ author_name: author, html }) {
  const body = String(html || '').match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || ''
  const text = decode(body.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).replace(/\s*(https:\/\/t\.co|pic\.twitter\.com)\/\w+/g, '').trim()
  const title = [author, text.split('\n')[0]].filter(Boolean).join(': ').slice(0, 200) || null
  return { image: null, title, description: text.slice(0, 4000) || null }
}

/** Follows redirects itself so every hop is checked, and stops at `limit` bytes. */
async function load(raw, accept, limit, fetcher, truncate) {
  let url = publicUrl(raw)
  const signal = AbortSignal.timeout(12000)
  for (let hop = 0; url && hop < 6; hop++) {
    const response = await fetcher(url.href, { redirect: 'manual', signal, headers: {
      Accept: accept, 'Accept-Language': 'de-CH,de;q=0.9,en;q=0.7',
      'User-Agent': 'Mozilla/5.0 (compatible; FamilyHubPreview/1.0)',
    } })
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      await response.body?.cancel()
      url = publicUrl(new URL(response.headers.get('location'), url).href)
      continue
    }
    if (!response.ok || !response.body) { await response.body?.cancel(); return null }
    const chunks = []; let size = 0
    const reader = response.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > limit) { await reader.cancel(); if (!truncate) return null; chunks.push(value); break }
      chunks.push(value)
    }
    const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0))
    let at = 0; for (const c of chunks) { bytes.set(c, at); at += c.length }
    return { url: url.href, type: (response.headers.get('content-type') || '').toLowerCase(), bytes }
  }
  return null
}
export function imageType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp'
  return null
}
export async function fetchPreview(raw, fetcher = fetch) {
  const url = publicUrl(raw)
  if (!url) return { image: null, title: null, description: null, picture: null }
  let found = { image: null, title: null, description: null }
  const youtube = url.hostname === 'youtu.be' ? url.pathname.slice(1)
    : /(^|\.)youtube\.com$/.test(url.hostname) ? url.searchParams.get('v') || url.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/)?.[1] : null
  if (youtube && /^[\w-]{11}$/.test(youtube)) {
    found.image = `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`
    const info = await load(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${youtube}`)}`, 'application/json', 20000, fetcher, false).catch(() => null)
    if (info) try { found.title = String(JSON.parse(new TextDecoder().decode(info.bytes)).title || '').slice(0, 300) || null } catch { /* title is optional */ }
  } else if (isPost(url.href)) {
    // X shows its pages only to signed-in people; the public embed holds author and text.
    const info = await load(`https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(`https://x.com${url.pathname}`)}`, 'application/json', 50000, fetcher, false).catch(() => null)
    if (info) try { found = readPost(JSON.parse(new TextDecoder().decode(info.bytes))) } catch { /* the link itself is saved */ }
  } else {
    const page = await load(url.href, 'text/html', 400000, fetcher, true).catch(() => null)
    if (page?.type.includes('html')) found = readPreview(new TextDecoder().decode(page.bytes), page.url)
  }
  let picture = null
  if (found.image) {
    const file = await load(found.image, 'image/jpeg,image/png,image/webp', 5000000, fetcher, false).catch(() => null)
    const type = file && imageType(file.bytes)
    if (type) picture = { type, bytes: file.bytes }
  }
  return { ...found, picture }
}
