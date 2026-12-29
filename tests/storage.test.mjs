import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import worker from '../server/worker.mjs'
import { setupHandler, exchange } from '../scripts/setup-storage.mjs'

const local = 'http://127.0.0.1:49173'
const redirect = 'https://relay.example/auth/storage-callback'
const client = {client_id:'test',client_secret:'fake'}
const callback = query => worker.fetch(new Request(redirect+'?'+query),{})
assert.equal((await callback('state=bad&code=fake')).status,400)
let saved, done = false
const authorize = async (app,uri,code,verifier) => {
  assert.equal(code,'fake')
  assert.equal(uri,redirect)
  assert.equal(verifier.length,43)
  let step=0
  return exchange(app,uri,code,verifier,async(url,options)=>{
    if (++step===1) {
      assert.equal(options.body.get('code_verifier'),verifier)
      return Response.json({refresh_token:'test',scope:'https://www.googleapis.com/auth/drive.file'})
    }
    if (step===2) {
      assert.equal(options.body.get('grant_type'),'refresh_token')
      return Response.json({access_token:'test'})
    }
    assert.equal(options.headers.Authorization,'Bearer test')
    return Response.json({user:{emailAddress:'test@example.invalid'}})
  })
}
await assert.rejects(exchange(client,redirect,'x','y',async()=>Response.json({})),/offline/)
const handler=setupHandler(client,redirect,()=>{done=true},authorize,s=>{saved=s})
async function call(url,method='GET',origin=local) {
  const response=Object.assign(new EventEmitter(),{
    status:200,headers:{},setHeader(k,v){this.headers[k]=v},writeHead(status,headers){this.status=status;this.location=headers?.Location},
    end(text){this.text=text;this.emit('finish')}
  })
  await handler({url,method,headers:{origin,host:new URL(local).host}},response)
  return response
}
const page=await call('/')
assert.equal(page.headers['Referrer-Policy'],'same-origin')
const start=page.text.match(/action="([^"]+)"/)[1]
const omitted=await call(start,'POST','null')
assert.equal(omitted.status,403)
assert.match(omitted.text,/browser origin/)
assert.match((await call('/start/old','POST')).text,/current setup page/)
assert.equal((await call(start,'POST','https://other.test')).status,403)
const google=new URL((await call(start,'POST')).location)
assert.equal(google.searchParams.get('code_challenge_method'),'S256')
assert.equal(google.searchParams.get('scope'),'https://www.googleapis.com/auth/drive.file')
assert(!google.searchParams.has('client_secret'))
const forwarded=await callback('code=fake&state='+google.searchParams.get('state')+'&next=https://bad.example/')
const target=new URL(forwarded.headers.get('location'))
assert.equal(target.origin,local)
assert(!target.searchParams.has('next'))
assert.equal((await call('/return?state=bad&code=fake')).status,403)
const path=target.pathname+target.search
assert.equal((await call(path)).location,'/review')
assert.equal((await call(path)).status,403)
const review=await call('/review')
assert.equal(review.headers['Referrer-Policy'],'same-origin')
assert(!saved)
const save=review.text.match(/action="([^"]+)"/)[1]
assert.equal((await call(save,'POST','https://other.test')).status,403)
assert(!saved)
await call(save,'POST')
assert(done)
assert.deepEqual(Object.keys(saved).sort(),['STORAGE_CLIENT_ID','STORAGE_CLIENT_SECRET','STORAGE_REFRESH_TOKEN'])
assert.equal((await call(save,'POST')).status,403)
console.log('Storage setup callback, renewal, local confirmation and secret isolation passed')
