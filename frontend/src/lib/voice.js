// Vorlesen mit der Stimme des Geräts. Der Text verlässt dafür die App nicht.
const synth = () => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null)
export const canSpeak = () => !!synth()

// Zeichen, die vorgelesen stören würden.
export const spokenText = text => text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, 'Link').replace(/^\s*(?:[-*•]|#+)\s+/gm, '').replace(/[*_`]/g, '').trim()

// iPhones erlauben Ton nur, wenn er mit einem Tippen begonnen hat. Darum beim Senden einmal lautlos starten.
export function unlockVoice() {
  if (!canSpeak()) return
  const silent = new SpeechSynthesisUtterance(' ')
  silent.volume = 0
  synth().speak(silent)
}
export function speak(text, onEnd) {
  if (!canSpeak()) return onEnd?.()
  const utterance = new SpeechSynthesisUtterance(spokenText(text))
  utterance.lang = 'de-DE'
  const voices = synth().getVoices()
  const voice = voices.find(v => v.lang === 'de-DE') || voices.find(v => v.lang?.startsWith('de'))
  if (voice) utterance.voice = voice
  utterance.onend = utterance.onerror = () => onEnd?.()
  synth().cancel()
  synth().speak(utterance)
}
export const stopSpeaking = () => synth()?.cancel()
