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

// Das iPhone merkt sich die Freigabe des Mikrofons für Apps auf dem Home-Bildschirm nicht: Rund eine Minute nach dem
// Schliessen des Mikrofons fragt es wieder. Darum bleibt es nach der ersten Aufnahme stumm offen (stumm heisst: es
// kommt kein Ton an) und wird nach einer Viertelstunde ohne Aufnahme geschlossen.
const KEEP = 15 * 60_000, GRACE = 45_000
let mic = null, idle = 0, recordings = 0
const usable = () => !!mic && mic.getAudioTracks().some(track => track.readyState === 'live' && !track.muted)
const listen = on => mic?.getAudioTracks().forEach(track => { track.enabled = on })
export function closeMic() {
  clearTimeout(idle)
  mic?.getTracks().forEach(track => track.stop())
  mic = null
}
const rest = () => { listen(false); clearTimeout(idle); idle = setTimeout(closeMic, KEEP) }
async function openMic() {
  clearTimeout(idle)
  if (!usable()) { closeMic(); mic = await navigator.mediaDevices.getUserMedia({ audio: true }) }
  return mic
}
// Bei offenem Mikrofon spielt das iPhone Ton nur leise ab. Fürs Vorlesen wird es kurz geschlossen und danach, solange
// die Freigabe noch gilt, wieder geöffnet. Liefert die Funktion zum Wiederöffnen.
export function pauseMic() {
  if (!mic || recordings) return () => {}
  closeMic()
  const paused = Date.now()
  return () => {
    if (mic || recordings || document.hidden || Date.now() - paused > GRACE) return
    navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
      if (mic || recordings) return stream.getTracks().forEach(track => track.stop())
      mic = stream; rest()
    }).catch(() => {})
  }
}

// Liefert { stop, cancel }; stop() gibt die Aufnahme als base64 zurück oder null, wenn sie zu kurz war.
export async function startRecording({ onLimit } = {}) {
  recordings++
  let recorder
  try {
    recorder = new MediaRecorder(await openMic())
  } catch (error) { recordings--; if (mic) rest(); throw error }
  const chunks = [], started = Date.now()
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
  const ended = new Promise(resolve => { recorder.onstop = resolve })
  const timer = setTimeout(() => onLimit?.(), MAX_SECONDS * 1000)
  let done = false
  const finish = async () => {
    clearTimeout(timer)
    if (recorder.state !== 'inactive') recorder.stop()
    await ended
    if (!done) { done = true; if (!--recordings) rest() }
  }
  listen(true)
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
