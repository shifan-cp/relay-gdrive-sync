import assert from 'node:assert/strict'
import worker from '../server/worker.mjs'

const base='https://relay.example'
const env={SESSION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
  GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'fake',STORAGE_CLIENT_ID:'dedicated',
  STORAGE_CLIENT_SECRET:'fake',STORAGE_REFRESH_TOKEN:'refresh',STORAGE_ENABLED:'true'}
const call=(path,cookie='',body=null,headers={})=>worker.fetch(new Request(base+'/auth/'+path,{
  method:/^(callback|android-start)/.test(path)?'GET':'POST',headers:{origin:base,cookie,...headers},body
}),env)
const batch=crypto.randomUUID(),part=crypto.randomUUID()
const payload=JSON.stringify({operation:'write',batch,part,size:4})
const scope='https://www.googleapis.com/auth/drive'
let stored, rejectUpload=false, redirectRenewal=true, sessionUrl='https://www.googleapis.com/upload/drive/v3/files?upload_id=opaque'
globalThis.fetch=async (url,options={})=>{
  const u=new URL(url),auth=options.headers?.Authorization
  if(u.hostname==='oauth2.googleapis.com') {
    if(options.body.get('client_id')==='dedicated'){
      assert.equal(options.redirect,'manual')
      if(redirectRenewal)return Response.redirect('https://example.invalid/',307)
      return Response.json({access_token:'server',expires_in:3600})
    }
    const account=options.body.get('code')||options.body.get('refresh_token')
    return Response.json({refresh_token:account,access_token:account,scope:scope+' '+scope+'.appdata'})
  }
  if(u.pathname.endsWith('/about'))return Response.json({user:{permissionId:auth.slice(7)}})
  if(u.pathname.endsWith('/proof')){
    assert.equal(auth,'Bearer ownerA')
    return Response.json({spaces:['appDataFolder'],appProperties:proof})
  }
  assert.equal(auth,'Bearer server')
  if(url===sessionUrl) {
    if(options.headers['Content-Range']==='bytes */4')return new Response(null,{status:308,headers:{Range:'bytes=0-1'}})
    assert.equal(await new Response(options.body).text(),'file')
    return Response.json({id:'item',size:'4',sha256Checksum:'abc',owners:['private']})
  }
  if(u.pathname.startsWith('/upload/')){
    if(rejectUpload)return Response.json({error:{message:'private',errors:[{reason:'storageQuotaExceeded'}]}},{status:403})
    stored=JSON.parse(options.body)
    return new Response(null,{headers:{Location:sessionUrl}})
  }
  if(u.pathname.endsWith('/item')){
    if(u.searchParams.get('alt')==='media')return new Response('file',{status:206,headers:{'X-Private':'hidden'}})
    if(options.method==='PATCH'){
      assert.deepEqual(JSON.parse(options.body),{trashed:true})
      cleanups++
      return Response.json({trashed:true})
    }
    return Response.json({...stored,ownedByMe:true,size:'4',sha256Checksum:'abc'})
  }
  if(u.searchParams.get('q').includes('relay-temp-folder'))return Response.json({files:[{id:'rootFolder',shared:false,ownedByMe:true}]})
  return Response.json({files:[]})
}
async function login(code){
  const first=await call('login')
  const state=new URL(first.headers.get('location')).searchParams.get('state')
  const result=await call('callback?state='+state+'&code='+code,first.headers.get('set-cookie').split(';')[0])
  return result.headers.get('set-cookie').split(';')[0]
}
const a=await login('ownerA'), b=await login('ownerB')
assert.equal((await call('storage-open','',payload)).status,403)
assert.equal((await call('storage-open',a,payload,{'X-Relay-Session':'invalid'})).status,401)
const redirected=await call('storage-open',a,payload)
assert.equal(redirected.status,503)
assert.equal(redirected.headers.get('X-Relay-Stage'),'renew')
redirectRenewal=false
const opened=await (await call('storage-open',a,payload)).json()
assert(opened.ticket && !opened.ticket.includes('opaque'))
assert.equal(stored.name,batch+'-'+part)
assert.equal(stored.appProperties.owner,'ownerA')
assert.equal(stored.description,undefined)
const upload={'X-Relay-Ticket':opened.ticket,'Content-Range':'bytes 0-3/4','Content-Length':'4'}
assert.equal((await call('storage-chunk',b,'file',upload)).status,401)
assert.equal((await call('storage-chunk',a,'file',{...upload,'Content-Range':'bytes 0-3/5'})).status,400)
const probe=await call('storage-chunk',a,null,{...upload,'Content-Length':'0','Content-Range':'bytes */4'})
assert.equal(probe.headers.get('X-Relay-Continue'),'1')
const saved=await call('storage-chunk',a,'file',upload)
assert.deepEqual(await saved.json(),{id:'item',size:'4',sha256Checksum:'abc'})
const query=JSON.stringify({operation:'read',id:'item'})
assert.equal((await call('storage-open',b,query)).status,404)
const {ticket}=await (await call('storage-open',a,query)).json()
const read={'X-Relay-Ticket':ticket,'X-Relay-Range':'bytes=0-3'}
assert.equal((await call('storage-chunk',b,null,read)).status,401)
const download=await call('storage-chunk',a,null,read)
assert.equal(download.headers.get('X-Private'),null)
assert.equal(download.status,206)
assert.equal(await download.text(),'file')
const verifier='a'.repeat(64)
const challenge=Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from(verifier))).toString('hex')
const start=await call('android-start?role=primary&challenge='+challenge)
const state=new URL(start.headers.get('location')).searchParams.get('state')
const callback=await call('callback?code=ownerA&state='+state,start.headers.get('set-cookie').split(';')[0])
const handoff=decodeURIComponent((await callback.text()).match(/ticket=([^#]+)/)[1])
const linked=await (await call('android-exchange','',JSON.stringify({ticket:handoff,verifier}))).json()
const mobile={'X-Relay-Session':linked.session}
const phoneBody=JSON.stringify({operation:'write',batch,part:batch,size:4})
rejectUpload=true
const denied=await call('storage-open','',phoneBody,mobile)
assert.equal(denied.status,507)
assert.equal(denied.headers.get('X-Relay-Stage'),'quota')
assert(!((await denied.text()).includes('private')))
rejectUpload=false
const phone=await (await call('storage-open','',phoneBody,mobile)).json()
assert(phone.ticket)
assert.equal((await call('storage-chunk','','file',{...upload,...mobile,'X-Relay-Ticket':phone.ticket})).status,200)
const pc=await (await call('storage-open',a,query)).json()
assert.equal(await (await call('storage-chunk',a,null,{...read,'X-Relay-Ticket':pc.ticket})).text(),'file')
let cleanups=0
const proof={protocol:'relay-transfer-1',kind:'receipt',parcel:'item',digest:'abc',batch,part:batch}
const cleanup=JSON.stringify({operation:'cleanup',id:'item',receipt:'proof'})
proof.confirmation='manual'
assert.equal((await call('storage-open',a,cleanup)).status,403)
delete proof.confirmation
proof.digest='wrong'
assert.equal((await call('storage-open',a,cleanup)).status,403)
proof.digest='abc'
stored.appProperties.owner='another'
assert.equal((await call('storage-open',a,cleanup)).status,403)
stored.appProperties.owner='ownerA'
assert.equal(cleanups,0)
assert.equal((await call('storage-open','',cleanup,mobile)).status,200)
assert.equal(cleanups,1)
env.STORAGE_ENABLED='false'
assert.equal((await call('storage-open',a,payload)).status,403)
console.log('Temporary upload, status probe, protected download, isolation and disabled state passed')
