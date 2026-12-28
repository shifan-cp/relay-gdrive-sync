export async function catalog(roots){
 const folders=[]
 for(const root of roots){
  if(await root.handle.queryPermission({mode:'readwrite'})!=='granted')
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
 let selected
 function reset(message='Select a device to browse its last synced folders.'){
  selected=null
  host.replaceChildren()
  stamp.textContent=message
 }
 function display(data){
  reset('Last folder sync: '+new Date(data.updated).toLocaleString())
  function level(entries,root,path){
   if(!entries.length)return
   const select=document.createElement('select')
   select.setAttribute('aria-label',root?'Subfolder':'Shared folder')
   select.add(new Option(root?'Use this folder':'Choose a shared folder',''))
   for(const [i,node] of entries.entries())select.add(new Option(node.name,String(i)))
   select.onchange=()=>{
    while(select.nextElementSibling)select.nextElementSibling.remove()
    selected=root?{root,path}:null
    if(!select.value)return
    const node=entries[Number(select.value)]
    const next=root?[...path,node.name]:[]
    selected={root:root||node.id,path:next}
    level(node.children,selected.root,next)
   }
   host.append(select)
  }
  level(data.folders,null,[])
 }
 return {reset,display,get:()=>selected}
}
