import { supabase } from './supabase'

const problems = {
  hearing: 'Ich konnte die Aufnahme nicht verstehen. Tippe oder nutze das Mikrofon deiner Tastatur.',
  silence: 'Ich habe nichts gehört. Bitte nochmals.',
  limit: 'Das waren viele Nachrichten in einer Stunde. Bitte später nochmals.',
}
async function call(body) {
  const { data, error } = await supabase.functions.invoke('family-puk', { body })
  if (error || !data) {
    const problem = await error?.context?.json?.().catch(() => null)
    throw Object.assign(new Error(problems[problem?.stage] || 'Der Hub antwortet gerade nicht. Bitte nochmals versuchen.'), { stage: problem?.stage })
  }
  return data
}
export const puk = {
  state: () => call({ op: 'state' }),
  send: message => call({ op: 'send', ...message }),
  clear: () => call({ op: 'clear' }),
}
