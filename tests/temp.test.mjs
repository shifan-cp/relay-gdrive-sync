import assert from 'node:assert/strict'
import worker,{RelaySessions} from '../server/worker.mjs'
import { DatabaseSync } from 'node:sqlite'

const sql=new DatabaseSync(':memory:')
const object=new RelaySessions({storage:{sql:{exec(query,...args){
 const rows=sql.prepare(query).all(...args)
 return {toArray:()=>rows}
}}}})
const registry={idFromName:name=>name,get:()=>({fetch:(url,opts)=>object.fetch(new Request(url,opts))})}
const base='https://relay.example'
const env={SESSIONS:registry,SESSION_KEY:Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'),
  GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'fake',STORAGE_CLIENT_ID:'dedicated',
  STORAGE_CLIENT_SECRET:'fake',STORAGE_REFRESH_TOKEN:'refresh',STORAGE_ENABLED:'true'}
const call=(path,cookie='',body=null,headers={})=>worker.fetch(new Request(base+'/auth/'+path,{
  method:/^(callback|android-start)/.test(path)?'GET':'POST',headers:{origin:base,cookie,...headers},body
}),env)
const batch=crypto.randomUUID(),part=crypto.randomUUID()
const original={name:'1692429039889 (1) – 夏.jpg',mimeType:'image/jpeg',mtime:1692429039889}
const payload=JSON.stringify({operation:'write',batch,part,size:4,...original})
const scope='https://www.googleapis.com/auth/drive'
const folders=[]
let cleanups=0, createdTime=new Date().toISOString()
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
    return Response.json({...stored,createdTime,ownedByMe:true,size:'4',sha256Checksum:'abc'})
  }
  if(options.method==='POST'){
    const folder=JSON.parse(options.body)
    assert.deepEqual(folder.parents,['rootFolder'])
    folders.push({...folder,id:'folder'+(folders.length+1),ownedByMe:true,shared:false})
    return Response.json({id:folders.at(-1).id})
  }
  if(u.searchParams.get('q').includes('createdTime')){
    const row={...stored,createdTime,id:'item',ownedByMe:true,mimeType:'image/jpeg'}
    return Response.json({files:[row,{...row,id:'recent',createdTime:new Date().toISOString()},
      {...row,id:'private',ownedByMe:false},{...row,id:'folder',mimeType:'application/vnd.google-apps.folder'},
      {...row,id:'personal',appProperties:{kind:'other'}}]})
  }
  if(u.searchParams.get('q').includes('relay-batch-folder'))return Response.json({files:folders.filter(f=>u.searchParams.get('q').includes(f.appProperties.batch))})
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
const openSize = size => call('storage-open',a,JSON.stringify({...JSON.parse(payload),size}))
assert.equal((await openSize(100 * 1024 ** 3 + 1)).status,400)
assert.equal((await openSize(100 * 1024 ** 3)).status,200)
const opened=await (await call('storage-open',a,payload)).json()
assert(opened.ticket && !opened.ticket.includes('opaque'))
assert.equal(stored.name,original.name)
assert.equal(stored.mimeType,original.mimeType)
assert.equal(stored.modifiedTime,new Date(original.mtime).toISOString())
assert.equal(stored.createdTime,undefined)
assert.equal((await call('storage-open',a,JSON.stringify({...JSON.parse(payload),name:'../outside'}))).status,400)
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
const cleanup=JSON.stringify({operation:'cleanup',id:'item',receipt:'proof'})
const retained=await call('storage-open','',cleanup,mobile)
assert.equal((await retained.json()).retained,true)
assert.equal(cleanups,0)
assert.equal(folders.length,1)
assert.equal(folders[0].name.split(' · ')[0],batch)
assert.match(folders[0].name,/\d{4}-\d\d-\d\d \d\d-\d\d-\d\d UTC$/)
assert.deepEqual(stored.parents,['folder1'])
assert.equal((await call('storage-open',b,payload)).status,200)
assert.equal(folders.length,2)
assert.deepEqual(stored.parents,['folder2'])
const independent=JSON.stringify({operation:'write',batch:crypto.randomUUID(),part,size:4})
assert.equal((await call('storage-open',a,independent)).status,200)
assert.deepEqual(stored.parents,['folder3'])
createdTime=new Date(Date.now()-72*3600000-10).toISOString()
assert.equal((await call('storage-open',a,query)).status,410)
await worker.scheduled({},env)
assert.equal(cleanups,1)
const sessions=async(cookie,headers={})=>(await (await call('sessions',cookie,'{}',headers)).json()).sessions
const rows=await sessions(a)
assert.equal(rows.length,2)
assert(rows.some(row=>row.current && row.label==='Web browser'))
const remote=rows.find(r=>!r.current)
assert.equal(remote.label,'Android')
const revoke=JSON.stringify({id:remote.id})
assert.equal((await call('revoke-session',b,revoke)).status,200)
assert.equal((await sessions('',mobile)).length,2)
assert.equal((await sessions(b)).length,1)
assert.equal((await call('revoke-session',a,revoke)).status,200)
assert.equal((await call('sessions','','{}',mobile)).status,401)
assert.equal((await call('android-token','',JSON.stringify(linked))).status,401)
assert.equal((await call('storage-chunk','','file',{...upload,...mobile,'X-Relay-Ticket':phone.ticket})).status,401)
assert.equal((await sessions(a)).length,1)
assert.equal((await call('logout',b)).status,200)
assert.equal((await call('token',b)).status,401)
assert.equal((await call('token',a)).status,200)
console.log('Account-scoped session listing, cross-account isolation, logout and mobile revocation passed')
env.STORAGE_ENABLED='false'
assert.equal((await call('storage-open',a,payload)).status,403)
console.log('Temporary upload, status probe, protected download, isolation and disabled state passed')
