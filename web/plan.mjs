export function plan(left,right,mode,base={},deletes=true) {
  const actions=[]
  for(const path of [...new Set([...Object.keys(left),...Object.keys(right)])].sort()){
    const l=left[path]?.hash,r=right[path]?.hash
    if(l===r) continue
    let toDrive=mode===0
    if(!deletes&&(!l||!r)){
      if(mode===2)toDrive=!!l
      else if(!(toDrive?l:r))continue
    }else if(mode===2){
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

export function bridgeSettings(props,device){
 const {left,right,flow,erase,revision,published}=props
 if(!left||!right||left===right||![left,right].includes(device)||
   !['0','1','2'].includes(flow)||!['yes','no'].includes(erase)||!revision)
  throw Error('Connection unavailable. Refresh connections.')
 const direction=Number(flow)
 const mode=direction===2||device===left?direction:1-direction
 return {mode,direction,deletes:erase==='yes',waiting:mode===1&&published!==revision}
}
