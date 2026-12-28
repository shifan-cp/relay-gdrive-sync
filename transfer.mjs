const limit=64*1024*1024
const space='appDataFolder'
const version='relay-transfer-1'
const fields='id,name,size,appProperties,createdTime,sha256Checksum'
const $=id=>document.getElementById(id)

export async function deliver(item,folder,io){
 const props=item.appProperties
 if(props.kind!=='parcel'||props.target!==io.device||props.protocol!==version||
    !/^[a-f0-9]{64}$/.test(props.digest)||Number(item.size)>limit)throw Error('Invalid transfer.')
 const parts=item.name.split('/')
 if(parts.some(s=>!s||s==='.'||s==='..'||/[\\\x00-\x1f]/.test(s)))throw Error('Invalid path.')
 const name=parts.pop()
 let dir=folder
 for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true})
 let handle
 try{handle=await dir.getFileHandle(name)}
 catch(e){if(e.name!=='NotFoundError')throw e}
 if(!handle){
  const blob=await io.download(item)
  if(await io.hash(blob)!==props.digest)throw Error('Download failed verification.')
  // Do not replace a file added while the transfer was downloading.
  try{await dir.getFileHandle(name);throw Error('File appeared during transfer. Retry.')}
  catch(e){if(e.name!=='NotFoundError')throw e}
  handle=await dir.getFileHandle(name,{create:true})
  const writer=await handle.createWritable()
  await writer.write(blob)
  await writer.close()
 }
 if(await io.hash(await handle.getFile())!==props.digest)
  throw Error('Different file already exists. Move it and retry.')
 await io.confirm(item)
 await io.remove(item)
}

