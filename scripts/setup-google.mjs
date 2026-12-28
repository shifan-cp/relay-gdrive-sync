import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {createInterface} from 'node:readline/promises'
import {randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'

export async function checkDeployment(origin,pause=wait){
 for(let attempt=0;attempt<7;attempt++){
  if(attempt)await pause(2500)
  const response=await fetch(origin+'/auth/config',{redirect:'error',cache:'no-store'})
  if(!response.ok)break
  if((await response.json()).configured)return
 }
 throw Error('Secrets uploaded but configuration is not confirmed. Check /auth/config before retrying.')
}

export function settings(client,origin,existing){
 const web=client?.web
 if(!(origin.startsWith('https://')||origin==='http://localhost:8787')||new URL(origin).origin!==origin||
    !web?.redirect_uris?.includes(origin+'/auth/callback'))
  throw Error('Register '+origin+'/auth/callback and download the updated Web client JSON.')
 if(!web.client_id?.endsWith('.apps.googleusercontent.com')||!web.client_secret)
  throw Error('Missing Google Web client credentials.')
 const secrets={GOOGLE_CLIENT_ID:web.client_id,GOOGLE_CLIENT_SECRET:web.client_secret}
 if(!existing.some(s=>s.name==='SESSION_KEY'))secrets.SESSION_KEY=randomBytes(32).toString('base64')
 return secrets
}

function wrangler(action,input){
 const windows=process.platform==='win32'
 const args=action==='login'?['login']:action==='deploy'?['deploy']:['secret',action]
 if(action!=='login')args.push('--config','wrangler.jsonc')
 const result=spawnSync(windows?'npx.cmd':'npx',['--yes','wrangler@4.177.0',...args],{
  cwd:fileURLToPath(new URL('..',import.meta.url)),shell:windows,encoding:'utf8',input,
  stdio:action==='login'?'inherit':[action==='deploy'?'inherit':'pipe','pipe','inherit']
 })
 if(result.status!==0)throw Error('Wrangler failed. Check your Cloudflare login and Worker configuration.')
 return result.stdout
}

export function configure(origin,path,localOnly,run=wrangler,file=new URL('../.dev.vars',import.meta.url)){
 let client
 try{client=JSON.parse(readFileSync(path,'utf8'))}catch{throw Error('Cannot read Google client JSON.')}
 if(localOnly){
  const local=settings(client,origin,[])
  const content=Object.entries(local).map(([name,value])=>name+'='+JSON.stringify(value)).join('\n')
  writeFileSync(file,content+'\n',{flag:'wx',mode:0o600})
  return
 }
 if(!origin.startsWith('https://'))throw Error('Cloudflare requires an HTTPS origin.')
 const secrets=settings(client,origin,JSON.parse(run('list')))
 run('bulk',JSON.stringify(secrets))
}

export function deployedOrigin(output,name){
 const url=output.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/g)?.find(s=>new URL(s).hostname.split('.')[0]===name)
 if(!url)throw Error('Could not identify the deployed URL. Check Workers & Pages and use the manual setup command in README.md.')
 return url
}

async function guided(){
 const ask=async prompt=>{
  const rl=createInterface({input:process.stdin,output:process.stdout})
  try{return (await rl.question(prompt)).trim()}finally{rl.close()}
 }
 const mode=await ask('Set up Relay on [1] Cloudflare or [2] this computer only? ')
 if(!['1','2'].includes(mode))throw Error('Choose 1 or 2.')
 const local=mode==='2'
 let origin='http://localhost:8787'
 if(local&&existsSync(new URL('../.dev.vars',import.meta.url))){
  console.log('Keeping existing .dev.vars. Run npm run dev to start Relay.')
  return
 }
 if(!local){
  const {name}=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'))
  console.log('Cloudflare will publish the app and replace any Worker with the same name in your account.')
  if(await ask('Type '+name+' to deploy, or press Enter to cancel: ')!==name)return
  wrangler('login')
  const {build}=await import('./build.mjs')
  build()
  console.log('Deploying Relay…')
  origin=deployedOrigin(wrangler('deploy'),name)
 }
 console.log('Enable Drive API at https://console.cloud.google.com/apis/library/drive.googleapis.com')
 console.log('Add your email under Test users at https://console.cloud.google.com/auth/audience')
 console.log('Create a Web application at https://console.cloud.google.com/auth/clients')
 console.log('Authorized redirect URI: '+origin+'/auth/callback')
 const path=(await ask('Path to downloaded Google client JSON (Enter to skip credentials): ')).replace(/^["']|["']$/g,'')
 if(!path)return
 return [origin,path,local]
}

if(import.meta.main){
 try{
  const [origin,path,flag]=process.argv.slice(2)
  if(origin&&(!path||(flag!==undefined&&flag!=='--local')||process.argv.length>5))
   throw Error('Usage: node scripts/setup-google.mjs ORIGIN CLIENT_JSON [--local]')
  const choice=origin?[origin,path,flag==='--local']:await guided()
  if(choice){
   configure(...choice)
   if(choice[2])console.log('Created .dev.vars. Run npm run dev and open http://localhost:8787')
   else{
    await checkDeployment(choice[0])
    console.log('Open '+choice[0]+' and test Sign in with Google.')
   }
  }
 }catch(error){
  console.error(error.code==='EEXIST'?'Keeping existing .dev.vars.':error.message)
  process.exitCode=1
 }
}
