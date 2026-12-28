export async function catalog(roots){
 const folders=[]
 for(const root of roots){
  if(root.handle.queryPermission&&await root.handle.queryPermission({mode:'readwrite'})!=='granted')
   throw Error('Reconnect '+root.label+' before updating the folder list.')
  async function visit(handle){
   const children=[]
   for await(const entry of handle.values()){
    if(entry.kind!=='directory')continue
    children.push({name:entry.name,children:await visit(entry)})
   }
   return children.sort((a,b)=>a.name.localeCompare(b.name))
  }
  folders.push({id:root.id,name:root.label,children:await visit(root.handle)})
 }
 return {updated:Date.now(),folders}
}

export function resolveInbox(self,item){
 const id=item.appProperties.root
 if(!id&&item.appProperties.kind==='parcel')return self.folder
 const root=self.roots?.find(r=>r.id===id)
 if(!root)throw Error('The selected shared folder is unavailable. Delivery is still queued.')
 return root.handle
}

export function folderPicker(host,stamp){
 let selected,newFolder
 function reset(message='Select a device to browse its last synced folders.'){
  selected=null
  newFolder=null
  host.replaceChildren()
  stamp.textContent=message
 }
 function selection(){
  return selected&&{...selected,draft:newFolder?.value}
 }
 function display(data,previous){
  reset('Last folder sync: '+new Date(data.updated).toLocaleString())
  let restoring=!!previous
  function level(entries,root,path){
   if(!entries.length&&!root)return
   const select=document.createElement('select')
   select.setAttribute('aria-label',root?'Subfolder':'Shared folder')
   select.add(new Option(root?'Use this folder':'Choose a shared folder',''))
   for(const [i,node] of entries.entries())select.add(new Option(node.name,String(i)))
   if(root)select.add(new Option('+ New folder','create'))
   select.onchange=()=>{
    while(select.nextElementSibling)select.nextElementSibling.remove()
    newFolder=null
    selected=root?{root,path}:null
    if(!select.value)return
    if(select.value==='create'){
     newFolder=document.createElement('input')
     newFolder.placeholder='New folder name'
     newFolder.setAttribute('aria-label','New folder name')
     host.append(newFolder)
     if(restoring)newFolder.value=previous.draft
     else newFolder.focus()
     return
    }
    const node=entries[Number(select.value)]
    const next=root?[...path,node.name]:[]
    selected={root:root||node.id,path:next}
    level(node.children,selected.root,next)
   }
   host.append(select)
   if(!restoring)return
   if(root&&path.length===previous.path.length){
    if(previous.draft!==undefined){
     select.value='create'
     select.onchange()
    }
    return
   }
   const index=entries.findIndex(node=>root?node.name===previous.path[path.length]:node.id===previous.root)
   if(index<0){
    restoring=false
    reset('The selected folder is no longer listed. Choose a destination again.')
    level(data.folders,null,[])
    return
   }
   select.value=String(index)
   select.onchange()
  }
  level(data.folders,null,[])
  restoring=false
 }
 function get(){
  if(!newFolder)return selected
  const name=newFolder.value.trim()
  if(!name||/[\\/]/.test(name)||name==='.'||name==='..')throw Error('Enter a single folder name.')
  return {root:selected.root,path:[...selected.path,name]}
 }
 return {reset,display,get,selection}
}

export function driveQuery(id,foldersOnly,starred=false){
 const location=starred?'starred = true':id===null?'sharedWithMe = true':"'"+id+"' in parents"
 return location+" and trashed=false"+(foldersOnly?" and mimeType='application/vnd.google-apps.folder'":'')
}

export function canCreateIn(dir){
 return !!dir.id&&(dir.id==='root'||dir.capabilities?.canAddChildren===true)
}

export function newDriveFolder(dir,value,entries){
 if(!canCreateIn(dir))throw Error('Choose a folder where you have Editor access.')
 const name=value.trim()
 if(!name||name==='.'||name==='..'||/[\\/\x00-\x1f]/.test(name))throw Error('Enter one folder name without slashes.')
 if(entries.some(f=>f.name.normalize().toLowerCase()===name.normalize().toLowerCase()))
  throw Error('That name already exists here. Choose it or enter a different name.')
 return {name,mimeType:'application/vnd.google-apps.folder',parents:[dir.id]}
}
