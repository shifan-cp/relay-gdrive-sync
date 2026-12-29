import {JSDOM} from 'jsdom'
import 'fake-indexeddb/auto'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const {window}=new JSDOM(readFileSync(new URL('../web/index.html',import.meta.url),'utf8'),{url:'https://relay.test',pretendToBeVisual:true})
for(const k of ['window','document','Option','location','history','localStorage'])globalThis[k]=window[k]
Object.defineProperty(globalThis,'navigator',{value:window.navigator,configurable:true})
navigator.locks={request:(key,options,fn)=>(fn||options)({})}
window.showDirectoryPicker=globalThis.showDirectoryPicker=async()=>({name:'Photos',kind:'directory',entries:[]})
window.HTMLElement.prototype.scrollIntoView=()=>{}
globalThis.setInterval=()=>{}
const devices=[{name:'Phone',id:'device-1',appProperties:{device:'other',kind:'inbox'}}],folders=[]
let sessions=[{id:'self',label:'PC',current:true,created:1,seen:2},{id:'peer',label:'Android',current:false,created:3,seen:4}]
globalThis.fetch=async(input,opts={})=>{
 const url=new URL(input,location.href)
 if(url.pathname==='/auth/drive-token')return new Response(null,{status:401});if(url.pathname==='/auth/config')return Response.json({configured:true})
 if(url.pathname==='/auth/revoke-session'){
  assert.equal(JSON.parse(opts.body).id,'peer')
  sessions=sessions.slice(0,1)
 }
 if(['/auth/sessions','/auth/revoke-session'].includes(url.pathname))return Response.json({sessions})
 if(url.pathname==='/auth/token')return Response.json({token:'fake',seconds:3600})
 if(url.pathname.endsWith('about'))return Response.json({user:{permissionId:'self',emailAddress:'sample@example.test'}})
 if(opts.method==='POST'&&url.searchParams.has('uploadType')){
  const props=JSON.parse((await opts.body.text()).split('\r\n')[3])
  devices.push({...props,id:'device-2'})
  return Response.json(devices.at(-1))
 }
 if(opts.method==='POST'){
  const props=JSON.parse(opts.body)
  folders.push({...props,id:'pair'+folders.length})
  return Response.json(folders.at(-1))
 }
 if(opts.method==='PATCH'){
  const row=folders.find(f=>url.pathname.endsWith(f.id))||devices[1]
  Object.assign(row.appProperties,JSON.parse(opts.body).appProperties)
  return Response.json(row)
 }
 return Response.json({files:url.searchParams.get('spaces')==='appDataFolder'?devices:folders})
}
window.BroadcastChannel=class {constructor(){window.channel=this}};await import('../web/app.mjs')
const wait=()=>new Promise(r=>setTimeout(r,70))
const $=id=>document.getElementById(id)
const modal=$('modal')
modal.showModal=()=>modal.open=true
modal.close=value=>{modal.open=false;modal.returnValue=value||'';modal.onclose()}
await wait()
assert.equal($('workspace').hidden,false)
assert.match($('sessionRows').textContent,/This session/)
assert.equal($('sessionRows').querySelectorAll('button').length,1)
window.confirm=()=>true
$('sessionRows').querySelector('button').click()
await wait()
assert.equal($('sessionRows').querySelectorAll('button').length,0)
assert.equal(sessions.length,1)
const tab=name=>document.querySelector('[data-page="'+name+'"]').click()
tab('devices')
const original=globalThis.fetch
globalThis.fetch=async(url,options)=>{
 assert(!options.method)
 if(url.includes('spaces=appDataFolder'))return Response.json({error:{message:'Permission denied'}},{status:403})
 return original(url,options)
}
$('checkAccess').click()
await wait()
assert.match($('accessResults').textContent,/Private device records — Permission denied/)
assert.match($('accessResults').textContent,/Main Drive — read access confirmed/)
globalThis.fetch=original
$('checkAccess').click()
await wait()
assert.match($('accessResults').textContent,/Private device records — read access confirmed/)
$('deviceName').value='Home PC'
$('registerDevice').click()
await wait()
assert.equal($('myDevice').textContent,'Home PC',$('deliveryStatus').textContent)
tab('connections')
await wait()
for(let i=0;i<2;i++){
 document.querySelector('#connections .createPair').click()
 document.querySelector('nav button').click()
 $('nextStep').click()
 assert.equal($('stepLabel').textContent,'Step 2 of 6')
 $('peer').value='other'
 $('peer').onchange()
 $('nextStep').click()
 window.showDirectoryPicker=async()=>new class {name='Photos';kind='directory';values(){return []}}()
 $('pick').click()
 await wait()
 await wait()
 $('nextStep').click()
 $('name').value='Photos '+i
 $('nextStep').click()
 await wait()
 assert.match($('status').textContent,/Choose a Drive folder/)
 assert.equal(folders.length,i)
 $('resetBridge').click()
 $('nextStep').click()
 $('interval').value='60'
 $('nextStep').click()
 assert.match($('review').textContent,/Hourly/)
 $('saveJob').click()
 await wait()
 assert.equal(folders.length,i+1,$('status').textContent)
}
assert.equal(document.querySelectorAll('#cards article').length,2)
tab('home')
assert.equal($('pairCount').textContent,'2')
assert.notEqual($('nextRun').textContent,'Manual')
tab('connections')
await wait()
for(const timing of document.querySelectorAll('#cards select[aria-label$="preview schedule"]')){
 timing.value='0'
 await timing.onchange()
}
tab('home')
assert.equal($('nextRun').textContent,'Manual')
tab('connections')
await wait()
const select=document.querySelector('#cards select')
select.value='1'
select.onchange()
await wait()
assert.equal(folders[0].appProperties.flow,'1')
assert.equal(folders[1].appProperties.flow,'0')
assert.equal(folders[0].appProperties.erase,'no')
assert.equal(document.querySelector('#cards .deleteOption input'),null)
tab('send')
assert.equal($('source').value,'')
assert($('sendLocal').hidden&&$('sendDrive').hidden)
$('source').value='local'
$('source').onchange()
assert($('sendOptions').hidden)
$('destination').value='drive'
$('destination').onchange()
assert(!$('sendOptions').hidden)
$('source').value='drive'
$('source').onchange()
assert($('sendDrive').hidden)
$('downloadTarget').value='local'
$('downloadTarget').onchange()
assert(!$('sendDrive').hidden)
assert($('sendDrive').contains($('accountPicker')))
$('fromDrive').click()
assert.equal($('connections').hidden,false)
assert.equal(document.querySelectorAll('nav button')[1].getAttribute('aria-pressed'),'true')
assert.equal($('deletes'),null)
console.log('UI check passed: device registration, two connections, isolated settings, Drive send/download')
const baseFetch=globalThis.fetch
const folderType='application/vnd.google-apps.folder'
const folderRow=(id,name,canAddChildren)=>({id,name,mimeType:folderType,capabilities:{canAddChildren},owners:[{emailAddress:'owner@example.test'}],shared:true})
// Preview a Drive-to-local copy without fetching file bodies until Apply.
const sample=new File(['sample'],'notes.txt')
const digest=Buffer.from(await crypto.subtle.digest('SHA-256',await sample.arrayBuffer())).toString('hex')
let checksum=digest,downloads=0,writes=0,valid=false,savedCopy
// Keep methods on the prototype so IndexedDB can clone the test handle's data.
class NotesDirectory{
 name='Notes'
 kind='directory'
 values(){return savedCopy?[{name:sample.name,kind:'file',getFile:async()=>savedCopy}]:[]}
 async getFileHandle(name,options){
  if(!options?.create)throw new DOMException('missing','NotFoundError')
  writes++
  assert.equal(name,sample.name)
  return {createWritable:async()=>({write:async blob=>{savedCopy=blob},close:async()=>{}})}
 }
}
window.showDirectoryPicker=async()=>new NotesDirectory()
globalThis.fetch=async input=>{
 const u=new URL(input,location.href)
 if(u.searchParams.has('alt')){downloads++;return new Response(valid?sample:'wrong content')}
 if(u.pathname.endsWith('/notes'))return Response.json({mimeType:folderType})
 if(u.searchParams.get('q')?.includes("'root'"))return Response.json({files:[folderRow('notes','Notes',true)]})
 return Response.json({files:[{name:sample.name,id:'item',size:sample.size,mimeType:'text/plain',sha256Checksum:checksum}]})
}
$('pick').click()
await wait()
await wait()
$('cloud').click()
await wait()
const notesButton=[...modal.querySelectorAll('button')].find(b=>b.textContent.startsWith('Notes'))
notesButton.click()
await wait()
$('confirm').click()
await wait()
$('preview').click()
await wait()
assert.match($('heading').textContent,/Review 1/,$('status').textContent)
assert.equal(downloads,0)
checksum='0'.repeat(64)
$('confirm').click()
await wait()
assert.match($('status').textContent,/Folders changed/)
assert.equal(downloads,0)
checksum=digest
$('preview').click()
await wait()
$('confirm').click()
await wait()
assert.match($('status').textContent,/File changed/)
assert.equal(downloads,1)
assert.equal(writes,0)
console.log('Sync preview rejected changed metadata and mismatched content before writing')
valid=true
$('preview').click()
await wait()
$('confirm').click()
await wait()
assert.match($('status').textContent,/^Synced/)
assert.equal(await savedCopy.text(),'sample')
assert.equal(downloads,2)
assert.equal(writes,1)
tab('home')
assert.match($('weekTotal').textContent,/^1 completed/)
$('historyLink').click()
assert.equal($('activity').hidden,false)
assert.match($('runs').textContent,/Notes/)
console.log('Verified sync applied once without downloading unchanged files again')
globalThis.fetch=baseFetch
let createdFolder
globalThis.fetch=async(input,opts={})=>{
 const u=new URL(input,location.href)
 if(!u.pathname.endsWith('/files'))return baseFetch(input,opts)
 const q=u.searchParams.get('q')
 if(opts.method==='POST'){
  createdFolder=JSON.parse(opts.body)
  return Response.json(folderRow('nested',createdFolder.name,true))
 }
 if(q.startsWith('sharedWithMe'))return Response.json({files:[folderRow('writable','Work',true),folderRow('readonly','View only',false)]})
 return Response.json({files:[]})
}
tab('send')
$('source').value='local'
$('source').onchange()
$('destination').value='drive'
$('destination').onchange()
$('chooseUpload').click()
await wait()
const click=async text=>{
 const item=[...modal.querySelectorAll('button')].find(b=>b.textContent.startsWith(text))
 assert(item,text)
 item.click()
 await wait()
}
await click('Shared with me')
assert($('confirm').hidden)
await click('View only')
assert($('confirm').hidden)
assert(!modal.querySelector('details'))
await click('Shared with me')
await click('Work')
modal.querySelector('details').open=true
modal.querySelector('input').value='Incoming'
await click('Create and open')
assert.deepEqual(createdFolder.parents,['writable'])
assert.equal(createdFolder.name,'Incoming')
assert.equal($('heading').textContent,'Shared with me / Work / Incoming')
await click('Use this folder')
assert.match($('uploadPath').textContent,/Incoming/)
const uploads=[],stages=[],notices=[],permissions=[]
const sampleDigest=Buffer.from(await crypto.subtle.digest('SHA-256',Buffer.from('sample'))).toString('hex')
globalThis.fetch=async(input,opts={})=>{
 const u=new URL(input,location.href)
 const auth=opts.headers?.Authorization
 if(u.pathname==='/auth/drive-token')return Response.json({token:'second',seconds:3600})
 if(u.pathname.endsWith('about')&&auth==='Bearer second')return Response.json({user:{permissionId:'secondary',emailAddress:'extra@example.test'}})
 if(u.pathname.endsWith('/payload/permissions')){
  permissions.push({auth,grant:JSON.parse(opts.body)})
  return Response.json({id:'self'})
 }
 if(u.pathname.endsWith('/payload')){
  assert.equal(auth,'Bearer fake')
  return Response.json({id:'payload',capabilities:{canDownload:true},sha256Checksum:sampleDigest,size:'6'})
 }
 if(opts.method==='POST'&&u.pathname.endsWith('/files')){
  if(opts.body instanceof Blob){
   const meta=JSON.parse((await opts.body.text()).split('\r\n')[3])
   if(meta.parents[0]==='appDataFolder'){
    notices.push({auth,meta})
    return Response.json({id:'notice'})
   }
   uploads.push({auth,meta})
   return Response.json({id:'payload',sha256Checksum:sampleDigest})
  }
  const props=JSON.parse(opts.body)
  stages.push({auth,props})
  return Response.json({id:'temporary'})
 }
 if(u.pathname.endsWith('/files')&&auth==='Bearer second')return Response.json({files:[]})
 return baseFetch(input,opts)
}
const file=new File(['sample'],'note.txt',{type:'text/plain',lastModified:1692429039889})
Object.defineProperty($('sendFiles'),'files',{value:[file]})
window.channel.onmessage({data:'connected'})
await wait()
assert.equal($('driveAccount').value,'secondary',$('driveMessage').textContent)
assert.equal($('uploadPath').textContent,'No folder selected')
assert.equal($('profileEmail').value,'sample@example.test')
for(const dest of ['other','drive']){
 $('destination').value=dest
 $('destination').onchange()
 $('queueFiles').click()
 await wait()
 assert.match($('deliveryStatus').textContent,/Drive folder for this send/)
 $('chooseUpload').click()
 await wait()
 assert(modal.textContent.includes('extra@example.test'))
 await click('Use this folder')
 $('transferDescription').value='Receipts for July'
 $('queueFiles').click()
 await wait()
 if(dest==='other'){
  assert(modal.textContent.includes('sample@example.test'))
  assert.equal(permissions.length,0)
  $('confirm').click()
  await wait()
 }
 assert.equal($('uploadPath').textContent,'No folder selected')
}
assert.equal(stages.length,1)
assert.equal(stages[0].props.appProperties.relayOwner,'self')
assert.equal(stages[0].auth,'Bearer second')
assert.equal(uploads.length,2)
for(const {meta} of uploads){
 assert.equal(meta.name,file.name)
 assert.equal(meta.modifiedTime,new Date(file.lastModified).toISOString())
 assert.equal(meta.mimeType,file.type)
}
assert.equal(notices[0].meta.appProperties.sourceMtime,String(file.lastModified))
assert.equal(notices[0].meta.appProperties.sourceMime,file.type)
assert.deepEqual(uploads.map(u=>u.auth),['Bearer second','Bearer second'])
assert.deepEqual(uploads.map(u=>u.meta.parents[0]),['temporary','root'])
assert.equal(uploads[0].meta.appProperties.target,undefined)
assert.equal(uploads[0].meta.description,undefined)
assert.equal(uploads[1].meta.description,undefined)
assert.equal(notices[0].meta.description,'Receipts for July')
assert.match(notices[0].meta.appProperties.batch,/^[a-f0-9-]{36}$/)
assert($('uploads').textContent.includes(notices[0].meta.appProperties.batch))
assert.equal($('transferDescription').value,'')
assert.deepEqual(permissions,[{auth:'Bearer second',grant:{type:'user',role:'reader',emailAddress:'sample@example.test'}}])
assert.equal(notices.length,1)
assert.equal(notices[0].auth,'Bearer fake')
assert.equal(notices[0].meta.appProperties.target,'other')
assert.equal(notices[0].meta.appProperties.fileId,'payload')
console.log('Per-send selection and secondary storage routing passed')
const {transfers}=await import('../web/transfer.mjs')
const stageRow={...stages[0].props,id:'temporary',ownedByMe:true}
const payload={...uploads[0].meta,id:'payload',ownedByMe:true,createdTime:'2026-12-01',size:file.size,sha256Checksum:sampleDigest,
 appProperties:{...notices[0].meta.appProperties,kind:'parcel',stage:'temporary'}}
