import { writeFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
const me='00000000-0000-4000-8000-000000000001', self='00000000-0000-4000-8000-000000000011', care='00000000-0000-4000-8000-000000000012'
const user={ id:me,aud:'authenticated',role:'authenticated',email:'synthetic@example.invalid',app_metadata:{},user_metadata:{},created_at:new Date().toISOString() }
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt=`${b64({alg:'HS256',typ:'JWT'})}.${b64({sub:me,exp:Math.floor(Date.now()/1000)+3600,aud:'authenticated',role:'authenticated'})}.synthetic`
const day=offset=>{ const d=new Date(); d.setDate(d.getDate()+offset); d.setHours(9,0,0,0); return d.toISOString() }
const isoDay=offset=>{ const d=new Date(day(offset)); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }

async function open(page, rows, chat = null, legacy = false, limited = false, records = null) {
  let next=1
  await page.route('https://**/*', async route => {
    const request=route.request(), url=new URL(request.url()), path=url.pathname, method=request.method()
    if (!url.hostname.endsWith('.supabase.co')) return route.abort()
    let data=[]
    if (path==='/auth/v1/token') data={access_token:jwt,token_type:'bearer',expires_in:3600,refresh_token:'synthetic',user}
    else if (path==='/auth/v1/user') data=user
    else if (path==='/functions/v1/family-chat') {
      const resets='2030-01-07T00:00:00.000Z'
      if (method==='GET') return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ready:!limited,resets:limited?resets:null}),headers:{'access-control-allow-origin':'*'}})
      if (!chat) return route.fulfill({status:502,contentType:'application/json',body:JSON.stringify(limited?{stage:'provider_limit',resets}:{}),headers:{'access-control-allow-origin':'*'}})
      data=chat(request.postDataJSON())
    }
    else if (path==='/rest/v1/fh_members') data=[{family_id:'f',user_id:me,display_name:'Test A',role:'admin'}]
    else if (path==='/rest/v1/rpc/fh_selectable_profiles') data=[{id:self,profile_owner_id:me,name:'Anna',fh_kind:'self'},{id:care,profile_owner_id:me,name:'Berta',fh_kind:'care'}]
    else if (path==='/rest/v1/rpc/fh_care_records') data=records
    else if (path==='/rest/v1/rpc/fh_create_for_person') {
      const b=request.postDataJSON()
      // Stand der Datenbank vor health_care_profiles: Stärke ist Pflicht, 'note' unbekannt.
      if (legacy && (b.p_kind==='note' || (b.p_kind==='symptom' && b.p_intensity===null))) return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Ungültiger Gesundheitseintrag.'})})
      data=`new${next++}`
      rows.push({id:data,person_id:b.p_person,owner_id:me,kind:b.p_kind,title:b.p_title,occurred_at:b.p_at,intensity:b.p_intensity,details:{...b.p_details,entered_by:me},created_at:new Date().toISOString()})
    }
    else if (path==='/rest/v1/fh_resources') {
      const id=url.searchParams.get('id')?.slice(3), row=rows.find(r=>r.id===id)
      if (method==='PATCH') data=Object.assign(row,request.postDataJSON())
      else if (method==='DELETE') rows.splice(rows.indexOf(row),1)
      else data=rows
    }
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)})
  })
  await page.goto('/knowledge-vault/')
  await page.getByLabel('E-Mail',{exact:true}).fill('synthetic@example.invalid')
  await page.getByLabel('Passwort',{exact:true}).fill('synthetic-password')
  await page.getByRole('button',{name:'Anmelden',exact:true}).click()
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('link',{name:'Gesundheit'}).click()
}
const row=(id,person_id,kind,title,occurred_at,details={})=>({id,person_id,owner_id:me,kind,title,occurred_at,intensity:null,details,created_at:occurred_at})

// Künstliches Mikrofon: ein Testton des Browsers oder die Datei in HUB_TEST_MIC.
test.use({ permissions:['microphone'], launchOptions:{ executablePath:process.env.HUB_CHROMIUM, args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
  ...(process.env.HUB_TEST_MIC ? [`--use-file-for-fake-audio-capture=${process.env.HUB_TEST_MIC}%noloop`] : [])] } })

