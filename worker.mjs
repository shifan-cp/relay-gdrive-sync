const scope='https://www.googleapis.com/auth/drive'
const scopes=[scope,scope+'.appdata']
const enc=new TextEncoder()
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b)))
const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const cookie=(value='',age=0)=>'__Host-relay='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age
function reply(data,status=200,value){
 const headers=new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
 if(value!==undefined)headers.set('Set-Cookie',value)
 if(status===303){headers.set('Location',data);return new Response(null,{status,headers})}
 return Response.json(data,{status,headers})
}
async function session(request,env,url){
 const configured=!!(env.GOOGLE_CLIENT_ID&&env.GOOGLE_CLIENT_SECRET&&env.SESSION_KEY)
 const action=url.pathname.slice(6)
 if(action==='config'&&request.method==='GET')return reply({configured})
 if(request.method!==(action==='callback'?'GET':'POST'))return reply({},405)
 if(request.method==='POST'&&request.headers.get('Origin')!==url.origin)return reply({},403)
 if(action==='logout')return reply({},200,cookie())
 if(!configured)return reply({},503)
 const key=await crypto.subtle.importKey('raw',decode(env.SESSION_KEY),'AES-GCM',false,['encrypt','decrypt'])
 const options=iv=>({name:'AES-GCM',iv,additionalData:enc.encode(url.origin)})
 async function seal(data,seconds){
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const bytes=enc.encode(JSON.stringify({...data,until:Date.now()+seconds*1000}))
  return cookie(encode(iv)+'.'+encode(await crypto.subtle.encrypt(options(iv),key,bytes)),seconds)
 }
 const redirect_uri=url.origin+'/auth/callback',client_id=env.GOOGLE_CLIENT_ID
 if(action==='login'){
  const state=crypto.randomUUID()
  const params=new URLSearchParams({state,scope:scopes.join(' '),client_id,redirect_uri,response_type:'code',access_type:'offline',prompt:'consent select_account'})
  return reply('https://accounts.google.com/o/oauth2/v2/auth?'+params,303,await seal({state},600))
 }
 let saved
 try{
  const raw=request.headers.get('Cookie').match(/(?:^|; *)__Host-relay=([^;]+)/)[1]
  const [iv,cipher]=raw.split('.').map(decode)
  saved=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(options(iv),key,cipher)))
  if(saved.until<=Date.now())throw Error()
 }catch{return action==='callback'?reply('/?login=failed',303):reply({},401)}
 const callback=action==='callback'
 const code=url.searchParams.get('code')
 if(callback){
  if(!saved.state||saved.state!==url.searchParams.get('state')||!code)return reply('/?login=failed',303)
 }else if(action!=='token'||!saved.refresh)return reply({},401)
 const grant=callback?{grant_type:'authorization_code',code,redirect_uri}:{grant_type:'refresh_token',refresh_token:saved.refresh}
 const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({...grant,client_id,client_secret:env.GOOGLE_CLIENT_SECRET})})
 const result=await response.json()
 if(!response.ok||!result.access_token){
  if(callback)return reply('/?login=failed',303,cookie())
  return result.error==='invalid_grant'?reply({},401,cookie()):reply({},503)
 }
 if(callback){
  if(!result.refresh_token||!scopes.every(s=>result.scope?.split(' ').includes(s)))return reply('/?login=failed',303,cookie())
  return reply('/',303,await seal({refresh:result.refresh_token},30*86400))
 }
 return reply({token:result.access_token,seconds:result.expires_in})
}
export default {
 async fetch(request,env){
  const url=new URL(request.url)
  if(!url.pathname.startsWith('/auth/'))return env.ASSETS.fetch(request)
  try{return await session(request,env,url)}catch{return reply({},503)}
 }
}