const order=[]
let saved,removed=false
const receipts=[]
const request=async(url,opts={})=>{
 if(opts.method==='POST'){
  const info=JSON.parse((await opts.body.text()).split('\r\n')[3])
  assert.deepEqual(info.parents,['appDataFolder'])
  order.push('main receipt')
  const receipt={...info,id:'receipt',createdTime:'2026-12-02'}
  receipts.push(receipt)
  return receipt
 }
 return {files:url.includes('spaces=appDataFolder')?receipts:[]}
}
const extra={id:'secondary',email:'extra@example.test',request:async(url,opts={})=>{
 if(url.includes('spaces=drive'))return {files:removed?[stageRow]:[stageRow,{id:'unrelated'},payload]}
 if(url.includes('alt=media')){order.push('extra download');return file}
 if(opts.method==='DELETE'){order.push('extra remove');removed=true;return null}
 if(opts.method==='PATCH'){order.push('extra trash');return null}
 if(url.includes('/payload?'))return payload
 return {files:[]}
}}
const dir={async getFileHandle(name,options){
 if(!saved&&!options?.create)throw new DOMException('missing','NotFoundError')
 return {getFile:async()=>saved,createWritable:async()=>({write:async b=>{saved=b},close:async()=>{}})}
}}
let offered=0,running=false
const init=transfers({offerDownload:async()=>++offered>1?dir:null,checkInbox:async()=>{},api:'https://www.googleapis.com/drive/v3/files',request,store:async()=>({id:'other',folder:dir}),active:()=>!running,onDevices:()=>{},resetDriveFiles:()=>{},run:async fn=>{running=true;try{await fn()}finally{running=false}}})
await init('self',{emailAddress:'sample@example.test'})
await wait()
init.attach(extra,true)
await wait()
assert.deepEqual(order,[])
assert.equal($('downloadCount').textContent,'1 waiting')
$('refreshActivity').click()
await wait()
assert.equal(offered,1)
document.querySelector('#downloads button').click()
await wait()
assert.deepEqual(order,['extra download','main receipt'],$ ('deliveryStatus').textContent)
$('refreshDelivery').click()
await wait()
assert.equal($('downloadCount').textContent,'0 waiting')
assert.deepEqual(order,['extra download','main receipt'])
console.log('Receiver deferred, chose a folder and saved once with Drive copies retained')
// Android stores the notification under the primary account even when bytes live elsewhere.
const pointer={id:'notice',name:'note.txt',createdTime:'2026-12-03',appProperties:{
 protocol:'relay-transfer-1',kind:'mobile',sender:'phone',phone:'Android',target:'other',
 fileId:'mobile-file',digest:payload.sha256Checksum,bytes:String(file.size),storage:'secondary',needsDrive:'no'}}
