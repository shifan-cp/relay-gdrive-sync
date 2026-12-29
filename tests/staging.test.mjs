import assert from 'node:assert/strict'
import {staging} from '../web/staging.mjs'
import {folderFiles} from '../web/mobile.mjs'

const api='https://www.googleapis.com/drive/v3/files'
const calls=[]
let stage
const storage=staging(api,async(url,options={})=>{
 const body=options.body&&JSON.parse(options.body)
 calls.push({url,method:options.method,body})
 if(options.method==='POST'){
  stage={...body,id:'temporary',ownedByMe:true}
  return stage
 }
})
const job={id:'batch',sender:'phone',parent:'personal-folder',total:2}
assert.equal(await storage.begin(job),'temporary')
assert.equal(await storage.begin(job),'temporary')
assert.deepEqual(stage.parents,['personal-folder'])
assert.equal(calls.length,1)
assert.equal(storage.remove,undefined)
assert.equal(storage.cleanup,undefined)
assert.equal(stage.appProperties.kind,'stage')

const original={name:'summary.txt'}
const nested={name:'Reports',kind:'directory',async *values(){
 yield {name:'2026',kind:'directory',async *values(){
  yield {name:'summary.txt',kind:'file',getFile:async()=>original}
 }}
}}
assert.deepEqual(await folderFiles(nested),[{file:original,path:'Reports/2026/summary.txt'}])
console.log('Nested source paths and retained Drive storage passed')
