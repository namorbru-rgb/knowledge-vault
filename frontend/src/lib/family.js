import { supabase as sb } from './supabase'
import { foldPages, nextPage, pagesOf } from './documents'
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
function checkFiles(files) {
  if (!files.length) throw new Error('Datei auswählen.')
  for (const file of files) if (!['application/pdf', 'image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) throw new Error(`«${file.name}» geht nicht: PDF, JPEG, PNG oder WebP bis 20 MB verwenden.`)
}
const pagePatch = (row, page) => ({
  person_id: row.person_id, title: `${row.title.slice(0, 185)} (Seite ${page})`, occurred_at: row.occurred_at,
  details: { category: row.details.category, page_of: row.id, page },
})
async function storePage(file, patch) {
  const owner = await uid(), id = crypto.randomUUID(), path = `${owner}/${id}`
  const row = await result(sb.from('fh_resources').insert({ ...patch, id, kind: 'document', owner_id: owner, storage_path: path, mime_type: file.type }).select().single())
  const { error } = await sb.storage.from('fh-vault').upload(path, file, { contentType: file.type, upsert: false })
  if (error) { await sb.from('fh_resources').delete().eq('id', id); throw new Error(error.message) }
  return row
}
async function dropPages(pages) {
  if (!pages.length) return null
  const { error } = await sb.storage.from('fh-vault').remove(pages.map(p => p.storage_path))
  if (error) throw new Error(error.message)
  return result(sb.from('fh_resources').delete().in('id', pages.map(p => p.id)))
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
  resources: async () => foldPages(await result(sb.from('fh_resources').select('*').order('occurred_at', { ascending: false }))),
  create: async patch => result(sb.from('fh_resources').insert({ ...patch, owner_id: await uid() }).select().single()),
  update: (id, patch) => result(sb.from('fh_resources').update(patch).eq('id', id).select().single()),
  grants: () => result(sb.from('fh_grants').select('*')),
  share: (id, recipient, permission) => result(sb.from('fh_grants').upsert({ resource_id: id, recipient_id: recipient, permission })),
  unshare: (id, recipient) => result(sb.from('fh_grants').delete().eq('resource_id', id).eq('recipient_id', recipient)),
  // Ein Dokument wird immer mit allen Seiten geteilt.
  shareAllPages: (row, recipient, permission) => result(sb.from('fh_grants').upsert(pagesOf(row).map(p => ({ resource_id: p.id, recipient_id: recipient, permission })))),
  unshareAllPages: (row, recipient) => result(sb.from('fh_grants').delete().in('resource_id', pagesOf(row).map(p => p.id)).eq('recipient_id', recipient)),
  doses: () => result(sb.from('fh_doses').select('*')),
  take: (id, day, slot) => result(sb.from('fh_doses').insert({ resource_id: id, day, slot })),
  untake: (id, day, slot) => result(sb.from('fh_doses').delete().eq('resource_id', id).eq('day', day).eq('slot', slot)),
  // Eine Datei oder mehrere Seiten. Scheitert eine Seite, bleibt nichts Halbes zurück.
  uploadDocument: async (files, patch) => {
    const list = [files].flat()
    checkFiles(list)
    const saved = []
    try {
      for (const [i, file] of list.entries()) saved.push(await storePage(file, i === 0 ? patch : pagePatch(saved[0], i + 1)))
    } catch (error) { await dropPages(saved).catch(() => {}); throw error }
    return saved[0]
  },
  // Weitere Seiten sind für dieselben Personen sichtbar wie das Dokument.
  addPages: async (row, files, grants) => {
    checkFiles(files)
    const saved = []
    try {
      for (const [i, file] of files.entries()) saved.push(await storePage(file, pagePatch(row, nextPage(row) + i)))
      const shared = grants.filter(g => g.resource_id === row.id)
        .flatMap(g => saved.map(page => ({ resource_id: page.id, recipient_id: g.recipient_id, permission: g.permission })))
      if (shared.length) await result(sb.from('fh_grants').upsert(shared))
    } catch (error) { await dropPages(saved).catch(() => {}); throw error }
  },
  // Macht `other` zu den nächsten Seiten von `row`. Die Dateien bleiben unverändert, separatePage macht es rückgängig.
  mergeDocuments: async (row, other, { title = row.title, grants, refs }) => {
    const pages = pagesOf(other), ids = pages.map(p => p.id), wanted = grants.filter(g => g.resource_id === row.id)
    const links = refs.filter(ref => ref.document_id === other.id && !refs.some(r => r.document_id === row.id && r.resource_id === ref.resource_id))
    if (links.length) await result(sb.from('fh_document_refs').insert(links.map(ref => ({ ...ref, document_id: row.id }))))
    const old = [...new Set(grants.filter(g => ids.includes(g.resource_id) && !wanted.some(w => w.recipient_id === g.recipient_id)).map(g => g.recipient_id))]
    if (old.length) await result(sb.from('fh_grants').delete().in('resource_id', ids).in('recipient_id', old))
    if (wanted.length) await result(sb.from('fh_grants').upsert(wanted.flatMap(g => ids.map(id => ({ resource_id: id, recipient_id: g.recipient_id, permission: g.permission })))))
    const case_id = row.details.case_id || other.details.case_id
    await family.update(row.id, { title, expires_on: row.expires_on || other.expires_on, details: { ...row.details, ...(case_id && { case_id }) } })
    // Von hinten nach vorne: bricht es ab, bleibt jede Seite sichtbar.
    const start = nextPage(row)
    for (let i = pages.length - 1; i >= 0; i--) await family.update(pages[i].id, { details: { ...pages[i].details, page_of: row.id, page: start + i } })
  },
  separatePage: page => {
    const { page_of, page: number, ...details } = page.details
    return family.update(page.id, { details })
  },
  documentFile: async (page, own) => {
    const file = await result(sb.storage.from('fh-vault').download(page.storage_path, {}, { cache: 'no-store' }))
    // Sieht jemand anderes die Vorschau, steht das wie beim Öffnen im Protokoll.
    if (!own) await result(sb.rpc('fh_record_open', { p_id: page.id }))
    return file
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
    if (row.kind === 'document') return dropPages(pagesOf(row))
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
