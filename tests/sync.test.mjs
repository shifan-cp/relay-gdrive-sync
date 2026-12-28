import {plan} from '../web/plan.mjs'
import assert from 'node:assert/strict'
const files=h=>h?{'sub/file':{hash:h}}:{}
let count=0
for(const mode of [0,1,2])
for(const old of [undefined,'A'])
for(const l of [undefined,'A','B'])
for(const r of [undefined,'A','C']){
 const actions=plan(files(l),files(r),mode,{'sub/file':old})
 assert.equal(actions.length,Number(l!==r))
 if(l!==r){
 const a=actions[0]
 if(mode===2&&l!==old&&r!==old)assert.equal(a.op,'Conflict')
 else{
 const up=mode===0||(mode===2&&l!==old)
 assert.equal(a.toDrive,up)
 assert.equal(a.op.startsWith('Delete'),!(up?l:r))
 assert.equal(a.op.startsWith('Replace'),Boolean(l&&r))
 }
 }
 count++
}
console.log(count+' sync cases passed')

import {parallel,independent,separateInbox} from '../web/jobs.mjs'
let active=0,peak=0
const result=await parallel([1,2,3,4],async n=>{
 peak=Math.max(peak,++active)
 await new Promise(resolve=>setTimeout(resolve,5))
 active--
 if(n===2)throw Error('failed')
 return n*2
})
assert.equal(peak,2)
assert.deepEqual(result,[2,{error:'failed'},6,8])
function job(path,id,children=[]){
 return {title:path,phone:{path,async resolve(other){
  return other.path===path?[]:other.path.startsWith(path+'/')?['child']:null
 }},dirs:new Map([id,...children].map(k=>[k,k])),drive:{id}}
}
const a=job('camera','photos',['vacation'])
await independent([a,job('docs','work')])
for(const b of [job('camera','work'),job('camera/raw','work'),job('docs','photos'),job('docs','vacation')]){
 await assert.rejects(independent([a,b]),/overlapping/)
 await assert.rejects(independent([b,a]),/overlapping/)
}
for(const path of ['camera','camera/raw']){
 const inbox=job(path,'work')
 await assert.rejects(separateInbox([a],[{label:path,handle:inbox.phone}]),/overlaps/)
 await assert.rejects(separateInbox([inbox],[{label:'camera',handle:a.phone}]),/overlaps/)
}
await separateInbox([a],[{label:'other',handle:job('other','other').phone}])
console.log('Parallel execution, failure handling and folder overlap checks passed')

import {deliver,confirmedDelivery} from '../web/transfer.mjs'
import {createHash} from 'node:crypto'
const digest=x=>createHash('sha256').update(x).digest('hex')
const parcel={id:'temporary',name:'docs/file.txt',size:4,appProperties:{
 protocol:'relay-transfer-1',kind:'parcel',digest:digest('data'),target:'pc'
}}
function fixture({existing,download='data',badWrite=false,ack=true}={}){
 const events=[]
 let saved=existing
 const dir={
  getDirectoryHandle:async()=>dir,
  async getFileHandle(name,opts){
   if(saved===undefined&&!opts?.create)throw new DOMException('missing','NotFoundError')
   return {
    getFile:async()=>{events.push('read');return saved},
    createWritable:async()=>({
     write:async v=>{events.push('write');saved=badWrite?'bad':v},
     close:async()=>events.push('close')
    })
   }
  }
 }
 const io={device:'pc',hash:digest,download:async()=>download,
  confirm:async()=>{events.push('receipt');if(!ack)throw Error('offline')},
  remove:async()=>events.push('delete')}
 return {events,receive:(file=parcel)=>deliver(file,dir,io)}
}
const good=fixture()
await good.receive()
assert.deepEqual(good.events,['write','close','read','receipt','delete'])
const retry=fixture({existing:'data'})
await retry.receive()
assert.deepEqual(retry.events,['read','receipt','delete'])
for(const options of [{existing:'mine'},{badWrite:true},{download:'broken'},{ack:false}]){
 const f=fixture(options)
 await assert.rejects(f.receive())
 assert(!f.events.includes('delete'))
 if(options.existing)assert(!f.events.includes('write'))
}
for(const name of ['../file','a//b','/unsafe']){
 const f=fixture()
 await assert.rejects(f.receive({...parcel,name}))
 assert.equal(f.events.length,0)
}
console.log('Receipt ordering, retries, conflicts and failed transfer checks passed')

