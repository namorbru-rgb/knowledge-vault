require('dotenv').config({ path: __dirname + '/../../.env' });
const Anthropic = require('@anthropic-ai/sdk');
const fs = require('fs');
const supabase = require('../supabase');
const { ownsPhotoPath } = require('../storageAccess');

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function savePhoto(id, patch) {
  // supabase-js wirft nicht, sondern liefert den Fehler zurück.
  const { error } = await supabase.from('kv_photos').update(patch).eq('id', id);
  if (error) throw new Error('Speichern fehlgeschlagen: ' + error.message);
}

async function analyzePhoto(photo) {
  console.log('Processing photo:', photo.id);
  try {
    if (!ownsPhotoPath(photo.storage_path,photo.user_id)) throw new Error('Photo owner/path mismatch');
    await savePhoto(photo.id, { status: 'processing' });

    // Download from Supabase Storage
    const { data: fileData, error: downloadError } = await supabase.storage
      .from('kv-media').download(photo.storage_path);
    if (downloadError) throw new Error(downloadError.message);

    const buffer = Buffer.from(await fileData.arrayBuffer());
    const base64 = buffer.toString('base64');
    const mimeType = photo.storage_path.match(/\.(jpg|jpeg)$/i) ? 'image/jpeg' :
      photo.storage_path.match(/\.png$/i) ? 'image/png' : 'image/jpeg';

    // Analyze with Claude Haiku
    const response = await anthropic.messages.create({
      model: 'claude-haiku-5-5',
      max_tokens: 2000,
      // Haiku 5.5 denkt sonst standardmässig mit und stellt der Antwort einen Denkblock voran.
      thinking: { type: 'disabled' },
      messages: [{
        role: 'user',
        content: [{
          type: 'image',
          source: { type: 'base64', media_type: mimeType, data: base64 }
        }, {
          type: 'text',
          text: 'Describe this image in detail. List objects detected and any visible text. Respond as JSON: {"description": "...", "objects": ["obj1", "obj2"], "ocr_text": "visible text here"}'
        }]
      }]
    });

    const content = response.content.find(block => block.type === 'text')?.text;
    if (!content) throw new Error('Keine Bildbeschreibung erhalten: ' + response.stop_reason);
    const jsonMatch = content.match(/\{.*\}/s);
    let description = '', objects = [], ocrText = '';
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      description = parsed.description || '';
      objects = parsed.objects || [];
      ocrText = parsed.ocr_text || '';
    }

    await savePhoto(photo.id, {
      description,
      objects_detected: objects,
      ocr_text: ocrText,
      status: 'done'
    });

    console.log('Photo processed:', photo.id);
  } catch (err) {
    console.error('Photo processing error:', photo.id, err.message);
    await savePhoto(photo.id, { status: 'error' }).catch(e => console.error(e.message));
  }
}

async function runWorker() {
  const { data: pendingPhotos } = await supabase
    .from('kv_photos').select('*').eq('status', 'pending').limit(5);
  if (pendingPhotos && pendingPhotos.length > 0) {
    for (const photo of pendingPhotos) {
      await analyzePhoto(photo);
    }
  }
}

async function main() {
  // Nur ein Foto-Worker läuft: Beim Start Hängengebliebenes erneut einreihen.
  const { error } = await supabase.from('kv_photos').update({ status: 'pending' }).eq('status', 'processing');
  if (error) console.error('Requeue error:', error.message);
  console.log('Photo worker started');
  for (;;) {
    await runWorker().catch(e => console.error('Worker error:', e.message));
    await new Promise(resolve => setTimeout(resolve, 20000));
  }
}
if (require.main === module) main();
module.exports = { analyzePhoto };
