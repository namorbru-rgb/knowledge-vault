import { createClient } from 'npm:@supabase/supabase-js@2.117.3'
import { readLink, readShared, toEntries } from './entries.mjs'

// Zeigt im Family Hub die eigenen und die freigegebenen Termine aus KAMA-net. Nur lesen, nichts wird kopiert oder gespeichert.
// Wessen Termine das sind, steht in app_metadata.kama_calendar des angemeldeten Kontos ({ users: [], employees: [] }).
// Freigaben stehen beim mitlesenden Konto in app_metadata.kama_calendar_shared ([{ owner, private_titles }]).
// Der Dienstschlüssel ist nötig, weil Hub-Konto und KAMA-net-Konto derselben Person verschieden sind. Darum gilt:
// Ohne Verknüpfung gibt es keine Daten, und abgefragt werden ausschliesslich die verknüpften Kennungen.
const url = Deno.env.get('SUPABASE_URL')!
const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const origins = new Set(['https://namorbru-rgb.github.io', 'http://localhost:5173', 'http://127.0.0.1:5173'])
const DAY = 86_400_000

async function load(link: { users: string[]; employees: string[] }, owner: string, privateTitles: boolean) {
  const owned = [link.employees.length && `employee_id.in.(${link.employees.join(',')})`, link.users.length && `created_by.in.(${link.users.join(',')})`].filter(Boolean).join(',')
  const from = new Date(Date.now() - 62 * DAY).toISOString(), to = new Date(Date.now() + 400 * DAY).toISOString()
  const { data, error } = await service.from('app_calendar_entries').select('id,title,description,start_time,end_time,status,employee_id,is_private,entry_type')
    .or(owned).gte('start_time', from).lte('start_time', to).order('start_time').limit(1000)
  if (error) throw error
  // Selbst angelegte Termine für Mitarbeitende gehören diesen, nicht der verknüpften Person.
  const rows = data.filter(row => !row.employee_id || link.employees.includes(row.employee_id))
  const details: Array<{ entry_id: string; title: string; description: string | null }> = []
  // Ohne Freigabe werden private Titel gar nicht erst geladen.
  for (let i = 0; privateTitles && i < rows.length; i += 100) {
    const part = await service.from('app_calendar_private_details').select('entry_id,title,description').in('entry_id', rows.slice(i, i + 100).map(row => row.id))
    if (part.error) throw part.error
    details.push(...part.data)
  }
  return toEntries(rows, details, { owner, privateTitles })
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || ''
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', Vary: 'Origin', 'Access-Control-Allow-Headers': 'authorization,apikey,content-type,x-client-info', 'Access-Control-Allow-Methods': 'POST,OPTIONS' }
  if (origins.has(origin)) headers['Access-Control-Allow-Origin'] = origin
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405)
  let stage = 'session'
  try {
    const bearer = req.headers.get('authorization') || '', apikey = req.headers.get('apikey') || ''
    if (!bearer.startsWith('Bearer ') || !apikey) return reply({ error: 'Personal session required' }, 401)
    const { data: { user } } = await service.auth.getUser(bearer.slice(7))
    if (!user) return reply({ error: 'Personal session required' }, 401)
    const db = createClient(url, apikey, { global: { headers: { Authorization: bearer } }, auth: { persistSession: false, autoRefreshToken: false } })
    const [live, members] = await Promise.all([db.rpc('fh_session_active'), db.from('fh_members').select('user_id').eq('user_id', user.id).limit(1)])
    if (!live.data) return reply({ error: 'Session revoked' }, 401)
    if (!members.data?.length) return reply({ error: 'Family members only' }, 403)

    const own = readLink(user.app_metadata)
    const calendars = own ? [{ owner: user.id, link: own, privateTitles: true }] : []
    for (const share of readShared(user.app_metadata)) {
      stage = 'share'
      const link = readLink((await service.auth.admin.getUserById(share.owner)).data.user?.app_metadata)
      if (link && share.owner !== user.id) calendars.push({ ...share, link })
    }
    if (!calendars.length) return reply({ linked: false, entries: [] })

    // Nur wer in derselben Familie ist. Diese Abfrage läuft mit den Rechten der angemeldeten Person.
    stage = 'family'
    const { data: family, error } = await db.from('fh_members').select('user_id,display_name').in('user_id', calendars.map(c => c.owner))
    if (error) throw error
    stage = 'entries'
    const entries = await Promise.all(calendars.flatMap(calendar => {
      const member = family.find(m => m.user_id === calendar.owner)
      return member ? [load(calendar.link, member.display_name, calendar.privateTitles)] : []
    }))
    return reply({ linked: true, entries: entries.flat() })
  } catch {
    // Nur die Stufe, nie den Inhalt.
    console.error('family-calendar:', stage)
    return reply({ error: 'Request failed', stage }, 502)
  }
})