const mobileRows=[pointer]
const reads=[]
let mobileSaved,dialogs=0,canRead=false
const incoming=transfers({api:'https://www.googleapis.com/drive/v3/files',
 pickFolder:async()=>selectedRoot,
 request:async(url,opts={})=>{
  if(url.includes('alt=media')){reads.push('primary');return file}
  if(url.includes('/blocked?'))return {capabilities:{canDownload:canRead}}
  if(opts.method==='POST'){
   const info=JSON.parse((await opts.body.text()).split('\r\n')[3])
   const receipt={...info,id:'ok-'+reads.length,createdTime:'2026-12-05'}
   mobileRows.push(receipt)
   return receipt
  }
  return {files:url.includes('spaces=appDataFolder')?mobileRows:[]}
 },store:async()=>({id:'other',name:'PC'}),active:()=>!running,
 run:async fn=>{running=true;try{await fn()}finally{running=false}},
 onDevices:()=>{},resetDriveFiles:()=>{},checkInbox:async()=>{},
 offerDownload:async(sender,items)=>{
  if(items[0].id!=='payload')assert.equal(sender,'Android')
  dialogs++
  return {async getFileHandle(name,opts){
   if(!opts?.create)throw new DOMException('missing','NotFoundError')
   return {getFile:async()=>mobileSaved,createWritable:async()=>({write:async b=>{mobileSaved=b},close:async()=>{}})}
  }}
 }})
