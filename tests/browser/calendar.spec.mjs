import { test, expect } from '@playwright/test'
const uid='00000000-0000-4000-8000-000000000001', other='00000000-0000-4000-8000-000000000002', pid='00000000-0000-4000-8000-000000000011'
const user={ id:uid,aud:'authenticated',role:'authenticated',email:'synthetic@example.invalid',app_metadata:{},user_metadata:{},created_at:new Date().toISOString() }
const b64=value=>Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt=`${b64({alg:'HS256',typ:'JWT'})}.${b64({sub:uid,exp:Math.floor(Date.now()/1000)+3600,aud:'authenticated',role:'authenticated'})}.synthetic`

test('family member adds a shared appointment in the calendar', async ({ page }) => {
  const rows=[], shares=[]
  await page.route('https://**/*', async route => {
    const url=new URL(route.request().url()), path=url.pathname, method=route.request().method()
    if (!url.hostname.endsWith('.supabase.co')) return route.abort()
    let data=[]
    if (path==='/auth/v1/token') data={access_token:jwt,token_type:'bearer',expires_in:3600,refresh_token:'synthetic',user}
    else if (path==='/auth/v1/user') data=user
    else if (path==='/rest/v1/fh_members') data=[{family_id:'f',user_id:uid,display_name:'Test A',role:'admin'},{family_id:'f',user_id:other,display_name:'Test B',role:'member'}]
    else if (path==='/rest/v1/rpc/fh_selectable_profiles') data=[{id:pid,profile_owner_id:uid,name:'Test A',fh_kind:'self'}]
    else if (path==='/rest/v1/rpc/fh_create_for_person') {
      const body=route.request().postDataJSON()
      rows.push({id:'r1',person_id:body.p_person,owner_id:uid,kind:body.p_kind,title:body.p_title,occurred_at:body.p_at,details:body.p_details})
      data='r1'
    }
    else if (path==='/rest/v1/fh_grants' && method==='POST') shares.push(route.request().postDataJSON())
    else if (path==='/rest/v1/fh_resources') data=rows
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)})
  })
  await page.goto('/knowledge-vault/')
  await page.getByLabel('E-Mail',{exact:true}).fill('synthetic@example.invalid')
  await page.getByLabel('Passwort',{exact:true}).fill('synthetic-password')
  await page.getByRole('button',{name:'Anmelden',exact:true}).click()
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('link',{name:'Kalender'}).click()
  await expect(page.getByRole('heading',{name:'Kalender',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Nächster Monat'}).click()
  await page.getByRole('button',{name:/ 15\. /}).first().click()
  await page.getByRole('button',{name:'Termin hinzufügen'}).click()
  await page.getByLabel('Was?').fill('Elternabend')
  await page.getByLabel('Ort (optional)').fill('Schulhaus Muster')
  await page.getByLabel('Beginn (optional)').fill('19:30')
  await page.getByLabel('Ende (optional)').fill('21:00')
  await page.getByLabel('Für die ganze Familie sichtbar').check()
  await page.getByRole('button',{name:'Termin speichern'}).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Elternabend',{exact:true})).toBeVisible()
  await expect(page.getByText('19:30',{exact:true})).toBeVisible()
  await expect(page.getByText('Schulhaus Muster')).toBeVisible()
  expect(rows[0].kind).toBe('reminder')
  expect(rows[0].details).toMatchObject({all_day:false,place:'Schulhaus Muster',end_time:'21:00'})
  expect(shares).toEqual([{resource_id:'r1',recipient_id:other,permission:'read'}])
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
  await page.screenshot({path:'test-results/mobile-calendar.png',fullPage:true,animations:'disabled'})
})
