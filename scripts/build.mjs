import {mkdirSync,copyFileSync,readdirSync,lstatSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'

const docs=['README.md','relay-send.png','relay-receive.png']
const assets=[...docs,'index.html','app.mjs','plan.mjs','jobs.mjs','transfer.mjs','queue.mjs','mobile.mjs','staging.mjs','sha256.mjs','folders.mjs','manifest.webmanifest','sw.js','192.png','512.png','privacy.html','terms.html','_headers']
export function build(dir=fileURLToPath(new URL('../dist/',import.meta.url))){
 mkdirSync(dir,{recursive:true})
 if(!lstatSync(dir).isDirectory())throw Error('Use a regular build directory.')
 for(const name of readdirSync(dir)){
  const entry=lstatSync(join(dir,name))
  if(!assets.includes(name)||!entry.isFile()||entry.nlink!==1)
   throw Error('Unexpected build entry. Move it outside the deployment directory before building: '+name)
 }
 for(const file of assets)copyFileSync(new URL(docs.includes(file)?'../'+file:'../web/'+file,import.meta.url),join(dir,file))
}
if(import.meta.main)build()
