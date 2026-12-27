// Übersetzt den technischen Stand der Transkription in eine ehrliche Auskunft.
const reasons = [
  [/no_spoken_transcript|no_audio_stream/i, 'Kein Transkript möglich: In diesem Video wird nicht gesprochen.'],
  [/source_is_article/i, 'Kein Transkript möglich: Der Link führt zu einem Artikel, nicht zu einem Video.'],
  [/authentication_required|source_access_denied/i, 'Kein Transkript: Der Anbieter gibt das Video nur nach einer Anmeldung heraus.'],
  [/unsupported_source_url|unsupported url|Unsupported external video host/i, 'Kein Transkript: Dieser Link führt nicht direkt zu einem Video.'],
  [/downloader_failed|cannot parse data/i, 'Kein Transkript: Das Video konnte beim Anbieter nicht geladen werden.'],
]
export function transcriptMessage(video) {
  if (video.transcript_status === 'done') return ''
  if (video.transcript_error) return reasons.find(([pattern]) => pattern.test(video.transcript_error))?.[1] || 'Kein Transkript: Die Verarbeitung ist fehlgeschlagen.'
  return video.transcript_status === 'processing' ? 'Transkript ist in Verarbeitung.' : 'Noch kein Transkript. Das Video wartet auf die Verarbeitung.'
}
export const transcriptLabel = status => ({ done: 'Transkribiert', processing: 'In Verarbeitung' })[status] || 'Ohne Transkript'