export function transfers({api,request,hash,read,store,run,active}){
 let self,account
 const status=msg=>$('deliveryStatus').textContent=msg
 async function records(){
  let pageToken='',all=[]
  do{
   const params=new URLSearchParams({spaces:space,fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:1000,
    q:"trashed=false and appProperties has { key='protocol' and value='"+version+"' }"})
   if(pageToken)params.set('pageToken',pageToken)
   const data=await request(api+'?'+params)
   if(data.incompleteSearch||!data.files)throw Error('Incomplete transfer list.')
   all.push(...data.files)
   pageToken=data.nextPageToken
  }while(pageToken)
  return all
 }
 async function create(name,properties,blob){
  const meta={name,parents:[space],appProperties:{protocol:version,...properties}}
  const url=api.replace('/drive/','/upload/drive/')
  const boundary=crypto.randomUUID()
  const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: application/octet-stream\r\n\r\n',blob||'','\r\n--'+boundary+'--\r\n'])
  return request(url+'?uploadType=multipart&fields='+fields,{method:'POST',body,headers:{'Content-Type':'multipart/related; boundary='+boundary}})
 }
 function render(rows){
  const target=$('destination'),previous=target.value
  target.replaceChildren(new Option('Choose receiving device',''))
  for(const r of rows){
   const p=r.appProperties
   if(p.kind==='inbox'&&p.device!==self.id)target.add(new Option(r.name+' ('+p.device.slice(0,6)+')',p.device))
  }
  if([...target.options].some(o=>o.value===previous))target.value=previous
  const pending=new Set(rows.filter(r=>r.appProperties.kind==='parcel').map(r=>r.id))
  const messages=rows.filter(r=>{
   const p=r.appProperties
   return (p.sender===self.id||p.target===self.id)&&['parcel','receipt'].includes(p.kind)
  }).sort((a,b)=>b.createdTime.localeCompare(a.createdTime)).slice(0,30)
  $('deliveryLog').replaceChildren(...messages.map(r=>{
   const p=r.appProperties,el=document.createElement('small')
   const state=p.kind==='parcel'?'Waiting':pending.has(p.parcel)?'Verified, cleanup pending':'Delivered'
   el.textContent=state+' | '+(p.sender===self.id?'Sent':'Incoming')+' | '+r.name
   return el
  }))
 }
 async function check(){
  const rows=await records()
  render(rows)
  const waiting=rows.filter(r=>r.appProperties.kind==='parcel'&&r.appProperties.target===self.id)
  if(!waiting.length){status('Up to date. Last check '+new Date().toLocaleTimeString());return}
  if(!self.folder||await self.folder.queryPermission({mode:'readwrite'})!=='granted'){
   status('Incoming files waiting. Choose or reconnect your inbox folder.');return
  }
  const errors=[]
  for(const item of waiting){
   status('Receiving '+item.name)
   try{
    await deliver(item,self.folder,{
     hash,download:read,device:self.id,
     async confirm(file){
      const p=file.appProperties
      if(rows.some(r=>r.appProperties.kind==='receipt'&&r.appProperties.parcel===file.id&&r.appProperties.digest===p.digest))return
      const receipt=await create(file.name,{kind:'receipt',sender:p.sender,target:self.id,parcel:file.id,digest:p.digest})
      if(!receipt.id||receipt.appProperties?.parcel!==file.id)throw Error('Receipt not confirmed.')
     },
     remove:file=>request(api+'/'+file.id,{method:'DELETE'})
    })
   }catch(e){errors.push(item.name+' - '+e.message)}
  }
  render(await records())
  status(errors.length?'Still queued: '+errors.join('\n'):'Verified and delivered '+waiting.length+' file(s). Temporary copies deleted.')
 }
 function locked(fn){
  if(!active()||!self)return
  return run(async()=>{
   try{
    await navigator.locks.request('relay-sync',{ifAvailable:true},async lock=>{
     if(!lock)throw Error('Another tab is syncing.')
     await fn()
    })
   }catch(e){status('Transfer paused. '+e.message)}
  })
 }
 function poll(){
  if(navigator.onLine&&document.visibilityState==='visible'&&self&&(self.folder||self.sent||$('delivery').open))locked(check)
 }
 $('delivery').ontoggle=()=>{if($('delivery').open)poll()}
 $('refreshDelivery').onclick=()=>locked(check)
 $('inbox').onclick=()=>{
  const name=$('deviceName').value.trim()
  if(!name){status('Enter a name for this device first.');return}
  if(!window.showDirectoryPicker){status('Chrome folder access is required.');return}
  const picked=showDirectoryPicker({mode:'readwrite'})
  run(async()=>{
   try{
    const folder=await picked
    self={...self,name,folder}
    await store(account,self)
    display()
    const rows=await records()
    const existing=rows.find(r=>r.appProperties.kind==='inbox'&&r.appProperties.device===self.id)
    if(!existing)await create(name,{kind:'inbox',device:self.id})
    else if(existing.name!==name)await request(api+'/'+existing.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})})
    status('Inbox ready. Use Check now to receive waiting files.')
   }catch(e){status(e.message)}
  })
 }
 $('queueFiles').onclick=()=>locked(async()=>{
  const target=$('destination').value
  if(!target)throw Error('Choose the receiving device first.')
  const files=[...$('sendFiles').files,...$('sendFolder').files]
  if(!files.length)throw Error('Choose files or a folder.')
  if(files.some(f=>f.size>limit))throw Error('Each file must be 64 MiB or smaller.')
  self.sent=true
  await store(account,self)
  for(const f of files){
   const name=f.webkitRelativePath||f.name
   status('Uploading '+name)
   const digest=await hash(f)
   const file=await create(name,{kind:'parcel',target,sender:self.id,digest},f)
   if(!file.id||file.sha256Checksum!==digest)throw Error('Could not verify upload of '+name)
  }
  $('sendFiles').value=$('sendFolder').value=''
  render(await records())
  status('Queued '+files.length+' file(s). You can go offline now.')
 })
 function display(){
  $('deviceName').value=self.name||''
  $('inboxPath').textContent=self.folder?'Receiving in '+self.folder.name+' | '+self.id.slice(0,6):'No inbox on this device'
 }
 window.addEventListener('online',poll)
 document.addEventListener('visibilitychange',poll)
 setInterval(poll,60000)
 return async id=>{
  self=null
  account=id
  $('sendFiles').value=$('sendFolder').value=''
  $('destination').replaceChildren()
  $('deliveryLog').replaceChildren()
  status('')
  self=await store(id)||{id:crypto.randomUUID()}
  display()
  poll()
 }
}
