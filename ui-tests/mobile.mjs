import {JSDOM} from 'jsdom'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {mobileFolders} from '../web/mobile.mjs'
const {window}=new JSDOM(readFileSync(new URL('../web/index.html',import.meta.url),'utf8'),{url:'https://relay.test'})
globalThis.window=window
globalThis.document=window.document
Object.defineProperty(globalThis,'navigator',{value:window.navigator,configurable:true})
let storageCalls=0
navigator.storage={getDirectory:async()=>{storageCalls++;throw Error('Browser storage accessed')}}
const items=[{id:'1',name:'notes.txt',webContentLink:'https://drive.google.com/download/1'}]
let body
const picker=mobileFolders(async(title,box)=>{
 body=box
 return new Promise(resolve=>{document.getElementById('modal').close=resolve})
})
const folder={name:'Existing folder',kind:'directory'}
window.showDirectoryPicker=async options=>{
 assert.equal(options.mode,'readwrite')
 return folder
}
for(const coarse of [false,true]){
 window.matchMedia=()=>({matches:coarse})
 assert.equal(await picker.pick(),folder)
 const incoming=picker.downloads(items,'PC')
 body.querySelector('button').click()
 assert.equal(await incoming,folder)
}
window.showDirectoryPicker=async()=>{throw new DOMException('denied','NotAllowedError')}
const denied=picker.downloads(items,'PC')
await body.querySelector('button').onclick()
assert(body.querySelector('details').open)
document.getElementById('modal').close()
assert.equal(await denied,undefined)
delete window.showDirectoryPicker
const fallback=picker.downloads(items,'PC')
assert(body.querySelector('button').hidden)
assert(body.querySelector('details').open)
assert.equal(body.querySelector('a').href,items[0].webContentLink)
const done=body.querySelector('details button')
assert(done.hidden)
body.querySelector('a').onclick()
assert(!done.hidden)
done.click()
assert.equal(await fallback,'manual')
assert.equal(storageCalls,0)
console.log('Native desktop and touch pickers, permission denial and Drive downloads passed')