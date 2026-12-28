import assert from 'node:assert/strict'
import {staging,complete} from '../web/staging.mjs'
import {importFiles,folderFiles} from '../web/mobile.mjs'

const api='https://www.googleapis.com/drive/v3/files'
const calls=[]
let stage,children=[],live
const storage=staging(api,async(url,options={})=>{
 const body=options.body&&JSON.parse(options.body)
 calls.push({url,method:options.method,body})
 if(options.method==='POST'){
  stage={...body,id:'temporary',ownedByMe:true}
  return stage
 }
 if(url.startsWith(api+'/payload?'))return live
 if(!options.method)return {files:children}
})
const job={id:'batch',sender:'phone',parent:'personal-folder',total:2}
assert.equal(await storage.begin(job),'temporary')
assert.equal(await storage.begin(job),'temporary')
assert.deepEqual(stage.parents,['personal-folder'])
assert.equal(calls.length,1)
const receipt=part=>({appProperties:{...stage.appProperties,kind:'receipt',stage:stage.id,part,parcel:'file'+part,target:'pc',digest:'a'.repeat(64)}})
const one=receipt('1'),two=receipt('2')
const rows=[stage,one,two]
assert(!complete(stage,[one,one]))
assert(complete(stage,rows))
await storage.cleanup([stage,one],'pc')
await storage.cleanup(rows,'other')
assert.equal(calls.length,1)
children=[{id:'user-file'}]
await storage.cleanup(rows,'pc')
assert(!calls.some(c=>c.method==='PATCH'))
children=[]
await storage.cleanup(rows,'pc')
assert.equal(calls.at(-1).url,api+'/temporary')
assert.deepEqual(calls.at(-1).body,{trashed:true})
const item={id:'payload',name:'docs/test',appProperties:{...one.appProperties,kind:'parcel'}}
live={...item,ownedByMe:true,parents:['temporary'],sha256Checksum:'b'.repeat(64)}
await assert.rejects(storage.remove(item),/untouched/)
live.sha256Checksum=item.appProperties.digest
live.parents=['moved']
await assert.rejects(storage.remove(item),/untouched/)
assert(!calls.some(c=>c.method==='DELETE'))
live.parents=['temporary']
await storage.remove(item)
assert.equal(calls.at(-1).url,api+'/payload')
assert.equal(calls.at(-1).method,'DELETE')

const saved=new Map()
const dir=prefix=>({
 getDirectoryHandle:async name=>dir(prefix+name+'/'),
 async getFileHandle(name,opts){
  const key=prefix+name
  if(!opts?.create&&!saved.has(key))throw new DOMException('missing','NotFoundError')
  return {createWritable:async()=>({write:async f=>saved.set(key,f),close:async()=>{}})}
 }
})
const root=dir('')
const original={webkitRelativePath:'Phone/Work/task.txt'}
assert.deepEqual(await importFiles(root,[original,{name:'notes'}]),{copied:2,skipped:0})
assert.deepEqual(await importFiles(root,[{...original}]),{copied:0,skipped:1})
assert.equal(saved.get(original.webkitRelativePath),original)
await assert.rejects(importFiles(root,[{webkitRelativePath:'../not-allowed'}]))
const nested={name:'Reports',kind:'directory',async *values(){
 yield {name:'2026',kind:'directory',async *values(){
  yield {name:'summary.txt',kind:'file',getFile:async()=>original}
 }}
}}
assert.deepEqual(await folderFiles(nested),[{file:original,path:'Reports/2026/summary.txt'}])
console.log('Mobile folder imports, nested source paths and verified temporary Drive cleanup passed')
