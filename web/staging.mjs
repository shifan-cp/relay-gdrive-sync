const folder='application/vnd.google-apps.folder'
const protocol='relay-transfer-1'
const patch=body=>({method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})

export function complete(stage,rows){
 const p=stage.appProperties
 if(stage.mimeType!==folder||p.kind!=='stage'||p.protocol!==protocol||!p.sender||!p.batch)return false
 const count=Number(p.total)
 if(!Number.isSafeInteger(count)||count<1)return false
 const received=new Set()
 for(const row of rows){
  const r=row.appProperties
  if(r.protocol!==protocol||r.sender!==p.sender||r.batch!==p.batch)continue
  if(r.kind==='receipt'&&r.stage===stage.id&&r.part&&r.parcel&&/^[a-f0-9]{64}$/.test(r.digest))received.add(r.part)
 }
 return received.size===count
}

export function staging(api,request){
 async function begin(job){
  if(job.stage)return job.stage
  if(!job.parent)throw Error('Choose a temporary Drive folder before sending.')
  const metadata={name:'Relay temporary '+job.id,mimeType:folder,parents:[job.parent],
   appProperties:{protocol,kind:'stage',sender:job.sender,batch:job.id,total:String(job.total)}}
  if(job.client)metadata.appProperties.relayOwner=job.account
  if(job.opened){
   const params=new URLSearchParams({spaces:'drive',q:"trashed=false and appProperties has { key='batch' and value='"+job.id+"' } and appProperties has { key='kind' and value='stage' }",fields:'files(id,name,ownedByMe,appProperties,mimeType)'})
   const previous=(await request(api+'?'+params)).files?.find(r=>r.name===metadata.name&&r.ownedByMe&&r.appProperties?.sender===job.sender&&r.mimeType===folder)
   if(previous)return job.stage=previous.id
  }
  job.opened=true
  const result=await request(api+'?fields=id',{...patch(metadata),method:'POST'})
  if(!result?.id)throw Error('Could not create a temporary transfer folder.')
  return job.stage=result.id
 }
 async function remove(row){
  const p=row.appProperties
  if(p.stage){
   const live=await request(api+'/'+row.id+'?fields=name,parents,sha256Checksum,appProperties,mimeType,trashed,ownedByMe')
   if(!live.ownedByMe||live.name!==row.name||live.trashed||live.mimeType===folder||!live.parents?.includes(p.stage)||
    live.appProperties?.stage!==p.stage||live.appProperties?.part!==p.part||
    live.appProperties?.batch!==p.batch||live.sha256Checksum!==p.digest)
    throw Error('Temporary file moved or changed. Relay left it untouched.')
  }
  await request(api+'/'+row.id,{method:'DELETE'})
 }
 async function cleanup(rows,device,cancelled){
  for(const stage of rows){
   const p=stage.appProperties
   if(p.kind!=='stage'||p.protocol!==protocol||stage.mimeType!==folder||!stage.ownedByMe||
      stage.name!=='Relay temporary '+p.batch||!p.batch||!p.sender)continue
   const cancel=cancelled&&p.sender===device&&p.batch===cancelled
   if(!cancel&&!complete(stage,rows))continue
   if(!cancel&&p.sender!==device&&!rows.some(r=>r.appProperties.stage===stage.id&&r.appProperties.target===device&&r.appProperties.kind==='receipt'))continue
   const params=new URLSearchParams({q:"'"+stage.id+"' in parents and trashed=false",pageSize:1,fields:'nextPageToken,incompleteSearch,files(id)'})
   const contents=await request(api+'?'+params)
   if(contents.incompleteSearch||contents.nextPageToken||contents.files?.length!==0)continue
   // A recursive permanent delete could destroy a user file added after the list request.
   await request(api+'/'+stage.id,patch({trashed:true}))
  }
 }
 return {begin,remove,cleanup}
}