test('chat records at once, links to the open case, corrects and undoes', async ({ page }) => {
  const rows=[row('case',self,'case','Testunfall',day(-20),{body_region:'Fuss',status:'active'})], asked=[]
  await open(page,rows,body=>{
    asked.push(body)
    const entry={kind:'symptom',side:null,intensity:null,to_date:null,ongoing:true,time:null,notes:'',case_id:null}
    return asked.length===1
      ? {heard:'',reply:'Welche Seite ist es beim Rücken?',personId:self,change:[],create:[
        {...entry,title:'Spannen im Rücken',body_region:'Rücken',from_date:isoDay(-1)},
        {...entry,title:'Stechen an der Ferse',body_region:'Ferse',from_date:isoDay(0),intensity:2}]}
      : {heard:'',reply:'Ist angepasst.',personId:self,create:[],change:[{nr:1,title:'Spannen im Rücken (links)'}]}
  })
  const field=page.getByRole('textbox',{name:'Wie geht es dir?'}), log=page.getByRole('log')
  await field.fill('Seit gestern Spannen im Rücken und die Ferse sticht')
  await page.getByRole('button',{name:'Senden'}).click()
  await expect(log).toContainText('Welche Seite ist es beim Rücken?')
  const saved=()=>rows.filter(r=>r.kind==='symptom').map(r=>[r.title,r.intensity,r.details.case_id])
  expect(saved()).toEqual([['Spannen im Rücken',null,null],['Stechen an der Ferse',2,'case']])
  expect(rows[1].details.period).toMatchObject({from_date:isoDay(-1),ongoing:true})
  await log.getByRole('group',{name:'Stärke von Spannen im Rücken'}).getByRole('button',{name:'Stark'}).click()
  await field.fill('Links')
  await page.getByRole('button',{name:'Senden'}).click()
  await expect(log).toContainText('Spannen im Rücken (links)')
  expect(asked[1].entries).toEqual([{nr:1,title:'Spannen im Rücken',person:'Anna'},{nr:2,title:'Stechen an der Ferse',person:'Anna'}])
  expect(asked[1].messages).toHaveLength(3)
  expect(saved()[0]).toEqual(['Spannen im Rücken (links)',8,null])
  await page.screenshot({path:'test-results/health-chat.png'})
  await log.getByRole('button',{name:'Stechen an der Ferse rückgängig machen'}).click()
  await expect(log).not.toContainText('Stechen an der Ferse')
  expect(rows).toHaveLength(2)
})

test('without the chat service sentences are still understood and saved', async ({ page }) => {
  const rows=[]
  await open(page,rows)
  await page.getByRole('textbox',{name:'Wie geht es dir?'}).fill('Berta hat seit gestern Husten')
  await page.getByRole('button',{name:'Senden'}).click()
  await expect(page.getByRole('status')).toContainText('Die KI antwortet gerade nicht')
  await expect(page.getByRole('region',{name:'So geht es Berta'})).toContainText('Husten')
  expect(rows.map(r=>[r.person_id,r.title])).toEqual([[care,'Husten']])
})

test('works before the database migration, without inventing a strength', async ({ page }) => {
  const rows=[], field=page.getByRole('textbox',{name:'Wie geht es dir?'}), log=page.getByRole('log')
  await open(page,rows,null,true)
  await field.fill('Seit gestern Kribbeln an der Lippe')
  await page.getByRole('button',{name:'Senden'}).click()
  await expect(log).toContainText('✓ Kribbeln an der Lippe')
  expect(rows.map(r=>[r.title,r.intensity])).toEqual([['Kribbeln an der Lippe',null]])
  await field.fill('Alles wie immer')
  await page.getByRole('button',{name:'Senden'}).click()
  await expect(log).toContainText('als Notiz gespeichert')
  await expect(log).toContainText('✓ Alles wie immer')
  await expect(field).toHaveValue('')
  expect(rows[1]).toMatchObject({kind:'symptom',intensity:null,details:{as_note:true,period:{ongoing:false}}})
})

