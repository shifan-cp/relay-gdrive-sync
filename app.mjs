import {plan} from './plan.mjs'
const $=id=>document.getElementById(id), say=s=>$('status').textContent=s
const api='https://www.googleapis.com/drive/v3/files', folder='application/vnd.google-apps.folder'
let account,token,phone,drive,mode=0,busy=false
const db=await new Promise((resolve,reject)=>{
 const r=indexedDB.open('relay',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('pairs')
 r.onsuccess=()=>resolve(r.result)
 r.onerror=()=>reject(r.error)
})
function historyFor(value){
 return new Promise((resolve,reject)=>{
 const tx=db.transaction('pairs','readwrite'),s=tx.objectStore('pairs')
 const key=[account.permissionId,drive.id]
 const r=value?s.put(value,key):s.get(key)
 tx.oncomplete=()=>resolve(r.result)
 tx.onabort=()=>reject(tx.error)
 })
}
async function run(fn){
 if(busy)return
 busy=true
 const controls=document.querySelectorAll('main button')
 controls.forEach(b=>b.disabled=true)
 try{await fn()}catch(e){say('Stopped. '+e.message+' Preview again before continuing.')}
 finally{busy=false;controls.forEach(b=>b.disabled=false)}
}
function ask(title,content,label){
 $('heading').textContent=title
 $('body').replaceChildren(content)
 $('confirm').textContent=label||''
 $('confirm').hidden=!label
 $('modal').returnValue=''
 return new Promise(resolve=>{
 $('modal').onclose=()=>resolve($('modal').returnValue==='yes')
 $('cancel').onclick=()=>$('modal').close()
 $('confirm').onclick=()=>$('modal').close('yes')
 $('modal').showModal()
 })
}
let persistent=false, expires=0
async function identify(access){
 const response=await fetch('https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress,displayName)',{cache:'no-store',headers:{Authorization:'Bearer '+access}})
 if(!response.ok)throw Error('Cannot read the Google account. Check Drive API access.')
 const {user}=await response.json()
 if(!user?.permissionId)throw Error('Could not identify the Drive account.')
 if(account&&account.permissionId!==user.permissionId){
  token=null
  location.reload()
  throw Error('Account changed. Choose your folders again.')
 }
 account=user
 token=access
}
function showWorkspace(){
 $('account').textContent=account.emailAddress||account.displayName||'Google Drive'
 $('notice').textContent=''

 $('welcome').hidden=true
 $('workspace').hidden=false
 say(window.showDirectoryPicker?'Choose a folder on each side.':unsupported)
}
async function renew(){
 const response=await fetch('/auth/token',{method:'POST',cache:'no-store'})
 if(response.status===401){
  token=null
  $('workspace').hidden=true
  $('welcome').hidden=false
  return false
 }
 if(!response.ok)throw Error('Could not refresh Google access. Check your connection.')
 const data=await response.json()
 await identify(data.token)
 expires=Date.now()+1000*(data.seconds-90)
 return true
}
$('switch').onclick=()=>{
 $('signin').requestSubmit()
}
$('login').onclick=()=>run(async()=>{
 if(persistent){
  const response=await fetch('/auth/logout',{method:'POST'})
  if(!response.ok)throw Error('Sign-out failed. Try again online.')
 }
 location.replace('/')
})
async function initialize(){
 const failed=location.search.includes('login=failed')
 history.replaceState(null,'',location.pathname)
 const notice=message=>$('notice').textContent=message
 const start=$('start')
 const config=await fetch('/auth/config',{cache:'no-store'})
 persistent=config.ok&&config.headers.get('content-type')?.includes('application/json')&&(await config.json()).configured
 start.disabled=false
 if(persistent){
  start.textContent='Continue with Google'
  notice(failed?'Google sign-in failed. Check Drive permissions and try again.':'Stay signed in on this device for up to 30 days.')
  if(!failed&&await renew())showWorkspace()
  return
 }
 $('setup').hidden=false
 $('origin').textContent=location.origin
 $('redirect').textContent=location.origin+'/auth/callback'
 $('client').value=localStorage.client||''
 $('setup').open=!localStorage.client
 $('save').onclick=()=>{
  const id=$('client').value.trim()
  if(!/^[a-z0-9-]+[.]apps[.]googleusercontent[.]com$/i.test(id))return notice('Enter a valid Google Web client ID.')
  localStorage.client=id
  location.reload()
 }
 start.textContent='Continue with Google'
 notice('Persistent sign-in needs server setup. A client ID enables temporary access.')
 const script=document.createElement('script')
 script.src='https://accounts.google.com/gsi/client'
 document.head.append(script)
 $('signin').onsubmit=e=>{
  e.preventDefault()
  if(!localStorage.client){$('setup').open=true;$('client').focus();return}
  if(!window.google?.accounts)return notice('Google sign-in unavailable. Check your connection and reload.')
  google.accounts.oauth2.initTokenClient({client_id:localStorage.client,scope:'https://www.googleapis.com/auth/drive',prompt:'select_account',callback:async r=>{
   if(!r.access_token)return ($('workspace').hidden?notice:say)('Google sign-in failed.')
   account=token=drive=phone=null
   $('local').textContent=$('remote').textContent='Choose a folder'
   $('cloud').textContent='Browse'
   try{
    await identify(r.access_token)
    showWorkspace()
   }catch(e){
    $('workspace').hidden=true
    $('welcome').hidden=false
    notice(e.message)
   }
  }}).requestAccessToken()
 }
}
const unsupported='Folder access unavailable. Use a supported Chrome browser over HTTPS.'
if(!window.showDirectoryPicker)say(unsupported)
$('pick').onclick=()=>run(async()=>{
 if(!window.showDirectoryPicker)throw Error(unsupported)
 phone=await showDirectoryPicker({mode:'readwrite'})
 $('local').textContent=phone.name
 say('')
})
const buttons=[...document.querySelectorAll('nav button')]
buttons.forEach((b,i)=>b.onclick=()=>{
 mode=i
 buttons.forEach(x=>x.setAttribute('aria-pressed',x===b))
 $('hint').textContent=['Mirror device files to Drive. Extra files in the Drive folder will be deleted.','Mirror Drive files to your device. Extra files in the device folder will be deleted.','Merge both folders. After the first sync, deletions carry across in either direction.'][i]
})
buttons[0].click()
async function request(url,options={},binary=false){
 if(persistent&&Date.now()>=expires&&!await renew())throw Error('Sign in again.')
 if(!token)throw Error('Connect Google first.')
 const r=await fetch(url,{...options,cache:'no-store',headers:{Authorization:'Bearer '+token,...options.headers}})
 if(r.status===401)expires=0
 if(!r.ok)throw Error(r.status===401?'Reconnect Google by reloading.':(await r.json().catch(()=>null))?.error?.message||'Drive error '+r.status)
 return binary?r.blob():r.json()
}
async function list(id,folders=false){
 let pageToken='',all=[]
 do{
 const q="'"+id+"' in parents and trashed=false"+(folders?" and mimeType='"+folder+"'":'')
 const data=await request(api+'?'+new URLSearchParams({q,pageToken,pageSize:1000,fields:'nextPageToken,incompleteSearch,files(id,name,mimeType,size,version)'}))
 if(data.incompleteSearch||!data.files)throw Error('Incomplete Drive listing.')
 all.push(...data.files)
 pageToken=data.nextPageToken
 }while(pageToken)
 return all.sort((a,b)=>a.name.localeCompare(b.name))
}
$('cloud').onclick=()=>run(async()=>{
 const stack=[{id:'root',name:'My Drive'}]
 while(true){
 const here=stack.at(-1),box=document.createElement('div')
 let next
 say('Loading folders…')
 const add=(name,item)=>{
 const b=document.createElement('button')
 b.textContent=name;b.onclick=()=>{next=item;$('modal').close()}
 box.append(b,document.createElement('br'))
 }
 if(stack.length>1)add('↑ Parent folder','up')
 for(const f of await list(here.id,true))add(f.name,f)
 say('')
 if(await ask(here.name,box,stack.length>1?'Use this folder':null)){
 drive=here;$('cloud').textContent='Change';$('remote').textContent=stack.map(x=>x.name).join(' / ');return
 }
 if(!next)return
 if(next==='up')stack.pop();else stack.push(next)
 }
})
const dict=()=>Object.create(null)
async function hash(blob){
 if(blob.size>64*1024*1024)throw Error('File exceeds 64 MiB.')
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('')
}
const read=f=>f.id?request(api+'/'+f.id+'?alt=media',{},true):f.handle.getFile()
async function scan(){
 const left=dict(),right=dict(),dirs=new Map([['',drive.id]]),types=new Map()
 function check(path,isDir){
 const key=path.normalize().toLowerCase(),value=path+isDir
 if(types.has(key)&&types.get(key)!==value)throw Error('Name or folder collision at '+path)
 types.set(key,value)
 }
 async function walk(root,prefix,cloud){
 const entries=[]
 if(cloud)entries.push(...await list(root))
 else for await(const handle of root.values())entries.push({name:handle.name,handle})
 const seen=new Set()
 for(const f of entries){
 const path=prefix+f.name
 if(!f.name||/[\/\\]/.test(f.name)||['.','..'].includes(f.name)||seen.has(f.name))throw Error('Unsafe or duplicate path '+path)
 seen.add(f.name)
 const dir=cloud?f.mimeType===folder:f.handle.kind==='directory'
 check(path,dir)
 if(dir){
 if(cloud)dirs.set(path+'/',f.id)
 await walk(cloud?f.id:f.handle,path+'/',cloud)
 }else{
 if(cloud&&f.mimeType.startsWith('application/vnd.google-apps.'))throw Error('Unsupported Google document or shortcut at '+path)
 if(Number(f.size)>64*1024*1024)throw Error('Over 64 MiB at '+path)
 say('Checking '+path)
 f.hash=await hash(await read(f))
 ;(cloud?right:left)[path]=f
 }
 }
 }
 const meta=await request(api+'/'+drive.id+'?fields=trashed,mimeType')
 if(meta.trashed||meta.mimeType!==folder)throw Error('Drive folder unavailable.')
 await walk(phone,'',false)
 await walk(drive.id,'',true)
 return {left,right,dirs}
}
const json=data=>({headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
async function apply({path,toDrive},{left,right,dirs}){
 const [src,dst]=toDrive?[left[path],right[path]]:[right[path],left[path]]
 const parts=path.split('/'),name=parts.pop()
 const blob=src&&await read(src)
 if((src&&await hash(blob)!==src.hash)||(dst&&await hash(await read(dst))!==dst.hash))throw Error('File changed at '+path)
 if(toDrive){
 if(!src)return request(api+'/'+dst.id,{method:'PATCH',...json({trashed:true})})
 let prefix='',parent=drive.id
 for(const part of parts){
 prefix+=part+'/'
 if(!dirs.has(prefix))dirs.set(prefix,(await request(api,{method:'POST',...json({name:part,mimeType:folder,parents:[parent]})})).id)
 parent=dirs.get(prefix)
 }
 const url=api.replace('/drive/','/upload/drive/')
 if(dst)return request(url+'/'+dst.id+'?uploadType=media',{method:'PATCH',body:blob,headers:{'Content-Type':'application/octet-stream'}})
 const boundary=crypto.randomUUID()
 const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',JSON.stringify({name,parents:[parent]}),'\r\n--'+boundary+'\r\nContent-Type: application/octet-stream\r\n\r\n',blob,'\r\n--'+boundary+'--\r\n'])
 return request(url+'?uploadType=multipart',{method:'POST',body,headers:{'Content-Type':'multipart/related; boundary='+boundary}})
 }
 let dir=phone
 for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:!!src})
 if(!src)return dir.removeEntry(name)
 if(!dst){
 try{await dir.getFileHandle(name);throw Error('File appeared at '+path)}
 catch(e){if(e.name!=='NotFoundError')throw e}
 }
 const handle=dst?.handle||await dir.getFileHandle(name,{create:true})
 const writer=await handle.createWritable()
 await writer.write(blob)
 await writer.close()
}
$('preview').onclick=()=>run(async()=>{
 if(!phone||!drive)throw Error('Choose both folders.')
 if(await phone.requestPermission({mode:'readwrite'})!=='granted')throw Error('Folder permission required.')
 const pairs=await historyFor()||[]
 let index=0
 while(index<pairs.length&&!await phone.isSameEntry(pairs[index].phone))index++
 const base=Object.assign(dict(),pairs[index]?.hashes)
 let state=await scan()
 const actions=plan(state.left,state.right,mode,base)
 const conflict=actions.some(a=>a.op==='Conflict')
 if(actions.length){
 const pre=document.createElement('pre')
 pre.textContent=[$('account').textContent,phone.name,$('remote').textContent,''].join('\n')+'\n'+(conflict?'Resolve conflicts manually and preview again. Nothing will change.\n\n':'Device deletions are permanent. Drive deletions go to Trash. Replacements overwrite files.\n\n')+actions.map(a=>a.op+' · '+a.path).join('\n')
 say(actions.length+' changes found.')
 if(!await ask('Review '+actions.length+' changes',pre,conflict?null:'Apply changes'))return
 const signature=s=>JSON.stringify([s.left,s.right].map(files=>Object.keys(files).sort().map(k=>[k,files[k].hash,files[k].id])))
 const fresh=await scan()
 if(signature(state)!==signature(fresh))throw Error('Folders changed.')
 state=fresh
 for(const a of actions){
 say(a.op+' · '+a.path)
 await apply(a,state)
 }
 state=await scan()
 if(plan(state.left,state.right,0).length)throw Error('Folders still differ.')
 }
 const hashes=Object.fromEntries(Object.entries(state.left).map(([k,f])=>[k,f.hash]))
 pairs[index]={phone,hashes}
 await historyFor(pairs)
 say('In sync · '+Object.keys(hashes).length+' files · '+new Date().toLocaleTimeString())
})
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js')


initialize().catch(()=>{$('notice').textContent='Unable to verify sign-in. Check your connection and reload.'})
