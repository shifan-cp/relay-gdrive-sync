import assert from 'node:assert/strict'
import worker from './worker.mjs'
const origin='https://example.test'
const env={GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',SESSION_KEY:crypto.getRandomValues(Buffer.alloc(32)).toString('base64')}
const call=(path,cookie='',source=origin)=>worker.fetch(new Request(origin+'/auth/'+path,{method:path.startsWith('callback')?'GET':'POST',headers:{origin:source,cookie}}),env)
const first=await call('login')
const cookie=r=>r.headers.get('set-cookie').split(';')[0]
const state=new URL(first.headers.get('location')).searchParams.get('state')
assert.equal((await call('callback?code=test&state=bad',cookie(first))).headers.get('location'),'/?login=failed')
global.fetch=async()=>Response.json({scope:'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/drive.appdata',refresh_token:'mock-refresh',access_token:'mock-access',expires_in:3600})
const googleFetch=global.fetch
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
assert(!cookie(signed).includes('mock-refresh'))
assert.equal((await call('token',cookie(signed),'https://other.test')).status,403)
assert.equal((await call('token')).status,401)
assert.deepEqual(await (await call('token',cookie(signed))).json(),{token:'mock-access',seconds:3600})
assert.match((await call('logout',cookie(signed))).headers.get('set-cookie'),/Max-Age=0/)
console.log('Session tests passed')
