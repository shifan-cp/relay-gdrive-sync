export async function parallel(items,work){
 const results=[]
 let cursor=0
 async function next(){
  while(cursor<items.length){
   const i=cursor++
   try{results[i]=await work(items[i])}
   catch(e){results[i]={error:e.message||'Job failed'}}
  }
 }
 await Promise.all([next(),next()])
 return results
}

export async function independent(jobs){
 for(const [i,a] of jobs.entries()){
  for(const b of jobs.slice(i+1)){
   const clash=a.dirs.has(b.drive.id)||b.dirs.has(a.drive.id)||
    await a.phone.resolve(b.phone)!==null||await b.phone.resolve(a.phone)!==null
   if(clash)throw Error(a.title+' and '+b.title+' use overlapping folders. Run them separately.')
  }
 }
}
