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
