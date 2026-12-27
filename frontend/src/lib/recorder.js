// Kurze Sprachaufnahme als WAV (16 kHz, eine Spur). Das geht auch in der installierten iPhone-App,
// in der die Spracherkennung des Browsers nicht zur Verfügung steht.
const RATE = 16000
export const MAX_SECONDS = 90
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder && window.OfflineAudioContext)

export function encodeWav(samples, rate = RATE) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const ascii = (at, value) => { for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i)) }
  ascii(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); ascii(8, 'WAVEfmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  ascii(36, 'data'); view.setUint32(40, samples.length * 2, true)
  samples.forEach((value, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true))
  return new Uint8Array(view.buffer)
}
function toBase64(bytes) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(binary)
}
async function toWav(blob) {
  const Context = window.AudioContext || window.webkitAudioContext
  const context = new Context()
  try {
    const source = await context.decodeAudioData(await blob.arrayBuffer())
    const offline = new OfflineAudioContext(1, Math.ceil(source.duration * RATE), RATE)
    const node = offline.createBufferSource()
    node.buffer = source; node.connect(offline.destination); node.start()
    return toBase64(encodeWav((await offline.startRendering()).getChannelData(0)))
  } finally { context.close() }
}

// Liefert { stop, cancel }; stop() gibt die Aufnahme als base64 zurück oder null, wenn sie zu kurz war.
export async function startRecording({ onLimit } = {}) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const recorder = new MediaRecorder(stream), chunks = [], started = Date.now()
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
  const ended = new Promise(resolve => { recorder.onstop = resolve })
  const timer = setTimeout(() => onLimit?.(), MAX_SECONDS * 1000)
  const finish = async () => {
    clearTimeout(timer)
    if (recorder.state !== 'inactive') recorder.stop()
    await ended
    stream.getTracks().forEach(track => track.stop())
  }
  recorder.start()
  return {
    cancel: finish,
    stop: async () => {
      const long = Date.now() - started > 500
      await finish()
      return long && chunks.length ? toWav(new Blob(chunks, { type: recorder.mimeType })) : null
    },
  }
}
