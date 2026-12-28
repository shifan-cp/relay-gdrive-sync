import {JSDOM} from 'jsdom'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {mobileFolders} from '../web/mobile.mjs'
const {window}=new JSDOM(readFileSync(new URL('../web/index.html',import.meta.url),'utf8'),{url:'https://relay.test'})
globalThis.window=window
globalThis.document=window.document
Object.defineProperty(globalThis,'navigator',{value:window.navigator,configurable:true})
function dir(name){
 const entries=new Map()
 return {name,kind:'directory',values:()=>entries.values(),async getDirectoryHandle(n){
  if(!entries.has(n))entries.set(n,dir(n))
  return entries.get(n)
 }}
}
const root=dir('root')
navigator.storage={getDirectory:async()=>root}
let count=0
const ask=async(title,body,label)=>{
 if(count++===0){
  assert.equal(label,null)
  body.querySelector('input').value='Mobile'
  const done=new Promise(res=>{document.getElementById('modal').close=()=>res(false)})
  body.querySelector('button').click()
  return done
 }
 assert.equal(label,'Use this folder')
 assert(title.includes('Mobile'))
 return true
}
const picker=mobileFolders(ask,()=> 'testAccount')
const chosen=await picker.pick()
assert.equal(chosen.name,'Mobile')
assert.equal(count,2)
console.log('Mobile fallback dialog passed without native folder picker')
window.matchMedia=()=>({matches:true})
window.showDirectoryPicker=async()=>dir('Phone')
count=0
document.getElementById('preferRelay').checked=false
const native=mobileFolders(async(title,body,label)=>{
 assert.equal(label,'Use this folder')
 if(count++===0){
  assert.equal(title,'Phone')
  body.querySelector('input').value='Transfer'
  const done=new Promise(res=>{document.getElementById('modal').close=()=>res(false)})
  body.querySelector('button').click()
  return done
 }
 assert.equal(title,'Phone / Transfer')
 return true
},()=> 'testAccount')
assert.equal((await native.pick()).name,'Transfer')
console.log('Mobile authorized folder creation and selection passed')
