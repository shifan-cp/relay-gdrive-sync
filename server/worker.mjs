import { expireStorage, enabled, openStorage, storageChunk } from './storage.mjs'
const scope='https://www.googleapis.com/auth/drive'
const scopes=[scope,scope+'.appdata']
const enc=new TextEncoder()
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b)))
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const cookie=(value='',age=0,suffix='')=>'__Host-relay'+suffix+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age
// Forward only the short-lived authorization result to the local setup tool.
// The verifier and client secret never travel through the browser.
function storageCallback(request,url){
 if(request.method!=='GET')return reply({},405)
 const state=url.searchParams.get('state')
 if(!/^storage\.[a-zA-Z0-9_-]{43}$/.test(state))return reply({},400)
 const code=url.searchParams.get('code')
 const target=new URL('http://127.0.0.1:49173/return')
 target.searchParams.set('state',state)
 if(code && code.length<4096)target.searchParams.set('code',code)
 return reply(target.href,303)
}
function reply(data,status=200,value){
 const headers=new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
 for(const item of [value].flat())if(item!==undefined)headers.append('Set-Cookie',item)
 if(status===303){headers.set('Location',data);return new Response(null,{status,headers})}
 return Response.json(data,{status,headers})
}
// Only internal binding calls can reach this object. Store identifiers, never OAuth grants.
export class RelaySessions {
 constructor(ctx){
  this.db=ctx.storage.sql
  this.db.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, owner TEXT, label TEXT, created INTEGER, seen INTEGER, expires INTEGER, revoked INTEGER DEFAULT 0)')
  this.db.exec('CREATE INDEX IF NOT EXISTS sessions_owner ON sessions(owner)')
  this.db.exec('CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires)')
 }
 async fetch(request){
  const {op,id,owner,label,target,expires}=await request.json()
  const sql=(q,...args)=>this.db.exec(q,...args)
  const now=Date.now()
  if(op==='prune'){
   sql('DELETE FROM sessions WHERE expires<=?',now)
   return reply({})
  }
  if(op==='register'){
   sql('INSERT OR IGNORE INTO sessions(id,owner,label,created,seen,expires) VALUES(?,?,?,?,?,?)',
       id,owner,label,now,now,expires)
  }
  const row=sql('SELECT * FROM sessions WHERE id=? AND expires>?',id,now).toArray()[0]
  if(!row)return reply({},404)
  if(row.revoked || (owner && row.owner!==owner))return reply({},401)
  if(op==='logout'||op==='revoke'){
   const victim=op==='logout'?id:target
   if(typeof victim!=='string'||(op==='revoke'&&victim===id))return reply({},400)
   sql('UPDATE sessions SET revoked=1 WHERE id=? AND owner=?',victim,row.owner)
   if(op==='logout')return reply({})
  }
  if(op==='list'||op==='revoke'){
   if(typeof label==='string' && label.trim())
    sql('UPDATE sessions SET label=? WHERE id=?',label.trim().slice(0,70),id)
   const sessions=sql('SELECT id,label,created,seen FROM sessions WHERE owner=? AND revoked=0 AND expires>? ORDER BY seen DESC',row.owner,now).toArray()
   return reply({sessions:sessions.map(s=>({...s,current:s.id===id}))})
  }
  if(now-row.seen>60000)sql('UPDATE sessions SET seen=? WHERE id=?',now,id)
  return reply({})
 }
}
async function mark(value){
 return encode(await crypto.subtle.digest('SHA-256',enc.encode(value)))
}
async function registry(env,data){
 const index=env.SESSIONS.get(env.SESSIONS.idFromName('relay-sessions-v1'))
 return index.fetch('https://internal/session',{method:'POST',body:JSON.stringify(data)})
}

