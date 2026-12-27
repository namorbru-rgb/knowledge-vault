require('dotenv').config({ path: __dirname + '/../../.env' });
const axios = require('axios');
const OpenAI = require('openai');
const supabase = require('../supabase');
const { extractPage, isLoginPage } = require('./pageText');

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

async function scrapeUrl(url) {
  let response;
  try {
    response = await axios.get(url, {
      timeout: 15000,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KnowledgeVault/1.0)', 'Accept-Language': 'de-CH,de;q=0.9,en;q=0.7' },
      maxRedirects: 5
    });
  } catch (err) {
    throw new Error('Seite nicht abrufbar: ' + err.message);
  }
  const page = await extractPage(response.data);
  if (isLoginPage(response.request?.res?.responseUrl || url, page.title)) throw new Error('Seite verlangt eine Anmeldung');
  if (!page.title && !page.description && !page.mainText) throw new Error('Seite ohne lesbaren Inhalt');
  return page;
}

async function saveLink(id, patch) {
  // supabase-js wirft nicht, sondern liefert den Fehler zurück.
  const { error } = await supabase.from('kv_links').update(patch).eq('id', id);
  if (error) throw new Error('Speichern fehlgeschlagen: ' + error.message);
}

async function summarizeContent(title, text) {
  // Ohne Haupttext gibt es nichts zusammenzufassen.
  if (!text) return { summary: '', tags: [] };
  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [{
        role: 'user',
        content: `Summarize this web page in 2-3 sentences and extract 5 relevant tags.\n\nTitle: ${title}\n\nContent: ${text.slice(0, 3000)}\n\nRespond as JSON: {"summary": "...", "tags": ["tag1", "tag2"]}`
      }],
      max_tokens: 300
    });
    const content = response.choices[0].message.content;
    const jsonMatch = content.match(/\{.*\}/s);
    if (jsonMatch) return JSON.parse(jsonMatch[0]);
  } catch (err) {
    console.error('Summary error:', err.message);
  }
  return { summary: text.slice(0, 200), tags: [] };
}

async function processLink(link) {
  console.log('Processing link:', link.id, link.url);
  try {
    await saveLink(link.id, { status: 'processing' });
    const { title, description, mainText } = await scrapeUrl(link.url);
    const { summary, tags } = await summarizeContent(title, mainText || description);
    await saveLink(link.id, {
      title: title || link.title,
      description,
      main_text: mainText.slice(0, 10000),
      summary,
      tags,
      status: 'done'
    });
    console.log('Link processed:', link.id, title);
  } catch (err) {
    console.error('Link processing error:', link.id, err.message);
    await saveLink(link.id, { status: 'error' }).catch(e => console.error(e.message));
  }
}

async function runWorker() {
  const { data: pendingLinks } = await supabase
    .from('kv_links').select('*').eq('status', 'pending').limit(5);
  if (pendingLinks && pendingLinks.length > 0) {
    for (const link of pendingLinks) {
      await processLink(link);
    }
  }
}

async function main() {
  // Nur ein Link-Worker läuft: Beim Start Hängengebliebenes erneut einreihen.
  const { error } = await supabase.from('kv_links').update({ status: 'pending' }).eq('status', 'processing');
  if (error) console.error('Requeue error:', error.message);
  console.log('Link worker started');
  for (;;) {
    await runWorker().catch(e => console.error('Worker error:', e.message));
    await new Promise(resolve => setTimeout(resolve, 15000));
  }
}
if (require.main === module) main();
module.exports = { processLink };
