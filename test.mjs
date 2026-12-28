import {plan} from './plan.mjs'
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

import {parallel,independent} from './jobs.mjs'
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
console.log('Parallel execution, failure handling and folder overlap checks passed')

import {deliver} from './transfer.mjs'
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
