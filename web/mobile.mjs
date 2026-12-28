// Browser-managed folders are scoped to this origin and account. They are not
// handles to the original phone files selected with <input type=file>.
export async function importFiles(root,files){
 let copied=0,skipped=0
 for(const file of files){
  const parts=(file.webkitRelativePath||file.name).split('/')
  if(parts.some(p=>!p||p==='.'||p==='..'||p.includes('\\')))throw Error('Invalid import path.')
  const name=parts.pop()
  let dir=root
  for(const part of parts)dir=await dir.getDirectoryHandle(part,{create:true})
  try{
   await dir.getFileHandle(name)
   skipped++
   continue
  }catch(e){if(e.name!=='NotFoundError')throw e}
  const handle=await dir.getFileHandle(name,{create:true})
  const writer=await handle.createWritable()
  try{await writer.write(file);await writer.close()}
  catch(e){await writer.abort().catch(()=>{});throw e}
  copied++
 }
 return {copied,skipped}
}

export async function folderFiles(root){
 const files=[]
 async function visit(dir,prefix){
  for await(const entry of dir.values()){
   const path=prefix+'/'+entry.name
   if(entry.kind==='directory')await visit(entry,path)
   else files.push({file:await entry.getFile(),path})
  }
 }
 await visit(root,root.name)
 return files
}

export function mobileFolders(ask,accountId){
 const element=(tag,text='')=>{
  const el=document.createElement(tag)
  el.textContent=text
  return el
 }
 async function root(){
  if(!navigator.storage?.getDirectory)throw Error('This browser supports sending selected files only. Try an updated browser for writable folders.')
  const storage=await navigator.storage.getDirectory()
  return storage.getDirectoryHandle('relay-'+accountId(),{create:true})
 }
 async function choose(manage=false,nativeRoot=null){
  const base=nativeRoot||await root()
  const stack=[base]
  while(true){
   const dir=stack.at(-1),box=element('div')
   box.className='drivePicker'
   const message=element('small',nativeRoot?'Use the selected device folder or create a folder inside it.':'Stored inside this browser. Import copies files here. Export important files before clearing site data.')
   box.append(message)
   let next
   const action=(text,fn,parent=box)=>{
    const button=element('button',text)
    button.onclick=fn
    parent.append(button)
   }
   const go=dest=>{next=dest;document.getElementById('modal').close()}
   if(dir!==base)action('↑ Parent folder',()=>go('up'))
   const count=element('small')
   box.append(count)
   const grid=element('div')
   grid.className='folderGrid'
   const create=element('div')
   box.append(create,grid)
   const entries=[]
   for await(const entry of dir.values())entries.push(entry)
   function refresh(){
   grid.replaceChildren()
   const files=entries.filter(entry=>entry.kind==='file').length
   count.textContent=(entries.length-files)+' folders · '+files+' files'
   for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))){
    if(entry.kind==='directory')action(entry.name,()=>go(entry),grid)
    else if(manage)action('Download · '+entry.name,async()=>{
     try{
      const link=element('a')
      link.download=entry.name
      link.href=URL.createObjectURL(await entry.getFile())
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),60000)
     }catch(e){message.textContent=e.message}
    })
   }
   }
   refresh()
   action('Refresh',async()=>{
    try{entries.length=0;for await(const entry of dir.values())entries.push(entry);refresh()}
    catch(e){message.textContent=e.message}
   },grid.parentNode)
   const name=element('input')
   name.placeholder='New folder name'
   name.setAttribute('aria-label',name.placeholder)
   create.append(name)
   action('Create and open',async()=>{
    try{
     const value=name.value.trim()
     if(!value||['.','..'].includes(value)||/[\\/]/.test(value))throw Error('Enter one folder name.')
     go(await dir.getDirectoryHandle(value,{create:true}))
    }catch(e){message.textContent=e.message}
   },create)
   const imports=element('details')
   imports.append(element('summary','Import copies from device'))
   if(!nativeRoot&&dir!==base)box.append(imports)
   if(!nativeRoot&&dir!==base)for(const folder of [true,false]){
    const label=element('label',folder?'Import a phone folder':'Import selected files')
    const input=element('input')
    input.type='file'
    input.multiple=true
    if(folder){
     if(!('webkitdirectory' in input))continue
     input.webkitdirectory=true
    }
    input.onchange=async()=>{
     const controls=Array.from(document.querySelectorAll('#modal button,#modal input')).filter(c=>!c.disabled)
     controls.forEach(c=>c.disabled=true)
     try{
      message.textContent='Importing copies…'
      const result=await importFiles(dir,input.files)
      input.value=''
      entries.length=0
      for await(const entry of dir.values())entries.push(entry)
      refresh()
      message.textContent=result.copied+' imported, '+result.skipped+' existing files kept.'
     }catch(e){message.textContent=e.message}
     finally{controls.forEach(c=>c.disabled=false)}
    }
    label.append(input)
    imports.append(label)
   }
   const title=[nativeRoot?base.name:'Relay folders',...stack.slice(1).map(d=>d.name)].join(' / ')
   if(await ask(title,box,manage?'Done':dir===base&&!nativeRoot?null:'Use this folder'))return manage?null:dir
   if(!next)throw new DOMException('Folder selection cancelled','AbortError')
   if(next==='up')stack.pop()
   else stack.push(next)
  }
 }
 async function pick(){
  if(typeof window.showDirectoryPicker==='function'&&!document.getElementById('preferRelay').checked){
   try{
    const selected=await window.showDirectoryPicker({mode:'readwrite'})
    return window.matchMedia?.('(pointer: coarse)').matches?choose(false,selected):selected
   }
   catch(e){if(!['NotSupportedError','SecurityError','NotAllowedError'].includes(e.name))throw e}
  }
  return choose()
 }
 return {pick,manage:()=>choose(true),browser:()=>choose(),device:async()=>choose(false,await window.showDirectoryPicker({mode:'readwrite'}))}
}
