const scope='https://www.googleapis.com/auth/drive'
const scopes=[scope,scope+'.appdata']
const enc=new TextEncoder()
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b)))
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const cookie=(value='',age=0,suffix='')=>'__Host-relay'+suffix+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age
function reply(data,status=200,value){
 const headers=new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
 for(const item of [value].flat())if(item!==undefined)headers.append('Set-Cookie',item)
 if(status===303){headers.set('Location',data);return new Response(null,{status,headers})}
 return Response.json(data,{status,headers})
}
async function session(request,env,url){
 let keyBytes
 try{keyBytes=decode(env.SESSION_KEY)}catch{}
 const configured=!!(env.GOOGLE_CLIENT_ID?.trim()&&env.GOOGLE_CLIENT_SECRET?.trim()&&keyBytes?.length===32)
 const action=url.pathname.slice(6)
 if(action==='config'&&request.method==='GET')return reply({configured})
 if(request.method!==(action==='callback'?'GET':'POST'))return reply({},405)
 if(request.method==='POST'&&request.headers.get('Origin')!==url.origin)return reply({},403)
 const clearDrive=[cookie('',0,'-drive'),cookie('',0,'-pending')]
 if(action==='logout')return reply({},200,[cookie(),...clearDrive])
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
 const required=extra?[scope]:scopes
 if(action==='login'||action==='drive-login'){
  const state=(extra?'drive.':'')+crypto.randomUUID()
  const params=new URLSearchParams({state,scope:required.join(' '),client_id,redirect_uri,response_type:'code',access_type:'offline',prompt:'consent select_account'})
  return reply('https://accounts.google.com/o/oauth2/v2/auth?'+params,303,await seal({state},600,extra?'-pending':''))
 }
 let saved
 try{
  saved=await open(extra?(callback?'-pending':'-drive'):'')
 }catch{return callback?reply(failure,303):reply({},401)}
 const code=url.searchParams.get('code')
 if(callback){
  if(!saved.state||saved.state!==url.searchParams.get('state')||!code)return reply(failure,303)
 }else if(!['token','drive-token'].includes(action)||!saved.refresh)return reply({},401)
 const grant=callback?{grant_type:'authorization_code',code,redirect_uri}:{grant_type:'refresh_token',refresh_token:saved.refresh}
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...grant,client_id,client_secret:env.GOOGLE_CLIENT_SECRET})})
 const result=await response.json()
 if(!response.ok||!result.access_token){
  if(callback)return reply(failure,303,cookie('',0,extra?'-pending':''))
  return result.error==='invalid_grant'?reply({},401,cookie('',0,extra?'-drive':'')):reply({},503)
 }
 if(callback){
  if(!result.refresh_token||!required.every(s=>result.scope?.split(' ').includes(s)))return reply(failure,303,cookie('',0,extra?'-pending':''))
  if(extra)return reply('/?drive=connected',303,[await seal({refresh:result.refresh_token},30*86400,'-drive'),cookie('',0,'-pending')])
  return reply('/',303,await seal({refresh:result.refresh_token},30*86400))
 }
 return reply({token:result.access_token,seconds:result.expires_in})
}
export default {
 async fetch(request,env){
  const url=new URL(request.url)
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
