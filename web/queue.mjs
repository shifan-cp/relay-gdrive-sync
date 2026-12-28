import {sha256} from './sha256.mjs'

export const limit=1024**3
export const chunk=8*1024**2

export async function fileDigest(file,signal){
 const digest=sha256.create()
 for(let offset=0;offset<file.size;offset+=chunk){
  signal?.throwIfAborted()
  digest.update(new Uint8Array(await file.slice(offset,offset+chunk).arrayBuffer()))
 }
 return Array.from(digest.digest(),n=>n.toString(16).padStart(2,'0')).join('')
}

export function presence(value,now=Date.now()){
 const time=Number(value)
 if(!Number.isFinite(time)||time<=0)return 'Last seen unknown'
 const recent=now-time>=0&&now-time<180000
 return (recent?'Recently online':'Likely offline')+' · Last seen '+new Date(time).toLocaleString()
}

export async function downloadChunks(item,state,read,progress,signal){
 const size=Number(item.size)
 if(!Number.isSafeInteger(size)||size<0||size>limit)throw Error('Invalid transfer size.')
 if(!size)return new Blob()
 state.parts??=[]
 state.offset??=0
 while(state.offset<size){
  signal.throwIfAborted()
  const end=Math.min(size,state.offset+chunk)
  const blob=await read(state.offset,end-1,signal)
  if(blob.size!==end-state.offset)throw Error('Drive returned an incomplete download.')
  state.parts.push(blob)
  state.offset=end
  progress(end)
 }
 const file=new Blob(state.parts)
 delete state.parts
 delete state.offset
 return file
}

// Keep the session URL in memory only. After interruption ask Drive which bytes it saved.
export async function uploadChunks(state,file,open,request,progress,signal){
 let offset=0,probe=!!state.url
 if(!state.url){
  const response=await open()
  const location=response.headers.get('location')
  if(!location||new URL(location).origin!=='https://www.googleapis.com')throw Error('Drive upload session unavailable.')
  state.url=location
 }
 while(true){
  signal.throwIfAborted()
  const end=Math.min(offset+chunk,file.size)
  const range=probe?'*/'+file.size:offset+'-'+(end-1)+'/'+file.size
  const response=await request(state.url,{method:'PUT',signal,redirect:'error',
   headers:{'Content-Range':'bytes '+range,'Content-Type':'application/octet-stream'},
   body:probe?new Blob():file.slice(offset,end)},'upload')
  if(response.status===404||response.status===410){
   delete state.url
   throw Object.assign(Error('Upload session expired. Restarting file.'),{retry:true})
  }
  if(response.status!==308)return response.json()
  const rangeHeader=response.headers.get('range')
  const next=rangeHeader?Number(/^bytes=0-(\d+)$/i.exec(rangeHeader)?.[1])+1:0
  if(!Number.isSafeInteger(next)||next>=file.size||(!probe&&(next<=offset||next>end)))
   throw Error('Drive did not confirm the uploaded range. Retry this file.')
  offset=next
  probe=false
  progress(offset)
 }
}

export function uploadQueue(send,update,online=()=>navigator.onLine){
 const jobs=[]
 let running=0
 function change(job,state,message=''){
  job.state=state
  job.message=message
  update(job)
 }
 function pump(){
  for(const job of jobs){
   if(running>=2||!online())return
   if(job.state!=='Queued'||job.controller)continue
   running++
   job.controller=new AbortController()
   change(job,'Uploading')
   const item=job.items[job.done]
   Promise.resolve().then(()=>send(job,item,job.controller.signal,bytes=>{
    job.partial=bytes
    update(job)
   })).then(()=>{
    if(job.state==='Cancelled')return
    job.bytes+=item.file.size
    job.partial=0
    job.items[job.done++]=null
    job.attempt=0
    if(job.done===job.total)change(job,'Uploaded')
    else if(job.state==='Uploading')change(job,'Queued')
   }).catch(error=>{
    if(job.state!=='Uploading')return
    if(!online())change(job,'Queued')
    else if((error.retry||error instanceof TypeError||error.name==='TimeoutError')&&job.attempt<5){
     const delay=2000*2**job.attempt++
     change(job,'Retrying',error.message)
     job.timer=setTimeout(()=>resume(job),delay)
    }else change(job,'Failed',error.message)
   }).finally(()=>{
    job.controller=null
    running--
    pump()
   })
  }
 }
 function resume(job){
  if(!['Paused','Retrying','Failed'].includes(job.state))return
  clearTimeout(job.timer)
  if(job.state==='Failed')job.attempt=0
  change(job,'Queued')
  pump()
 }
 function stop(job,cancel=false){
  if(['Uploaded','Cancelled'].includes(job.state))return
  clearTimeout(job.timer)
  job.controller?.abort()
  if(cancel){
   job.items=[]
   job.partial=0
  }
  change(job,cancel?'Cancelled':'Paused')
  pump()
 }
 function add(info){
  if(!info.items.length)throw Error('No files selected.')
  const job={...info,id:crypto.randomUUID(),done:0,bytes:0,partial:0,attempt:0,
   total:info.items.length,size:info.items.reduce((n,item)=>n+item.file.size,0)}
  jobs.push(job)
  change(job,'Queued')
  pump()
  return job
 }
 function reconnect(){
  for(const job of jobs)if(job.state==='Retrying')resume(job)
  pump()
 }
 return {add,stop,resume,reconnect,jobs}
}
