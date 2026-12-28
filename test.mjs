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