import {address,intendedFor,destinationPath} from '../web/transfer.mjs'
const receiver={id:'desktop',name:'Home PC'}
const registration={name:'home PC',appProperties:{kind:'inbox',device:'desktop'}}
const duplicate={name:'HOME pc',appProperties:{kind:'inbox',device:'other'}}
const waiting={...parcel,appProperties:{...parcel.appProperties,sender:'mobile',target:address(' Home PC ',[],'mobile')}}
assert.equal(intendedFor(waiting,[],receiver),false)
assert.equal(intendedFor(waiting,[registration],receiver),true)
const receipt={name:waiting.name,appProperties:{...waiting.appProperties,kind:'receipt',parcel:waiting.id,target:receiver.id}}
assert.equal(confirmedDelivery(waiting,[registration,receipt],receiver),true)
for(const key of ['digest','sender','target','parcel','protocol']){
 const invalid={...receipt,appProperties:{...receipt.appProperties,[key]:'wrong'}}
 assert.equal(confirmedDelivery(waiting,[registration,invalid],receiver),false)
}
assert.equal(intendedFor(waiting,[registration],{...receiver,id:'other'}),false)
assert.equal(intendedFor(waiting,[registration,duplicate],receiver),false)
assert.throws(()=>address('home pc',[registration,duplicate],'mobile'))
assert.equal(address('home pc',[registration],'mobile'),'desktop')
assert.equal(destinationPath('Trips\\2026','pics/a.jpg'),'Trips/2026/pics/a.jpg')
assert.equal(destinationPath('','a.jpg'),'a.jpg')
for(const path of ['..','/system','x/../y','D:\\Files','//','abc/CON'])assert.throws(()=>destinationPath(path,'a.jpg'))
const created=[]
const directory={
 async getDirectoryHandle(name,options){
  assert.equal(options.create,true)
  created.push(name)
  return directory
 },
 async getFileHandle(){return {getFile:async()=> 'data'}}
}
const order=[]
await deliver({...waiting,name:destinationPath('Photos/Trips','pics/a.jpg')},directory,{
 device:waiting.appProperties.target,hash:digest,confirm:async()=>order.push('receipt'),remove:async()=>order.push('cleanup')
})
assert.deepEqual(created,['Photos','Trips','pics'])
assert.deepEqual(order,['receipt','cleanup'])
console.log('Offline addressing and nested folder delivery checks passed')

import {catalog,resolveInbox,folderPicker} from '../web/folders.mjs'
const mockDir=(name,entries=[])=>({
 name,kind:'directory',queryPermission:async()=> 'granted',
 async *values(){yield* entries}
})
const pcRoots=[
 {id:'first',label:'C: Work',handle:mockDir('Work',[{kind:'file',name:'private.txt'}])},
 {id:'second',label:'D: Photos',handle:mockDir('Photos',[mockDir('Trips',[mockDir('Beach')]),mockDir('Family')])}
]
const snapshot=await catalog(pcRoots)
assert(!JSON.stringify(snapshot).includes('private.txt'))
assert.deepEqual(snapshot.folders[1].children.map(r=>r.name),['Family','Trips'])
const savedPC={folder:pcRoots[0].handle,roots:pcRoots}
const routed={appProperties:{kind:'routed',root:'second'}}
assert.equal(resolveInbox(savedPC,routed),pcRoots[1].handle)
assert.throws(()=>resolveInbox({...savedPC,roots:pcRoots.slice(0,1)},routed))
assert.equal(resolveInbox(savedPC,parcel),pcRoots[0].handle)
const controls=[]
globalThis.Option=class {constructor(text,value){this.text=text;this.value=value}}
globalThis.document={createElement:()=>({setAttribute(){},add(){},focus(){},value:''})}
const browser=folderPicker({replaceChildren(){controls.length=0},append(el){controls.push(el)}},{})
browser.display(snapshot)
for(const [i,value] of ['1','1','0'].entries()){
 controls[i].value=value
 controls[i].onchange()
}
assert.deepEqual(browser.get(),{root:'second',path:['Trips','Beach']})
controls[3].value='create'
controls[3].onchange()
assert.throws(()=>browser.get(),/single folder/)
controls[4].value='../outside'
assert.throws(()=>browser.get(),/single folder/)
controls[4].value='Summer'
assert.deepEqual(browser.get(),{root:'second',path:['Trips','Beach','Summer']})
browser.display({...snapshot,folders:[...snapshot.folders].reverse()},browser.selection())
assert.equal(controls[0].value,'0')
assert.deepEqual(browser.get(),{root:'second',path:['Trips','Beach','Summer']})
browser.display({...snapshot,folders:snapshot.folders.slice(0,1)},browser.selection())
assert.equal(browser.get(),null)
assert.equal(controls.length,1)
browser.reset()
assert.equal(browser.get(),null)
delete globalThis.document
delete globalThis.Option
console.log('Offline folder browser, multi-root routing and missing drive checks passed')