await incoming('self',{emailAddress:'sample@example.test'})
await wait()
assert.deepEqual(reads,['primary'],$ ('deliveryStatus').textContent)
assert.equal(mobileRows.at(-1).appProperties.parcel,'mobile-file')
assert.equal(await mobileSaved.text(),'sample')
mobileRows.push({...pointer,id:'second',appProperties:{...pointer.appProperties,fileId:'blocked',needsDrive:'yes'}})
$('refreshActivity').click()
await wait()
assert.equal(dialogs,1)
assert.match($('receiveHelp').textContent,/Share the original file/)
canRead=true
$('refreshActivity').click()
await wait()
assert.deepEqual(reads,['primary','primary'])
mobileRows.push({...notices[0].meta,id:'webNotice',createdTime:'2026-12-05'})
$('refreshActivity').click()
await wait()
assert.deepEqual(reads,['primary','primary','primary'])
mobileRows.push({...pointer,id:'another',appProperties:{...pointer.appProperties,fileId:'with-extra'}})
incoming.attach({...extra,request:async url=>{
 if(url.includes('alt=media')){reads.push('secondary');return file}
 return {files:[]}
}},true)
await wait()
assert.deepEqual(reads,['primary','primary','primary','primary'])
assert.equal($('downloadCount').textContent,'0 waiting')
console.log('Browser and Android deliveries use the primary account, including after repairing a restricted share')
const before=dialogs
for (const [batch,description] of [['batch-one','First <plan>'],['batch-two','Second file']]) {
 mobileRows.push({...pointer,id:'notice-'+batch,description,appProperties:{...pointer.appProperties,
   fileId:'file-'+batch,batch,part:batch,total:'1'}})
}
$('refreshActivity').click()
await wait()
assert.equal(dialogs,before)
assert.equal($('waitingQueue').children.length,2)
assert($('waitingQueue').textContent.includes('First <plan>'))
assert(!$('waitingQueue').querySelector('plan'))
assert($('downloads').textContent.includes('batch-two'))
$('waitingQueue').lastElementChild.querySelector('button').click()
await wait()
assert.equal(dialogs,before+1)
assert.equal(mobileRows.at(-1).description,'Second file')
assert.equal(mobileRows.at(-1).appProperties.batch,'batch-two')
assert.equal($('waitingQueue').children.length,1)
assert($('waitingQueue').textContent.includes('batch-one'))
assert($('deliveryLog').textContent.includes('batch-two'))
console.log('Private descriptions, unique transfer IDs, independent queue selection and receipts passed')
const autoRoot={
 name:'Relay inbox', queryPermission:async()=> 'granted',
 async getFileHandle(name,options){
  if(!options?.create)throw new DOMException('missing','NotFoundError')
  return {getFile:async()=>mobileSaved,createWritable:async()=>({write:async b=>{mobileSaved=b},close:async()=>{}})}
 }
}
let selectedRoot=autoRoot
const prompts=dialogs
$('autoFolder').click()
await wait()
assert.equal(dialogs,prompts)
assert.equal(mobileRows.at(-1).appProperties.batch,'batch-one')
assert.equal($('waitingQueue').children.length,0)
assert.match($('autoStatus').textContent,/Relay inbox/)
$('disableAuto').click()
await wait()
assert.equal($('disableAuto').hidden,true)
console.log('Automatic delivery verified a pending batch without another prompt and could be disabled')

let denials=0
selectedRoot={name:'Revoked',queryPermission:async()=> 'granted',async getDirectoryHandle(){
 denials++
 throw new DOMException('Access denied','NotAllowedError')
}}
for(const part of ['a','b']){
 mobileRows.push({...pointer,name:'My Pics Edited/'+part+'.jpg',id:'failed-'+part,
  appProperties:{...pointer.appProperties,batch:'photos',part,total:'2',fileId:'photo-'+part}})
}
$('autoFolder').click()
await wait()
assert.equal(denials,1)
assert.match($('deliveryStatus').textContent,/Folder access lost/)
assert.equal($('waitingQueue').querySelector('button').textContent,'Choose another folder')
selectedRoot={...autoRoot,getDirectoryHandle:async name=>{assert.equal(name,'My Pics Edited');return autoRoot}}
$('waitingQueue').querySelector('button').click()
await wait()
assert.equal($('waitingQueue').children.length,0,$('deliveryStatus').textContent)
assert.equal(mobileRows.filter(r=>r.appProperties.kind==='receipt' && r.appProperties.batch==='photos').length,2)
assert.match($('downloads').textContent,/B\/s/)
console.log('Permission failure paused the folder once, then restored both queued downloads with speed and receipts')
