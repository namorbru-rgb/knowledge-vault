// Direkte Supabase-Aufrufe mit dem authentifizierten Client des Nutzers.
// Wir verwenden bewusst NICHT den service_role-Schlüssel im Browser – RLS
// stellt sicher, dass jeder Nutzer nur seine eigenen Daten sieht.
import { supabase as sb } from './supabase'

let _userId = null

export function setAuthToken(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1]))
    _userId = payload.sub
  } catch (e) {
    _userId = null
  }
}

function uid() { return _userId }

export const api = {
  addVideo: async (url, title, personId) => {
    const { data, error } = await sb.from('kv_videos').insert({ url, title: title||url, user_id: uid(), person_id: personId || null, transcript_status: 'pending', created_at: new Date().toISOString() }).select().single()
    if (error) throw new Error(error.message)
    return data
  },
  updateVideo: async (id, patch) => {
    const allowed = {}
    if ('title'       in patch) allowed.title = patch.title
    if ('notes'       in patch) allowed.notes = patch.notes
    if ('category_id' in patch) allowed.category_id = patch.category_id
    if ('person_id'   in patch) allowed.person_id = patch.person_id
    const { data, error } = await sb.from('kv_videos').update(allowed).eq('id', id).eq('user_id', uid()).select().single()
    if (error) throw new Error(error.message)
    return data
  },
  deleteVideo: async (id) => {
    const { error } = await sb.from('kv_videos').delete().eq('id', id).eq('user_id', uid())
    if (error) throw new Error(error.message)
    return {}
  },

  addLink: async (url, title, personId) => {
    const { data, error } = await sb.from('kv_links').insert({ url, title: title||url, user_id: uid(), person_id: personId || null, created_at: new Date().toISOString() }).select().single()
    if (error) throw new Error(error.message)
    return data
  },
  updateLink: async (id, patch) => {
    const allowed = {}
    if ('title' in patch) allowed.title = patch.title
    if ('notes' in patch) allowed.notes = patch.notes
    if ('category_id' in patch) allowed.category_id = patch.category_id
    if ('person_id' in patch) allowed.person_id = patch.person_id
    const { data, error } = await sb.from('kv_links').update(allowed).eq('id', id).eq('user_id', uid()).select().single()
    if (error) throw new Error(error.message)
    return data
  },
  deleteLink: async (id) => {
    const { error } = await sb.from('kv_links').delete().eq('id', id).eq('user_id', uid())
    if (error) throw new Error(error.message)
    return {}
  },

  uploadPhoto: async (formData, personId) => {
    const file = formData.get('photo')
    if (!file) throw new Error('Keine Datei')
    const safeName = file.name.replace(/[^\w.\-]+/g, '_')
    const path = `${uid()}/${crypto.randomUUID()}_${safeName}`
    const { error: upErr } = await sb.storage.from('kv-media').upload(path, file, { contentType: file.type, upsert: false })
    if (upErr) throw new Error(upErr.message)
    const { data, error } = await sb.from('kv_photos').insert({
      storage_path: path,
      filename: file.name,
      user_id: uid(),
      person_id: personId || null,
      created_at: new Date().toISOString(),
    }).select().single()
    if (error) { await sb.storage.from('kv-media').remove([path]); throw new Error(error.message) }
    const { data: url, error: signError } = await sb.storage.from('kv-media').createSignedUrl(path, 300)
    if (signError) throw new Error(signError.message)
    return { ...data, signed_url: url.signedUrl }
  },
  deletePhoto: async (id) => {
    const { data: p } = await sb.from('kv_photos').select('storage_path').eq('id', id).eq('user_id', uid()).single()
    if (p?.storage_path) await sb.storage.from('kv-media').remove([p.storage_path])
    const { error } = await sb.from('kv_photos').delete().eq('id', id).eq('user_id', uid())
    if (error) throw new Error(error.message)
    return {}
  },

  addNote: async (content, refs, personId) => {
    const { data, error } = await sb.from('kv_notes').insert({ content, ...refs, user_id: uid(), person_id: personId || null, created_at: new Date().toISOString() }).select().single()
    if (error) throw new Error(error.message)
    return data
  },
  deleteNote: async (id) => {
    const { error } = await sb.from('kv_notes').delete().eq('id', id).eq('user_id', uid())
    if (error) throw new Error(error.message)
    return {}
  },
}