async function session(request,env,url){
 let keyBytes
 try{keyBytes=decode(env.SESSION_KEY)}catch{}
 const configured=!!(env.GOOGLE_CLIENT_ID?.trim()&&env.GOOGLE_CLIENT_SECRET?.trim()&&keyBytes?.length===32)
 const action=url.pathname.slice(6)
 if(action==='config'&&request.method==='GET')return reply({configured})
 if(action==='storage-status'&&request.method==='GET')return reply({enabled:enabled(env)})
 if(request.method!==(['callback','android-start'].includes(action)?'GET':'POST'))return reply({},405)
 if(request.method==='POST'&&request.headers.get('Origin')!==url.origin)return reply({},403)
 const clearDrive=[cookie('',0,'-drive'),cookie('',0,'-pending')]
 if(action==='logout'&&!env.SESSIONS)return reply({},200,[cookie(),...clearDrive])
 if(action==='drive-logout')return reply({},200,clearDrive)
 if(!configured)return reply({},503)
 const key=await crypto.subtle.importKey('raw',keyBytes,'AES-GCM',false,['encrypt','decrypt'])
 const callback=action==='callback'
 const extra=action==='drive-login'||action==='drive-token'||(callback&&url.searchParams.get('state')?.startsWith('drive.'))
 const failure=extra?'/?drive=failed':'/?login=failed'
 const cookies=(request.headers.get('Cookie')||'').split(/;\s*/)
 const primary=cookies.find(c=>c.startsWith('__Host-relay='))?.slice('__Host-relay='.length)
 const options=(iv,suffix)=>({name:'AES-GCM',iv,additionalData:enc.encode(suffix?url.origin+suffix+'|'+primary:url.origin)})
 async function open(suffix){
  const prefix='__Host-relay'+suffix+'='
  const raw=cookies.find(c=>c.startsWith(prefix))?.slice(prefix.length)
  const [iv,cipher]=raw.split('.').map(decode)
  const data=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(options(iv,suffix),key,cipher)))
  if(data.until<=Date.now())throw Error()
  return data
 }
 if(extra){
  try{if(!(await open('')).refresh)throw Error()}
  catch{return callback?reply(failure,303):reply({},401)}
 }
 async function seal(data,seconds,suffix=''){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=enc.encode(JSON.stringify({...data,until:Date.now()+seconds*1000}))
  return cookie(encode(iv)+'.'+encode(await crypto.subtle.encrypt(options(iv,suffix),key,bytes)),seconds,suffix)
 }
 const redirect_uri=url.origin+'/auth/callback',client_id=env.GOOGLE_CLIENT_ID
 // Native sessions are independent of both browser cookies. The app keeps the
 // verifier locally. The browser only sees a short-lived encrypted ticket.
 const android=action==='android-start'||(callback&&url.searchParams.get('state')?.startsWith('android.'))
 async function pack(data,purpose,seconds){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=enc.encode(JSON.stringify({...data,until:Date.now()+seconds*1000}))
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(url.origin+'|android|'+purpose)},key,bytes)
  return encode(iv)+'.'+encode(cipher)
 }
 async function unpack(raw,purpose){
  const [iv,cipher]=raw.split('.').map(decode)
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:enc.encode(url.origin+'|android|'+purpose)},key,cipher)
  const value=JSON.parse(new TextDecoder().decode(plain))
  if(!(value.until>Date.now()))throw Error()
  return value
 }
 if(action==='android-start'){
  const challenge=url.searchParams.get('challenge'),role=url.searchParams.get('role')
  if(!/^[a-f0-9]{64}$/.test(challenge)||!['primary','storage'].includes(role))return reply({},400)
  const state='android.'+crypto.randomUUID()
  const params=new URLSearchParams({state,scope:role==='primary'?scopes.join(' '):scope,client_id,redirect_uri,response_type:'code',access_type:'offline',prompt:'consent select_account'})
  return reply('https://accounts.google.com/o/oauth2/v2/auth?'+params,303,
   cookie(await pack({state,challenge,role},'login',600),600,'-android'))
 }
 if(action==='android-exchange'){
  try{
   const {ticket,verifier}=await request.json()
   if(!/^[a-f0-9]{64}$/.test(verifier))return reply({},400)
   const challenge=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))),b=>b.toString(16).padStart(2,'0')).join('')
   const {refresh,role}=await unpack(ticket,'ticket:'+challenge)
   return reply({session:await pack({refresh,role},'session',30*86400),role})
  }catch{return reply({},401)}
 }
 const required=extra?[scope]:scopes
 if(action==='login'||action==='drive-login'){
  const state=(extra?'drive.':'')+crypto.randomUUID()
  const params=new URLSearchParams({state,scope:required.join(' '),client_id,redirect_uri,response_type:'code',access_type:'offline',prompt:'consent select_account'})
  return reply('https://accounts.google.com/o/oauth2/v2/auth?'+params,303,await seal({state},600,extra?'-pending':''))
 }
 const temporary=action==='storage-open'||action==='storage-chunk'
 const managing=['sessions','revoke-session','logout'].includes(action)
 const mobileSession=(temporary||managing)&&request.headers.get('X-Relay-Session')
 if(temporary&&(!enabled(env)||(!mobileSession&&!primary)))return reply({},403)
 const nativeGrant=action==='android-token'?await request.json().catch(()=>({})):null
 let sid,principal,needsRegistration=false
 if(env.SESSIONS && (temporary||managing||nativeGrant||extra||action==='token')){
  try{
   const native=mobileSession||nativeGrant?.session
   principal=native?await unpack(native,'session'):await open('')
   if(!principal.refresh || (native && principal.role!=='primary' && !nativeGrant))throw Error()
  }catch{
   if(action==='logout')return reply({},200,[cookie(),...clearDrive])
   return callback?reply(failure,303):reply({},401)
  }
  if(principal.role!=='storage'){
   sid=await mark(JSON.stringify([principal.refresh,principal.until,principal.role||'web']))
   const result=await registry(env,{op:action==='logout'?'logout':'check',id:sid})
   if(action==='logout')return reply({},200,[cookie(),...clearDrive])
   needsRegistration=result.status===404
   if(!result.ok && !needsRegistration)return callback?reply(failure,303):reply({},401)
   if(needsRegistration && (extra||action==='storage-chunk'))return reply({},401)
   if(managing && !needsRegistration){
    const body=await request.json().catch(()=>({}))
    return registry(env,{op:action==='sessions'?'list':'revoke',id:sid,label:body.label,target:body.id})
   }
  }
 }else if(managing)return reply({},503)
 const binding=temporary?'transfer:'+(mobileSession||primary):''
 if(action==='storage-chunk'){
  let ticket
  try{ticket=await unpack(request.headers.get('X-Relay-Ticket'),binding)}catch{return reply({},401)}
  return storageChunk(env,request,ticket)
 }
 let saved
 try{
  if(android)saved=await unpack(cookies.find(c=>c.startsWith('__Host-relay-android='))?.split('=').slice(1).join('='),'login')
  else if(mobileSession){
   saved=await unpack(mobileSession,'session')
   if(saved.role!=='primary')return reply({},403)
  }
  else if(action==='android-token')saved=await unpack(nativeGrant.session,'session')
  else saved=await open(extra?(callback?'-pending':'-drive'):'')
 }catch{return callback?reply(failure,303):reply({},401)}
 const code=url.searchParams.get('code')
 if(callback){
  if(!saved.state||saved.state!==url.searchParams.get('state')||!code)return reply(failure,303)
 }else if(!['token','drive-token','android-token','storage-open','sessions','revoke-session'].includes(action)||!saved.refresh)return reply({},401)
 const grant=callback?{grant_type:'authorization_code',code,redirect_uri}:{grant_type:'refresh_token',refresh_token:saved.refresh}
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...grant,client_id,client_secret:env.GOOGLE_CLIENT_SECRET})})
 const result=await response.json()
 if(!response.ok||!result.access_token){
  if(android||action==='android-token'||temporary)return reply({},result.error==='invalid_grant'?401:503)
  if(callback)return reply(failure,303,cookie('',0,extra?'-pending':''))
  return result.error==='invalid_grant'?reply({},401,cookie('',0,extra?'-drive':'')):reply({},503)
 }
 if(callback){
  if(android){
   if(!result.refresh_token||!(saved.role==='primary'?scopes:[scope]).every(s=>result.scope?.split(' ').includes(s)))return reply({},403)
   const ticket=await pack({refresh:result.refresh_token,role:saved.role},'ticket:'+saved.challenge,180)
   const link='intent://login/complete?ticket='+encodeURIComponent(ticket)+'#Intent;scheme=relaytransfer;package=io.github.shifancp.relay;end'
   return new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relay</title><main style="font:18px system-ui;padding:2rem"><h1>Relay</h1><p>Google sign-in complete. Return to Relay within three minutes.</p><a style="display:inline-block;padding:1rem;background:#104f50;color:white;border-radius:1rem" href="'+link+'">Continue in Relay</a></main>',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",'Set-Cookie':cookie('',0,'-android')}})
  }
  if(!result.refresh_token||!required.every(s=>result.scope?.split(' ').includes(s)))return reply(failure,303,cookie('',0,extra?'-pending':''))
  if(extra)return reply('/?drive=connected',303,[await seal({refresh:result.refresh_token},30*86400,'-drive'),cookie('',0,'-pending')])
  return reply('/',303,await seal({refresh:result.refresh_token},30*86400))
 }
 if(needsRegistration){
  const info=await fetch('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)',{
   redirect:'manual',headers:{Authorization:'Bearer '+result.access_token}
  })
  const identity=info.ok&&(await info.json()).user?.permissionId
  if(!identity)return reply({},503)
  const registered=await registry(env,{op:'register',id:sid,owner:await mark(identity),
   label:principal.role==='primary'?'Android':'Web browser',expires:principal.until})
  if(!registered.ok)return reply({},401)
  if(managing){
   const body=await request.json().catch(()=>({}))
   return registry(env,{op:action==='sessions'?'list':'revoke',id:sid,label:body.label,target:body.id})
  }
 }
 if(action==='storage-open')return openStorage(env,result.access_token,await request.json(),data=>pack(data,binding,21600))
 return reply({token:result.access_token,seconds:result.expires_in})
}
export default {
 async scheduled(_event,env){
  if(env.SESSIONS)await registry(env,{op:'prune'})
  await expireStorage(env)
 },
 async fetch(request,env){
  const url=new URL(request.url)
  if(url.pathname==='/auth/storage-callback')return storageCallback(request,url)
  // Keep Search Console verification on the original host and exact .html path.
  if(url.pathname==='/google4b0258acad16fc8a.html'){
   if(url.hostname!=='relay-gdrive-sync.olog2n.workers.dev')return new Response(null,{status:404})
   if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405})
   return new Response(request.method==='HEAD'?null:'google-site-verification: google4b0258acad16fc8a.html',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})
  }
  if(!url.pathname.startsWith('/auth/'))return env.ASSETS.fetch(request)
  try{return await session(request,env,url)}catch{
   if(url.pathname==='/auth/callback')return reply(url.searchParams.get('state')?.startsWith('drive.')?'/?drive=failed':'/?login=failed',303)
   return reply({},503)
  }
 }
}
