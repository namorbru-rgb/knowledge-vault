// Wer darf mein Wissen lesen? Zwei getrennte Freigaben je Person:
// sie selbst (fh_knowledge_shares) und ihre KI-Assistenten (kv_mcp_shares).
import { supabase as sb } from './supabase'
const ASKED = 'kv.aiAsked'
async function ok(query) { const { data, error } = await query; if (error) throw new Error('Das hat nicht geklappt. Bitte nochmals versuchen.'); return data }
async function me() { const { data: { user } } = await sb.auth.getUser(); if (!user) throw new Error('Bitte erneut anmelden.'); return user.id }
async function set(table, recipient, on) {
  const owner = await me()
  await ok(on ? sb.from(table).insert({ owner_id: owner, recipient_id: recipient })
    : sb.from(table).delete().eq('owner_id', owner).eq('recipient_id', recipient))
}
export const sharing = {
  load: async () => {
    const [own, members, people, ai] = await Promise.all([me(), ok(sb.from('fh_members').select('user_id,display_name,family_id')),
      ok(sb.from('fh_knowledge_shares').select('*')), ok(sb.from('kv_mcp_shares').select('owner_id,recipient_id'))])
    const families = members.filter(m => m.user_id === own).map(m => m.family_id)
    const others = new Map(members.filter(m => m.user_id !== own && families.includes(m.family_id)).map(m => [m.user_id, m.display_name]))
    const has = (rows, owner, recipient) => rows.some(r => r.owner_id === owner && r.recipient_id === recipient)
    return [...others].map(([id, name]) => ({ id, name, sees: has(people, own, id), ai: has(ai, own, id), sharesWithMe: has(people, id, own) }))
  },
  // Wer selbst nicht mehr lesen darf, dessen Assistenten auch nicht.
  setPerson: async (id, on) => { if (!on) await set('kv_mcp_shares', id, false); await set('fh_knowledge_shares', id, on) },
  setAi: (id, on) => set('kv_mcp_shares', id, on),
  wasAsked: () => { try { return localStorage.getItem(ASKED) === '1' } catch { return true } },
  asked: () => { try { localStorage.setItem(ASKED, '1') } catch {} },
}
