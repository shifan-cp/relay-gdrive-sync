import assert from 'node:assert/strict'
import {byteRate} from '../web/queue.mjs'
let sampleTime=0
const meter=byteRate(()=>sampleTime)
sampleTime=2000
assert.equal(meter(2097152),'1.0 MB/s')
sampleTime=3000
assert.equal(meter(2098176),'1.0 KB/s')
assert.equal(meter(0),'')
import {createHash} from 'node:crypto'
import {chunk,fileDigest,presence,uploadChunks,uploadQueue,limit,ranges,streamDigest} from '../web/queue.mjs'
import {deliver} from '../web/transfer.mjs'

const tick=()=>new Promise(resolve=>setImmediate(resolve))
const signal=new AbortController().signal
const data=new Uint8Array(65*1024**2+37).fill(9)
const source=new Blob([data])
const expected=createHash('sha256').update(data).digest('hex')
assert.equal(await fileDigest(source),expected)
assert.equal(await fileDigest(new Blob()),createHash('sha256').digest('hex'))
assert.match(presence(100,150),/Recently online/)
assert.match(presence(100,200000),/Likely offline/)
assert.match(presence(undefined),/unknown/)

const session={},uploaded=[]
let opened=0,interrupted=false,received=0
const open=async()=>{
 opened++
 return new Response(null,{headers:{location:'https://www.googleapis.com/upload/test'}})
}
async function request(url,{body,headers}){
 const range=headers['Content-Range']
 if(!range.includes('*')){
  if(received===chunk&&!interrupted){interrupted=true;throw new TypeError('lost connection')}
  assert.equal(range,'bytes '+received+'-'+(received+body.size-1)+'/'+source.size)
  assert(body.size<=chunk)
  received+=body.size
  uploaded.push(body)
 }else assert.equal(range,'bytes */'+source.size)
 if(received===source.size)return Response.json({id:'done'})
 return new Response(null,{status:308,headers:{range:'bytes=0-'+(received-1)}})
}
const upload=()=>uploadChunks(session,source,open,request,()=>{},signal)
await assert.rejects(upload(),/lost connection/)
assert.equal((await upload()).id,'done')
assert.equal(opened,1)
assert.equal(await fileDigest(new Blob(uploaded)),expected)

let calls=0
const downloaded=await streamDigest(source.size,async(start,end)=>{
 if(++calls===2)throw new TypeError('offline')
 if(calls===3)assert.equal(start,chunk)
 return source.slice(start,end+1)
},()=>{},signal)
assert.equal(downloaded,expected)
const events=[]
await assert.rejects(deliver({name:'bad.bin',id:'bad',size:chunk+1,appProperties:{
 kind:'parcel',protocol:'relay-transfer-1',target:'pc',digest:expected
}},{
 async getFileHandle(name,options){
  if(!options?.create)throw new DOMException('missing','NotFoundError')
  return {createWritable:async()=>({close:async()=>events.push('close'),abort:async()=>events.push('abort')})}
 }
},{device:'pc',stream:async()=> '0'.repeat(64),confirm:async()=>events.push('receipt')}),/verification/)
assert.deepEqual(events,['abort'])

let online=false,running=0,peak=0
const waiting=new Map()
const queue=uploadQueue(async(job,item,signal)=>{
 signal.throwIfAborted()
 running++
 peak=Math.max(peak,running)
 try{
  await new Promise((resolve,reject)=>{
   waiting.set(job.title,resolve)
   signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
  })
 }finally{running--}
},()=>{},()=>online)
const add=title=>queue.add({title,items:[{file:source}]})
const a=add('Camera'),b=add('Documents'),c=add('Other')
assert.equal(a.state,'Queued')
online=true
queue.reconnect()
await tick()
assert.equal(running,2)
assert.equal(c.state,'Queued')
queue.stop(a)
await tick()
assert.equal(a.state,'Paused')
assert.equal(c.state,'Uploading')
queue.stop(c,true)
queue.resume(a)
await tick()
waiting.get('Camera')()
waiting.get('Documents')()
await tick()
assert.equal(peak,2)
assert.equal(a.state,'Uploaded')
assert.equal(b.state,'Uploaded')
assert.equal(c.state,'Cancelled')
assert.equal(c.items.length,0)
let attempts=0
const order=[]
const retry=uploadQueue(async(job,item)=>{
 order.push(item.name)
 if(++attempts===2)throw new TypeError('disconnected')
},()=>{},()=>true)
const folder=retry.add({items:['one','two','three'].map(name=>({name,file:source}))})
await tick()
assert.equal(folder.state,'Retrying')
assert.equal(folder.done,1)
retry.reconnect()
await tick()
assert.equal(folder.state,'Uploaded')
assert.deepEqual(order,['one','two','two','three'])
assert.equal(folder.bytes,source.size*3)

const files=new Map([['photo.jpg','original']])
const dir={async getFileHandle(name,options){
 if(!files.has(name)&&!options?.create)throw new DOMException('missing','NotFoundError')
 const parts=[]
 return {getFile:async()=>files.get(name),createWritable:async()=>({
  write:async file=>{assert(file.size<=chunk);parts.push(file)},close:async()=>files.set(name,new Blob(parts))
 })}
}}
await deliver({name:'photo.jpg',id:'1234',size:source.size,appProperties:{
 kind:'parcel',protocol:'relay-transfer-1',target:'pc',digest:expected
}},dir,{device:'pc',copy:true,hash:fileDigest,stream:writer=>streamDigest(source.size,async(start,end)=>source.slice(start,end+1),()=>{},signal,writer),confirm:async()=>{}})
assert.equal(files.get('photo.jpg'),'original')
assert.equal(await fileDigest(files.get('photo (Relay 1234).jpg')),expected)

assert.equal(limit,100*1024**3)
await assert.rejects(fileDigest({size:limit+1}),/100 GiB/)
await assert.rejects(ranges(limit+1,null,signal).next(),/Invalid transfer size/)
let position=0
for await(const block of ranges(limit,async(start,end)=>{
 assert.equal(start,position)
 assert(end<limit)
 return {size:end-start+1}
},signal)){
 assert.equal(block.size,chunk)
 position+=block.size
}
assert.equal(position,limit)
position=0
const virtual={size:limit,slice(start,end){
 assert.equal(start,position)
 assert(end<=limit)
 return {size:end-start}
}}
const result=await uploadChunks({},virtual,open,async(url,{body,headers})=>{
 assert.equal(body.size,chunk)
 assert.equal(headers['Content-Range'],'bytes '+position+'-'+(position+chunk-1)+'/'+limit)
 position+=chunk
 return position===limit?Response.json({id:'large'}):new Response(null,{status:308,headers:{range:'bytes=0-'+(position-1)}})
},()=>{},signal)
assert.equal(result.id,'large')
assert.equal(position,limit)
console.log('100 GiB upload and download range boundaries passed')
console.log('Large file verification, interrupted transfers, parallel queue controls, presence and keep-both checks passed')
