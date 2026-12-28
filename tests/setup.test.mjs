import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {parseEnv} from 'node:util'
import {configure,deployedOrigin} from '../scripts/setup-google.mjs'
import {build} from '../scripts/build.mjs'

const origin='https://relay.my-team.workers.dev'
assert.equal(deployedOrigin('Published\n  '+origin+'\n','relay'),origin)
assert.throws(()=>deployedOrigin(origin,'other'))
const dir=mkdtempSync(join(tmpdir(),'relay-'))
const file=join(dir,'.dev.vars'),client=join(dir,'client.json')
const local='http://localhost:8787'
writeFileSync(client,JSON.stringify({web:{client_id:'fake.apps.googleusercontent.com',client_secret:'fake',redirect_uris:[origin,local].map(s=>s+'/auth/callback')}}))
try{
 configure(local,client,true,assert.fail,file)
 assert.throws(()=>build(dir),/Unexpected build entry/)
 const values=parseEnv(readFileSync(file,'utf8'))
 assert.equal(Buffer.from(values.SESSION_KEY,'base64').length,32)
 assert.throws(()=>configure(local,client,true,assert.fail,file),{code:'EEXIST'})
 assert.deepEqual(parseEnv(readFileSync(file,'utf8')),values)
 let saved={}
 const run=(action,input)=>{
  if(action==='list')return JSON.stringify(Object.keys(saved).map(name=>({name})))
  assert.equal(action,'bulk')
  saved=JSON.parse(input)
 }
 configure(origin,client,false,run)
 assert.equal(Buffer.from(saved.SESSION_KEY,'base64').length,32)
 assert.notEqual(saved.SESSION_KEY,values.SESSION_KEY)
 configure(origin,client,false,run)
 assert.equal(saved.SESSION_KEY,undefined)
 assert.equal(saved.GOOGLE_CLIENT_SECRET,'fake')
 console.log('Independent local and hosted keys, repeat setup and URL checks passed')
}finally{
 unlinkSync(file)
 unlinkSync(client)
 rmdirSync(dir)
}