test('corrects the side of an open case without the AI service and says why it is quiet', async ({ page }) => {
  const rows=[row('case',self,'case','Handbruch',day(-20),{body_region:'Hand',side:'rechts',status:'active'}),
    row('v1',self,'visit','Kontrolle',day(9),{case_id:'case',body_region:'Hand'})]
  await open(page,rows,null,true,true)
  const log=page.getByRole('log'), state=page.getByRole('region',{name:'So geht es dir'})
  await expect(page.getByRole('status')).toContainText('ihr Guthaben ist aufgebraucht. Ab Montag')
  await expect(state.getByRole('button',{name:'Hand rechts'})).toBeVisible()
  await page.getByRole('button',{name:'Sprechen'}).click()
  const field=page.getByRole('textbox',{name:'Wie geht es dir?'})
  await expect(field).toBeFocused()
  await field.fill('da gibt’s ein Problem ich hab die linke Hand gebrochen, nicht die rechte')
  await page.getByRole('button',{name:'Senden'}).click()
  await expect(log).toContainText('Berichtigt: Handbruch ist links. Auch bei einem verbundenen Eintrag.')
  await expect(state.getByRole('button',{name:'Hand links'})).toBeVisible()
  expect(rows.map(r=>r.details.side)).toEqual(['links','links'])
  await page.screenshot({path:'test-results/health-correction.png'})
  await log.getByRole('button',{name:'Rückgängig'}).click()
  await expect(state.getByRole('button',{name:'Hand rechts'})).toBeVisible()
  expect(rows).toHaveLength(2)
})

test('the AI service corrects an open case instead of adding a new one', async ({ page }) => {
  const rows=[row('case',self,'case','Handbruch',day(-20),{body_region:'Hand',status:'active'})]
  await open(page,rows,()=>({heard:'',reply:'Ist berichtigt.',personId:self,create:[],change:[{case_id:'case',side:'links',notes:'Beim Sport.'}]}))
  await page.getByRole('textbox',{name:'Wie geht es dir?'}).fill('Es ist die linke Hand')
  await page.getByRole('button',{name:'Senden'}).click()
  await expect(page.getByRole('log')).toContainText('Ist berichtigt.')
  expect(rows).toHaveLength(1)
  expect(rows[0].details).toMatchObject({side:'links',notes:'Beim Sport.',status:'active'})
})

test('one tap records a common complaint', async ({ page }) => {
  const rows=[]
  await open(page,rows)
  await page.getByRole('button',{name:'Kopfschmerzen',exact:true}).click()
  await expect(page.getByRole('log')).toContainText('Ist eingetragen.')
  expect(rows[0]).toMatchObject({title:'Kopfschmerzen',person_id:self,details:{body_region:'Kopf'}})
})

test('overview of a cared-for person: state, tasks, what belongs together, history', async ({ page }) => {
  const rows=[
    row('case',care,'case','Testfall Hüfte',day(-40),{body_region:'Hüfte',status:'active',notes:'Erfundene Notiz.'}),
    row('v1',care,'visit','Erstes Gespräch',day(-39),{case_id:'case',notes:'Warum: erfundener Grund.'}),
    row('v2',care,'visit','Kontrolle',day(9),{case_id:'case'}),
    row('s1',care,'symptom','Schmerzen im Knie (links)',day(-3),{body_region:'Knie',side:'links',period:{from_date:isoDay(-3),to_date:null,precision:'day',ongoing:true}}),
    row('n1',care,'note','Ruhige Nacht',day(-1)),
    row('m1',care,'medication','Testmittel',day(-5),{dosage:'1 Tablette',slots:['08:00']}),
    row('t1',care,'reminder','Formular abschicken',day(-2),{todo:true,all_day:true}),
  ]
  await open(page,rows)
  await page.getByRole('region',{name:'Für wen?'}).getByRole('button',{name:'Berta'}).click()
  const state=page.getByRole('region',{name:'So geht es Berta'})
  await expect(state).toContainText('Letzter Eintrag gestern')
  await expect(state).toContainText('Ruhige Nacht')
  await expect(state.getByRole('button',{name:'Knie links'})).toBeVisible()
  const upcoming=page.getByRole('region',{name:'Was steht an?'})
  await expect(upcoming).toContainText('in 9 Tagen')
  await page.screenshot({path:'test-results/health-overview.png',fullPage:true})
  await upcoming.getByRole('checkbox',{name:/Formular abschicken/}).click()
  await expect(upcoming).not.toContainText('Formular abschicken')
  expect(rows.find(r=>r.id==='t1').details.done).toBe(true)
  await page.getByText('Medikamente verwalten').click()
  const managed=page.locator('details',{has:page.getByText('Medikamente verwalten')})
  await managed.getByRole('button',{name:/Testmittel/}).click()
  page.once('dialog',dialog=>dialog.accept())
  await managed.getByRole('button',{name:'Löschen'}).click()
  await expect(managed).toHaveCount(0)
  const cases=page.getByRole('region',{name:'Was gehört zusammen?'})
  await cases.getByRole('button',{name:/Testfall Hüfte/}).click()
  await expect(cases).toContainText('Erstes Gespräch')
  await state.getByRole('button',{name:'Schmerzen im Knie (links) ist vorbei'}).click()
  await expect(state.getByRole('button',{name:'Knie links'})).toHaveCount(0)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
})