import {deliveryHistory} from '../web/transfer.mjs'
{
 const row=(id,kind,extra={})=>({id,name:id,createdTime:id,appProperties:{kind,sender:'pc',target:'phone',digest:'abc',...extra}})
 const rows=Array.from({length:35},(_,i)=>row('r'+(100+i),'receipt',{parcel:'done'+i}))
 rows.push(row('Phone','inbox',{device:'phone'}),row('a','routed'),row('b','parcel',{target:'name:tablet'}),
  row('c','receipt',{parcel:'a'}),row('d','parcel',{sender:'other',target:'tablet'}))
 const history=deliveryHistory(rows,{id:'pc'})
 assert.equal(history.recent.length,30)
 assert.equal(history.recent[0].name,'r134')
 assert.deepEqual(history.active.map(r=>[r.state,r.route]),[
  ['Waiting','To tablet'],['Verified, cleanup pending','To Phone (phone)']
 ])
 const incoming=deliveryHistory(rows,{id:'phone'})
 assert.equal(incoming.active.length,1)
 assert.equal(incoming.active[0].route,'From pc')
 assert.equal(deliveryHistory(rows,{id:'unrelated'}).recent.length,0)
 console.log('Transfer history, device visibility and receipt grouping passed')
}

import {bridgeSettings} from '../web/plan.mjs'
for(const mode of [0,1,2]){
 for(const old of [undefined,'A']){
  const base={'sub/file':old}
  const left=plan(files('A'),{},mode,base,false)
  const right=plan({},files('A'),mode,base,false)
  assert.deepEqual(left.map(a=>a.op),mode===1?[]:['Create on Drive'])
  assert.deepEqual(right.map(a=>a.op),mode===0?[]:['Create on device'])
  assert.equal(plan(files('A'),files('B'),mode,{},false)[0].op,mode===2?'Conflict':mode===0?'Replace on Drive':'Replace on device')
 }
 const p={left:'pc-1',right:'pc-2',flow:String(mode),revision:'r1',erase:'no'}
 const left=bridgeSettings(p,p.left),right=bridgeSettings(p,p.right)
 assert.equal(left.mode,mode)
 assert.equal(right.mode,mode===2?2:1-mode)
 assert.equal(right.waiting,mode===0)
 assert.equal(left.waiting,mode===1)
 assert.throws(()=>bridgeSettings(p,'wrong'))
 p.published='r1'
 assert.equal(bridgeSettings(p,p.right).waiting,false)
 p.revision='r2'
 p.erase='yes'
 assert.equal(bridgeSettings(p,p.right).waiting,mode===0)
 assert.equal(left.deletes,false)
 assert.equal(bridgeSettings(p,p.left).deletes,true)
}
console.log('Direction, deletion policy, first sync and settings snapshot checks passed')

import {driveQuery,canCreateIn,newDriveFolder} from '../web/folders.mjs'
assert.match(driveQuery(null,true),/^sharedWithMe = true and trashed=false and mimeType=/)
assert.match(driveQuery(null,true,true),/^starred = true and trashed=false and mimeType=/)
assert.equal(driveQuery('parent',false),"'parent' in parents and trashed=false")
assert.equal(canCreateIn({id:null}),false)
assert.equal(canCreateIn({id:'root'}),true)
const sharedParent={id:'other-owner',capabilities:{canAddChildren:true}}
assert.deepEqual(newDriveFolder(sharedParent,'  Project files  ',[]),{
 name:'Project files',mimeType:'application/vnd.google-apps.folder',parents:['other-owner']
})
assert.throws(()=>newDriveFolder({id:'read-only'},'Folder',[]),/Editor/)
assert.throws(()=>newDriveFolder(sharedParent,'docs',[{name:'Docs'}]),/exists/)
for(const name of ['','..','notes/sub','a\\b'])assert.throws(()=>newDriveFolder(sharedParent,name,[]))
console.log('Drive picker query, parent selection and folder creation checks passed')
