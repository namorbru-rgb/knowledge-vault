import { supabase as sb } from './supabase'
async function result(query) { const { data, error } = await query; if (error) throw new Error(error.message); return data }
async function uid() { const { data: { user }, error } = await sb.auth.getUser(); if (error || !user) throw new Error('Bitte erneut anmelden.'); return user.id }
async function askAi(body) {
  const { data, error } = await sb.functions.invoke('family-chat', { body })
  if (error || !data) {
    const problem = await error?.context?.json?.().catch(() => null)
    throw Object.assign(new Error('Die KI antwortet gerade nicht.'), { limit: problem?.stage === 'provider_limit', resets: problem?.resets || null })
  }
  return data
}
export const family = {
  userId: uid,
  persons: () => result(sb.from('kv_persons').select('*').in('fh_kind', ['self','child','care']).order('name')),
  // Canonical profiles with explicit caregiver authorisation.
  selectableProfiles: () => result(sb.rpc('fh_selectable_profiles')),
  carePermissions: () => result(sb.from('fh_profile_care').select('*')),
  grantCare: (personId, caregiverId) => result(sb.from('fh_profile_care').insert({
    person_id: personId, caregiver_id: caregiverId,
  })),
  revokeCare: (personId, caregiverId) => result(sb.from('fh_profile_care').delete()
    .eq('person_id', personId).eq('caregiver_id', caregiverId)),
  createForPerson: async ({ person_id, kind, title, occurred_at, intensity = null, details = {} }) => {
    const save = strength => result(sb.rpc('fh_create_for_person', {
      p_person: person_id, p_kind: kind, p_title: title,
      p_at: occurred_at, p_intensity: strength, p_details: details,
    }))
    try { return await save(intensity) } catch (error) {
      // Ohne die Migration health_care_profiles verlangt die Datenbank eine Stärke und kennt 'note' nicht.
      if (!error.message.includes('Ungültiger Gesundheitseintrag')) throw error
      if (!['symptom', 'note'].includes(kind) || intensity !== null) throw error
      if (kind === 'note') {
        const day = localDay(new Date(occurred_at))
        kind = 'symptom'
        details = { ...details, as_note: true, period: { from_date: day, to_date: day, from_time: null, to_time: null, precision: 'day', ongoing: false } }
      }
      const id = await save(0)
      try { await result(sb.from('fh_resources').update({ intensity: null }).eq('id', id).select().single()) }
      catch (failed) { await sb.from('fh_resources').delete().eq('id', id); throw failed }
      return id
    }
  },
  // Mit dem Profil verbundene Unterlagen. null, solange nichts verbunden oder die Migration nicht eingespielt ist.
  careRecords: async personId => {
    const { data, error } = await sb.rpc('fh_care_records', { p_person: personId })
    if (error && error.code !== 'PGRST202') throw new Error(error.message)
    return data || null
  },
  openCareFile: async file => {
    const { data, error } = await sb.storage.from('kama-wissen').createSignedUrl(file.path, 60)
    if (error) throw new Error('Die Datei lässt sich gerade nicht öffnen.')
    return data.signedUrl
  },
  healthChat: body => askAi(body),
  // Macht aus einem Satz oder einer Aufnahme Termine. Gespeichert wird erst danach in der App.
  calendarChat: async body => {
    const answer = await askAi({ ...body, mode: 'calendar' })
    if (!Array.isArray(answer.events)) throw new Error('Die KI antwortet gerade nicht.')
    return answer
  },
  // Eigene und freigegebene Termine aus KAMA-net, nur zum Anzeigen. Ohne Verknüpfung ist die Liste leer.
  companyCalendar: async () => {
    const { data, error } = await sb.functions.invoke('family-calendar', { body: {} })
    if (error || !Array.isArray(data?.entries)) throw new Error('KAMA-net antwortet gerade nicht.')
    return data
  },
  // Ist die KI bereit? null, wenn sich das nicht feststellen lässt.
  healthChatStatus: async () => {
    const { data } = await sb.functions.invoke('family-chat?status=1', { method: 'GET' })
    return typeof data?.ready === 'boolean' ? data : null
  },
  addPerson: async (name, kind) => {
    try { return await result(sb.from('kv_persons').insert({ user_id: await uid(), name, fh_kind: kind }).select().single()) } catch (error) {
      if (error.message.includes('kv_persons_fh_kind_check')) throw new Error('Gemeinsame Profile sind noch nicht freigeschaltet.', { cause: error })
      throw error
    }
  },
  members: () => result(sb.from('fh_members').select('*')),
  families: () => result(sb.from('fh_families').select('*')),
  createFamily: (name, displayName) => result(sb.rpc('fh_create_family', { p_name: name, p_display_name: displayName })),
  addMember: (id, userId, name, role) => result(sb.rpc('fh_add_member', { p_family: id, p_user: userId, p_name: name, p_role: role })),
  resources: () => result(sb.from('fh_resources').select('*').order('occurred_at', { ascending: false })),
  create: async patch => result(sb.from('fh_resources').insert({ ...patch, owner_id: await uid() }).select().single()),
  update: (id, patch) => result(sb.from('fh_resources').update(patch).eq('id', id).select().single()),
  grants: () => result(sb.from('fh_grants').select('*')),
  share: (id, recipient, permission) => result(sb.from('fh_grants').upsert({ resource_id: id, recipient_id: recipient, permission })),
  unshare: (id, recipient) => result(sb.from('fh_grants').delete().eq('resource_id', id).eq('recipient_id', recipient)),
  doses: () => result(sb.from('fh_doses').select('*')),
  take: (id, day, slot) => result(sb.from('fh_doses').insert({ resource_id: id, day, slot })),
  untake: (id, day, slot) => result(sb.from('fh_doses').delete().eq('resource_id', id).eq('day', day).eq('slot', slot)),
  uploadDocument: async (file, patch) => {
    if (!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) throw new Error('PDF/JPEG/PNG/WebP bis 20 MB verwenden.')
    const owner = await uid(), id = crypto.randomUUID(), path = `${owner}/${id}`
    const row = await result(sb.from('fh_resources').insert({ ...patch, id, kind: 'document', owner_id: owner, storage_path: path, mime_type: file.type }).select().single())
    const { error } = await sb.storage.from('fh-vault').upload(path, file, { contentType: file.type, upsert: false })
    if (error) { await sb.from('fh_resources').delete().eq('id', id); throw new Error(error.message) }
    return row
  },
  openDocument: async row => {
    const data = await result(sb.storage.from('fh-vault').createSignedUrl(row.storage_path, 60))
    await result(sb.rpc('fh_record_open', { p_id: row.id }))
    return data.signedUrl
  },
  extractionConfig:async()=>{const {data,error}=await sb.functions.invoke('family-api',{body:{action:'extraction-config'}});if(error)return {providers:[]};return data},
  requestExtraction: async (row,provider) => {
    const endpoint=import.meta.env.VITE_FAMILY_API_URL
    if(!endpoint){const {data,error}=await sb.functions.invoke('family-api',{body:{action:'extract',documentId:row.id,consent:true,provider}});if(error){const problem=await error.context?.json?.().catch(()=>({}));throw new Error(problem?.stage==='provider_credit'?'Der gewählte KI-Anbieter hat kein verfügbares Guthaben.':problem?.stage==='provider_http_401'?'Der hinterlegte KI-Zugang ist ungültig und muss aktualisiert werden.':'KI-Vorschlag konnte nicht erstellt werden.')}return data}
    if (!endpoint.startsWith('https://')) throw new Error('Ein sicherer Family-API-Endpunkt ist erforderlich.')
    const { data: { session } }=await sb.auth.getSession()
    if (!session) throw new Error('Bitte anmelden.')
    const response=await fetch(`${endpoint.replace(/\/$/,'')}/api/family/documents/${row.id}/extraction`, { method:'POST', headers:{ Authorization:`Bearer ${session.access_token}`, 'Content-Type':'application/json' }, body:JSON.stringify({ consent:true }) })
    if (!response.ok) throw new Error('KI-Vorschlag konnte nicht erstellt werden. Bitte Serverkonfiguration prüfen.')
    return response.json()
  },
  remove: async row => {
    if (row.kind === 'document') { const { error } = await sb.storage.from('fh-vault').remove([row.storage_path]); if (error) throw new Error(error.message) }
    return result(sb.from('fh_resources').delete().eq('id', row.id))
  },
  refs: () => result(sb.from('fh_document_refs').select('*')),
  reference: row => result(sb.from('fh_document_refs').insert(row)),
  extractions: () => result(sb.from('fh_extractions').select('*').order('created_at', { ascending: false })),
  review: (id, accept) => result(sb.rpc('fh_review_extraction', { p_id: id, p_accept: accept })),
  audit: () => result(sb.from('fh_audit').select('*').order('created_at', { ascending: false }).limit(100)),
}
export const kinds = {
  symptom: 'Beschwerde', case: 'Gesundheitsfall', visit: 'Arztbesuch', hospital: 'Hospitalisation',
  examination: 'Untersuchung', prescription: 'Rezept', medication: 'Medikament / Vitamin / Supplement', nutrition: 'Ernährung', reminder: 'Erinnerung', note: 'Zustand', contract: 'Vertrag',
}
export const symptomCatalog = ['Kopfschmerzen','Rückenschmerzen','Bauchschmerzen','Müdigkeit','Übelkeit','Schwindel','Husten','Fieber','Andere Beschwerde']
export function localDay(date = new Date()) { return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}` }
export function localDateTime(date = new Date()) { return `${localDay(date)}T${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')}` }
