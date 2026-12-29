import { limit as maxBytes, chunk } from '../web/limits.mjs'

const files = 'https://www.googleapis.com/drive/v3/files'
const retention = 72 * 60 * 60 * 1000
const storeKind = 'relay-temp-v1'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const safeId = /^[a-zA-Z0-9_-]{1,120}$/
const headers = { 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' }
const fail = (status,stage) => Response.json({ unavailable:true }, { status,
  headers:stage?{...headers,'X-Relay-Stage':stage}:headers })
class StorageFailure extends Error {
  constructor(stage) { super(); this.stage=stage }
}
const ok = data => Response.json(data,{headers})
const identity = token => ({Authorization:'Bearer '+token})
let cache

export function enabled(env) {
  return !!(env.STORAGE_ENABLED==='true' && env.STORAGE_CLIENT_ID &&
    env.STORAGE_CLIENT_SECRET && env.STORAGE_REFRESH_TOKEN)
}

async function storageToken(env) {
  if (cache?.until>Date.now() && cache.refresh===env.STORAGE_REFRESH_TOKEN) return cache.token
  const result=await fetch('https://oauth2.googleapis.com/token',{
    // Workers at our compatibility date reject redirect: 'error'. Never
    // follow a redirect with credentials. The !ok check rejects all 3xx.
    method:'POST',redirect:'manual',body:new URLSearchParams({
      grant_type:'refresh_token',client_id:env.STORAGE_CLIENT_ID,
      client_secret:env.STORAGE_CLIENT_SECRET,refresh_token:env.STORAGE_REFRESH_TOKEN
    })
  })
  if (!result.ok) throw new StorageFailure('renew')
  const data=await result.json()
  if (!data.access_token) throw new StorageFailure('renew')
  cache={refresh:env.STORAGE_REFRESH_TOKEN,token:data.access_token,until:Date.now()+1000*(data.expires_in-120)}
  return data.access_token
}

async function drive(url,token,options={}) {
  const result=await fetch(url,{...options,redirect:'manual',headers:{...identity(token),...options.headers}})
  if(result.status===401)cache=null
  return result
}

async function list(token,q,fields) {
  const query=new URLSearchParams({q:'trashed=false and '+q,fields:'nextPageToken,incompleteSearch,files('+fields+')',pageSize:1000})
  const response=await drive(files+'?'+query,token)
  if (!response.ok) throw new StorageFailure('list')
  const rows=await response.json()
  if(rows.incompleteSearch||!rows.files)throw new StorageFailure('list')
  return rows
}

async function rootFolder(token) {
  const props={kind:'relay-temp-folder-v1'}
  const existing=await list(token,"appProperties has { key='kind' and value='relay-temp-folder-v1' }",'id,ownedByMe,shared')
  const found=existing.files.find(row=>row.ownedByMe && row.shared===false)
  if(found)return found.id
  const created=await drive(files+'?fields=id',token,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:'Relay temporary uploads',mimeType:'application/vnd.google-apps.folder',appProperties:props})
  })
  if(!created.ok)throw new StorageFailure('folder')
  return (await created.json()).id
}

async function folder(token,owner,batch) {
  const kind='relay-batch-folder-v1'
  const existing=await list(token,"appProperties has { key='kind' and value='"+kind+"' } and appProperties has { key='batch' and value='"+batch+"' }",
    'id,ownedByMe,shared,mimeType,appProperties')
  const mimeType='application/vnd.google-apps.folder'
  const found=existing.files.find(f=>f.ownedByMe && f.shared===false && f.mimeType===mimeType &&
    f.appProperties?.owner===owner && f.appProperties.batch===batch)
  if(found)return found.id
  const parent=await rootFolder(token)
  if(!parent)throw new StorageFailure('folder')
  const timestamp=new Date().toISOString().slice(0,19).replace('T',' ').replaceAll(':','-')
  const created=await drive(files+'?fields=id',token,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({name:batch+' · '+timestamp+' UTC',mimeType,parents:[parent],
      appProperties:{kind,owner,batch}})
  })
  if(!created.ok)throw new StorageFailure('folder')
  return (await created.json()).id
}

// Only tagged, operator-owned file payloads can expire. Never trash a folder
// recursively, since it might also contain files added outside Relay.
export async function expireStorage(env,now=Date.now()) {
  if(!enabled(env))return 0
  const token=await storageToken(env)
  const cutoff=now-retention
  const q="appProperties has { key='kind' and value='"+storeKind+"' } and createdTime <= '"+new Date(cutoff).toISOString()+"'"
  const rows=await list(token,q,'id,createdTime,ownedByMe,mimeType,appProperties')
  let count=0, failures=0
  for(const file of rows.files) {
    const p=file.appProperties
    if(!file.ownedByMe || !file.id || !safeId.test(file.id) || !file.mimeType ||
        file.mimeType.startsWith('application/vnd.google-apps.') ||
        p?.kind!==storeKind || !p.owner || !safeId.test(p.owner) || !uuid.test(p.batch) ||
        !uuid.test(p.part) || !(Date.parse(file.createdTime)<=cutoff))continue
    const response=await drive(files+'/'+file.id+'?fields=trashed',token,{
      method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true})
    })
    if(response.ok && (await response.json()).trashed)count++
    else failures++
    // Bound subrequests per invocation. Trashed rows drop out on the next run.
    if(count+failures>=40)break
  }
  if(failures)throw new StorageFailure('expiry')
  return count
}

// A transfer ID labels a batch. Access requires the signed-in primary session,
// and a short-lived, session-bound ticket for one specific upload or download.
export async function openStorage(env, grant, params, seal) {
  try { return await startStorage(env,grant,params,seal) }
  catch(error) {
    if(error instanceof StorageFailure)return fail(503,error.stage)
    throw error
  }
}

