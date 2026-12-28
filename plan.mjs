export function plan(left,right,mode,base={}) {
  const actions=[]
  for(const path of [...new Set([...Object.keys(left),...Object.keys(right)])].sort()){
    const l=left[path]?.hash,r=right[path]?.hash
    if(l===r) continue
    let toDrive=mode===0
    if(mode===2){
      const old=base[path]
      if(l===old) toDrive=false
      else if(r===old) toDrive=true
      else {actions.push({path,op:'Conflict'});continue}
    }
    const [src,dst]=toDrive?[l,r]:[r,l]
    actions.push({path,toDrive,op:(src?(dst?'Replace':'Create'):'Delete')+(toDrive?' on Drive':' on device')})
  }
  return actions
}