test('a voice message reaches the chat service as WAV and is saved', async ({ page }) => {
  const rows=[], asked=[]
  await open(page,rows,body=>{ asked.push(body); return {heard:'Seit heute Husten',reply:'Gute Besserung.',personId:self,change:[],
    create:[{kind:'symptom',title:'Husten',body_region:null,side:null,intensity:null,from_date:isoDay(0),to_date:null,ongoing:true,time:null,notes:'',case_id:null}]} })
  await page.getByRole('button',{name:'Sprechen'}).click()
  await expect(page.getByText('Ich höre zu.')).toBeVisible()
  await page.waitForTimeout(Number(process.env.HUB_TEST_MS)||1200)
  await page.getByRole('button',{name:'Fertig'}).click()
  await expect(page.getByRole('log')).toContainText('Seit heute Husten')
  const wav=Buffer.from(asked[0].audio,'base64')
  expect(wav.subarray(0,4).toString()).toBe('RIFF')
  expect(wav.readUInt32LE(24)).toBe(16000)
  expect(wav.length).toBeGreaterThan(16000)
  expect(wav.subarray(44).some(byte=>byte!==0)).toBe(true)
  if (process.env.HUB_TEST_OUT) await writeFile(process.env.HUB_TEST_OUT,wav)
  expect(rows.map(r=>r.title)).toEqual(['Husten'])
})

test('linked records of a care profile appear by themselves, dated and read-only', async ({ page }) => {
  const records={ summary:{text:'Erfundene Zusammenfassung.',updated_at:day(-45)},
    entries:[{id:'med_events:1',kind:'examination',title:'Erfundenes Röntgen',notes:'Alles unauffällig.',body_region:null,occurred_at:day(-2),uncertain:false,created_at:day(-1)}],
    labs:[{name:'Testwert',value:'5',unit:'mg/l',status:'H',reference:'0–4',at:day(-3),checked:true},{name:'Fotowert',value:'7',unit:'%',at:day(-200),checked:false}],
    medications:[{name:'Testmittel',dosage:'1 Tablette',active:true,recorded_at:day(-90)}],
    files:[{path:'private/test/Bericht_Test.pdf',name:'Bericht_Test.pdf',added_at:day(-5)}] }
  await open(page,[],null,false,false,records)
  await expect(page.getByRole('region',{name:'Unterlagen'})).toHaveCount(0)
  await page.getByRole('button',{name:'Berta',exact:true}).click()
  const box=page.getByRole('region',{name:'Unterlagen'}), history=page.getByRole('region',{name:'Was war wann?'})
  await expect(box).toContainText('Erfundene Zusammenfassung.')
  await expect(box.getByText('kann überholt sein').first()).toBeVisible()
  await box.getByText('Laborwerte').click()
  await expect(box).toContainText('Testwert: 5 mg/l (hoch)')
  await box.getByText('Medikamente laut Akte').click()
  await expect(box).toContainText('kein aktueller Medikamentenplan')
  await box.getByText('Dateien').click()
  await expect(box.getByRole('button',{name:/Bericht Test/})).toBeVisible()
  await page.screenshot({path:'test-results/health-records.png',fullPage:true})
  await history.getByRole('button',{name:/Erfundenes Röntgen/}).click()
  await expect(history).toContainText('Quelle: Unterlagen in Supabase')
  await expect(history.getByRole('button',{name:/Löschen|Änderung speichern/})).toHaveCount(0)
  records.entries.push({...records.entries[0],id:'med_events:2',title:'Neu dazugekommen'})
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await expect(history).toContainText('Neu dazugekommen')
})
