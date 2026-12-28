// Gleicher Inhalt, andere Teilen-Parameter: gilt als derselbe Eintrag (wie kv_url_key in der Datenbank).
export function urlKey(url) {
  const social = /^https?:\/\/([a-z0-9-]+\.)*(facebook\.com\/(share|reel)\/|instagram\.com\/|tiktok\.com\/|fb\.watch\/|(x|twitter)\.com\/[^/?#]+\/status\/)/i.test(url)
  return (social ? url.split('?')[0] : url.split('#')[0].replace(/[?&](utm_[a-z]+|fbclid|mibextid|si)=[^&]*/gi, '')).replace(/^https?:\/\/(www\.|m\.)?/i, '').replace(/[/?&]+$/, '')
}