async function startStorage(env, grant, params, seal) {
  if(!enabled(env))return fail(503)
  const about=await drive('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)',grant)
  if(!about.ok)return fail(401)
  const owner=(await about.json()).user?.permissionId
  if(!owner||!safeId.test(owner))return fail(403)
  const token=await storageToken(env)
  // Old clients ask for cleanup immediately after saving. Only the timer can trash copies.
  if(params.operation==='cleanup')return ok({cleaned:false,retained:true})
  if(params.operation==='read') {
    if(!params.id||!safeId.test(params.id))return fail(400)
    const meta=await drive(files+'/'+params.id+'?fields=trashed,ownedByMe,size,createdTime,appProperties',token)
    if(!meta.ok)return fail(404)
    const file=await meta.json()
    if(file.trashed||!file.ownedByMe||file.appProperties?.kind!==storeKind||
       file.appProperties.owner!==owner)return fail(404)
    const expires=Date.parse(file.createdTime)+retention
    if(!Number.isFinite(expires))return fail(503)
    if(expires<=Date.now())return fail(410)
    return ok({ticket:await seal({id:params.id,size:Number(file.size),expires})})
  }
  const {size,batch,part,name,mimeType,mtime}=params
  // Only the basename belongs in operator storage. The private notice keeps the relative path.
  if(name!==undefined && (typeof name!=='string'||!name||name==='.'||name==='..'||
     name.length>255||/[\/\\\x00-\x1f]/.test(name)))return fail(400)
  const type=typeof mimeType==='string' && /^[a-z0-9.+_-]+\/[a-z0-9.+_-]+$/i.test(mimeType) &&
    mimeType.length<=100 && !/^application\/vnd\.google-apps\./i.test(mimeType)?mimeType:'application/octet-stream'
  const dates=Number.isSafeInteger(mtime)&&mtime>0&&mtime<253402300800000
    ? {modifiedTime:new Date(mtime).toISOString()} : {}
  if(params.operation!=='write'||!Number.isSafeInteger(size)||size<1||size>maxBytes||
     !uuid.test(batch)||!uuid.test(part))return fail(400)
  const existing=await list(token,"appProperties has { key='owner' and value='"+owner+"' } and appProperties has { key='kind' and value='"+storeKind+"' }",'id,size,appProperties,sha256Checksum')
  const previous=existing.files.find(f=>f.appProperties.part===part && f.appProperties.batch===batch)
  if(previous)return ok({id:previous.id,size:previous.size,sha256Checksum:previous.sha256Checksum})
  if(existing.nextPageToken||existing.files.reduce((total,f)=>total+Number(f.size),size)>maxBytes)return fail(413)
  const parent=await folder(token,owner,batch)
  if(!parent)throw Error()
  const response=await drive('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,sha256Checksum',token,{
    method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Length':String(size),'X-Upload-Content-Type':type},
    body:JSON.stringify({name:name??batch+'-'+part,mimeType:type,...dates,parents:[parent],appProperties:{kind:storeKind,owner,batch,part}})
  })
  const location=response.headers.get('location')
  if(!response.ok){
    const reason=await response.json().then(data=>data.error?.errors?.[0]?.reason).catch(()=>null)
    if(reason==='storageQuotaExceeded')return fail(507,'quota')
    if(response.status===429||['rateLimitExceeded','userRateLimitExceeded'].includes(reason))return fail(429,'limit')
    return fail(503,'create')
  }
  if(!location?.startsWith('https://www.googleapis.com/upload/drive/'))return fail(503,'location')
  return ok({ticket:await seal({location,size,type})})
}

export async function storageChunk(env, request, ticket) {
  if(!enabled(env))return fail(503)
  if(ticket.id) {
    if(ticket.expires<=Date.now())return fail(410)
    const range=request.headers.get('X-Relay-Range')
    const match=/^bytes=(\d+)-(\d+)$/.exec(range)
    if(!match || +match[2]<+match[1] || +match[2]>=ticket.size || +match[2]-match[1]>=chunk)return fail(400)
    const result=await drive(files+'/'+ticket.id+'?alt=media',await storageToken(env),{headers:{Range:range}})
    if(result.status!==206)return fail(result.status===404?404:503)
    return new Response(result.body,{status:206,headers:{...headers,'Content-Type':'application/octet-stream','Content-Disposition':'attachment'}})
  }
  const range=request.headers.get('Content-Range')
  const match=/^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(range)
  if(!match || +match[3]!==ticket.size || !ticket.location)return fail(400)
  const length=match[1]===undefined?0:+match[2]-match[1]+1
  if(length>chunk || (match[1]!==undefined && (length<1 || +match[2]>=ticket.size)) ||
     (request.body && !request.headers.has('Content-Length')) || Number(request.headers.get('Content-Length'))!==length)return fail(400)
  const result=await drive(ticket.location,await storageToken(env),{
    method:'PUT',body:length?request.body:new Uint8Array(),
    headers:{'Content-Range':range,'Content-Type':ticket.type||'application/octet-stream'}
  })
  if(result.status===308) {
    const saved=result.headers.get('Range')
    return new Response(null,{status:200,headers:{...headers,'X-Relay-Continue':'1',...(saved?{Range:saved}:{})}})
  }
  if(!result.ok)return fail([404,410,429].includes(result.status)?result.status:503)
  const {id,size,sha256Checksum}=await result.json()
  if(!id||Number(size)!==ticket.size||!sha256Checksum)return fail(503)
  return ok({id,size,sha256Checksum})
}
