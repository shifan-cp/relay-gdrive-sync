import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import worker from '../server/worker.mjs'
import {settings} from '../scripts/setup-google.mjs'
const origin='https://example.test'
const verification='/google4b0258acad16fc8a.html'
const proof=await worker.fetch(new Request('https://relay-gdrive-sync.olog2n.workers.dev'+verification),{})
assert.equal(proof.status,200)
assert.equal(await proof.text(),'google-site-verification: '+verification.slice(1))
assert.equal((await worker.fetch(new Request(origin+verification),{})).status,404)
const env={GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',SESSION_KEY:crypto.getRandomValues(Buffer.alloc(32)).toString('base64')}
const call=(path,cookie='',source=origin)=>worker.fetch(new Request(origin+'/auth/'+path,{method:path.startsWith('callback')?'GET':'POST',headers:{origin:source,cookie}}),env)
const first=await call('login')
for(const key of [undefined,'invalid!',Buffer.alloc(16).toString('base64'),env.SESSION_KEY]){
 const config=await worker.fetch(new Request(origin+'/auth/config'),{...env,SESSION_KEY:key})
 assert.deepEqual(await config.json(),{configured:key===env.SESSION_KEY})
}
// A no-referrer policy can cause form navigation POSTs to send Origin: null.
assert.match(readFileSync(new URL('../web/_headers',import.meta.url),'utf8'),/^ +Referrer-Policy: same-origin\s*$/m)
assert.equal((await call('login','','null')).status,403)
assert.equal(first.status,303)
assert.equal(new URL(first.headers.get('location')).origin,'https://accounts.google.com')
const cookie=r=>r.headers.get('set-cookie').split(';')[0]
const state=new URL(first.headers.get('location')).searchParams.get('state')
assert.equal((await call('callback?code=test&state=bad',cookie(first))).headers.get('location'),'/?login=failed')
const mockRefresh='mock-refresh'
global.fetch=async()=>Response.json({scope:'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/drive.appdata',refresh_token:mockRefresh,access_token:'mock-access',expires_in:3600})
const googleFetch=global.fetch
global.fetch=async()=>{throw Error('Google unreachable')}
assert.equal((await call('callback?code=test&state='+state,cookie(first))).headers.get('location'),'/?login=failed')
global.fetch=async()=>Response.json({scope:'https://www.googleapis.com/auth/drive',access_token:'test',refresh_token:'test'})
assert.equal((await call('callback?code=test&state='+state,cookie(first))).headers.get('location'),'/?login=failed')
global.fetch=googleFetch
const params=new URL(first.headers.get('location')).searchParams
assert.equal(params.get('redirect_uri'),origin+'/auth/callback')
assert.equal(params.get('access_type'),'offline')
assert.equal((await call('login','','https://other.test')).status,403)
const signed=await call('callback?code=test&state='+state,cookie(first))
assert.equal(signed.headers.get('location'),'/')
assert.match(signed.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Lax/)
assert(!cookie(signed).includes(mockRefresh))
assert.equal((await call('token',cookie(signed),'https://other.test')).status,403)
assert.equal((await call('token')).status,401)
assert.deepEqual(await (await call('token',cookie(signed))).json(),{token:'mock-access',seconds:3600})
assert.match((await call('logout',cookie(signed))).headers.get('set-cookie'),/Max-Age=0/)
console.log('Session tests passed')
const auxiliary=await call('drive-login',cookie(signed))
const auxParams=new URL(auxiliary.headers.get('location')).searchParams
assert.equal(auxParams.get('scope'),'https://www.googleapis.com/auth/drive')
assert.match(auxParams.get('prompt'),/select_account/)
assert.equal(auxParams.get('redirect_uri'),origin+'/auth/callback')
assert.match(cookie(auxiliary),/^__Host-relay-pending=/)
const both=(a,b)=>cookie(a)+'; '+cookie(b)
const auxSigned=await call('callback?code=extra&state='+auxParams.get('state'),both(signed,auxiliary))
assert.equal(auxSigned.headers.get('location'),'/?drive=connected')
assert.match(cookie(auxSigned),/^__Host-relay-drive=/)
assert.equal((await call('drive-token',both(signed,auxSigned))).status,200)
assert.equal((await call('token',both(signed,auxSigned))).status,200)
assert.equal((await call('drive-logout',both(signed,auxSigned))).headers.getSetCookie().length,2)
assert.equal((await call('logout',both(signed,auxSigned))).headers.getSetCookie().length,3)
console.log('Independent transfer Drive login, token renewal and disconnect passed')
const client={web:{client_id:'test.apps.googleusercontent.com',client_secret:'fake',redirect_uris:[origin+'/auth/callback']}}
assert.throws(()=>settings(client,'https://elsewhere.test',[]),/callback/)
assert.equal(Buffer.from(settings(client,origin,[]).SESSION_KEY,'base64').length,32)
assert.deepEqual(settings(client,origin,[{name:'SESSION_KEY'}]),{GOOGLE_CLIENT_ID:client.web.client_id,GOOGLE_CLIENT_SECRET:'fake'})
console.log('Google setup checks passed')
