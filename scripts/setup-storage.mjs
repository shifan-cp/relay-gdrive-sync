import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const local = 'http://127.0.0.1:49173'
const scope = 'https://www.googleapis.com/auth/drive.file'
const random = () => randomBytes(32).toString('base64url')
const escape = value => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
class SetupError extends Error {}

export function findClient(redirect, path) {
  const folder = join(homedir(), 'Downloads')
  const paths = path ? [path] : readdirSync(folder).filter(name =>
    /^client_secret.*\.json$/i.test(name)).map(name => join(folder, name))
  const clients = []
  for (const file of paths) {
    try {
      const { web } = JSON.parse(readFileSync(file, 'utf8'))
      if (web?.redirect_uris?.includes(redirect) && web.client_secret &&
          web.client_id?.endsWith('.apps.googleusercontent.com')) clients.push(web)
    } catch { /* Ignore unrelated or incomplete downloads. */ }
  }
  if (clients.length !== 1)
    throw new SetupError('Specify one Google Web client JSON with the registered storage callback.')
  return clients[0]
}

export function loginURL(client, redirect, state, verifier) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, scope, state,
    access_type: 'offline', prompt: 'consent select_account', response_type: 'code',
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url')
  })
  return url.href
}

export async function exchange(client, redirect, code, verifier, send = fetch) {
  const auth = { client_id: client.client_id, client_secret: client.client_secret }
  async function token(params) {
    const r = await send('https://oauth2.googleapis.com/token', {
      method: 'POST', body: new URLSearchParams({ ...auth, ...params }),
      redirect: 'error', signal: AbortSignal.timeout(20000)
    })
    if (!r.ok) throw new SetupError('Google could not authorize offline access. Start again.')
    return r.json()
  }
  const grant = await token({ grant_type: 'authorization_code', code, redirect_uri: redirect, code_verifier: verifier })
  if (!grant.refresh_token || !grant.scope?.split(' ').includes(scope))
    throw new SetupError('Google did not grant offline Drive access. Start again and approve access.')
  const renewed = await token({ grant_type: 'refresh_token', refresh_token: grant.refresh_token })
  if (!renewed.access_token) throw new SetupError('Google did not renew the storage session.')
  const about = await send('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
    headers: { Authorization: 'Bearer ' + renewed.access_token },
    redirect: 'error', signal: AbortSignal.timeout(20000)
  })
  if (!about.ok) throw new SetupError('Cannot access Drive. Check that Drive API is enabled for the storage project.')
  const email = (await about.json()).user?.emailAddress
  if (!email) throw new SetupError('Could not verify the selected Drive.')
  return { email, secrets: {
    STORAGE_CLIENT_ID: client.client_id, STORAGE_CLIENT_SECRET: client.client_secret,
    STORAGE_REFRESH_TOKEN: renewed.refresh_token || grant.refresh_token
  } }
}

function wrangler(action, data) {
  const windows = process.platform === 'win32'
  const result = spawnSync(windows ? 'npx.cmd' : 'npx',
    ['--yes','wrangler@4.177.0','secret',action,'--config','wrangler.jsonc'], {
      cwd: root, shell: windows, encoding: 'utf8', input: data, timeout: 90000,
      stdio: ['pipe','pipe','pipe'], windowsHide: true
    })
  if (result.status !== 0) throw new SetupError('Cloudflare operation failed. Check Wrangler login, then retry.')
  return result.stdout
}

function save(secrets) {
  const names = () => JSON.parse(wrangler('list')).map(entry => entry.name)
  const before = names()
  if (!before.includes('SESSION_KEY') || !before.includes('GOOGLE_CLIENT_ID'))
    throw new SetupError('Expected an existing Relay deployment. Verify your Cloudflare account.')
  wrangler('bulk', JSON.stringify(secrets))
  const after = names()
  if (![...before,...Object.keys(secrets)].every(key => after.includes(key)))
    throw new SetupError('Could not confirm the Cloudflare secret names. Check Worker settings.')
}

export function setupHandler(client, redirect, done, authorize = exchange, store = save) {
  let pending, verified, saving = false, finished = false
  const csrf = random()
  return async (req,res) => {
    res.setHeader('Cache-Control','no-store')
    // Same-origin POSTs need an Origin header. Never send a referrer to Google.
    res.setHeader('Referrer-Policy','same-origin')
    res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
    res.setHeader('Content-Type','text/html; charset=utf-8')
    const page = (title, message, action, label) => {
      const form = action ? '<form method="post" action="/'+action+'/'+csrf+'"><button>'+label+'</button></form>' : ''
      res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relay storage setup</title>'+
        '<style>body{background:#10191f;color:#f1f7fa;font:18px/1.5 system-ui;margin:10vh auto;padding:24px;max-width:550px}b{color:#87efc6}button{background:#87efc6;color:#092f30;padding:14px 22px;border:0;border-radius:12px;font:inherit;cursor:pointer}</style>'+
        '<b>Relay · Local setup</b><h1>'+title+'</h1><p>'+message+'</p>'+form)
    }
    const go = location => { res.writeHead(303,{ Location: location }); res.end() }
    const reject = (reason = 'This page belongs to an older setup session.') => {
      res.writeHead(403)
      page('Setup request rejected',reason+' <a style="color:#9bd7eb" href="'+local+'/">Open the current setup page</a>.')
    }
    if (req.headers.host !== new URL(local).host || finished || saving) return reject()
    if (req.method === 'POST' && req.headers.origin !== local)
      return reject('Relay could not verify the browser origin. Open the setup link directly in Chrome or Edge.')
    const url = new URL(req.url,local)
    if (url.origin !== local) return reject()
    const post = action => req.method === 'POST' && req.headers.origin === local && req.url === '/'+action+'/'+csrf
    try {
      if (req.method === 'GET' && req.url === '/')
        return page('Connect temporary storage','Choose the dedicated storage account. Relay requests access to files it creates. After Google sign-in you can review the account before saving anything to Cloudflare.','start','Choose Google account')
      if (post('start')) {
        verified = null
        pending = { state: 'storage.'+random(), verifier: random(), until: Date.now()+600000 }
        return go(loginURL(client, redirect, pending.state, pending.verifier))
      }
      if (req.method === 'GET' && url.pathname === '/return') {
        if (!pending || pending.until < Date.now() || pending.state !== url.searchParams.get('state'))
          return reject('The Google sign-in link expired or another tab started a newer sign-in.')
        const { verifier } = pending
        pending = null
        const code = url.searchParams.get('code')
        if (!code) return go('/')
        const result = await authorize(client, redirect, code, verifier)
        if (pending) return reject()
        verified = { ...result, until: Date.now()+300000 }
        return go('/review')
      }
      if (!verified || verified.until < Date.now())
        return reject('There is no current Google approval to save. Confirm within five minutes of signing in.')
      if (req.method === 'GET' && req.url === '/review')
        return page('Confirm the storage account','Google Drive access and token renewal verified for <b>'+
          escape(verified.email)+'</b>. Save these storage credentials as encrypted secrets on the Relay Worker? This replaces any prior storage connection. It does not enable public uploads.<br><br><a style="color:#9bd7eb" href="/">Choose another account</a>', 'save','Save to Cloudflare')
      if (post('save')) {
        saving = true
        await store(verified.secrets)
        verified = null
        finished = true
        res.once('finish',done)
        return page('Storage credentials saved','Cloudflare confirmed all three secret names. You can close this tab.')
      }
      reject()
    } catch (e) {
      saving = false
      page('Setup paused',e instanceof SetupError ? e.message : 'Could not complete setup. Check connectivity and retry.','start','Restart sign-in')
    }
  }
}

if (import.meta.main) {
  try {
    const config = JSON.parse(readFileSync(join(root,'wrangler.jsonc'),'utf8'))
    const origin = process.argv[2]
    if (!origin || !origin.startsWith('https://'+config.name+'.') || new URL(origin).origin !== origin ||
        !new URL(origin).hostname.endsWith('.workers.dev')) throw new SetupError('Provide the deployed Relay workers.dev origin.')
    const redirect = origin+'/auth/storage-callback'
    const client = findClient(redirect,process.argv[3])
    const server = createServer(setupHandler(client,redirect,() => {
      console.log('Drive renewal verified and storage secrets saved.')
      server.close()
    }))
    server.on('error',() => { console.error('Local setup port unavailable.'); process.exitCode=1 })
    server.listen(49173,'127.0.0.1',() => console.log('Open '+local+' to connect Drive. Setup expires in 20 minutes.'))
    setTimeout(() => server.close(),1200000).unref()
  } catch (e) {
    console.error(e instanceof SetupError ? e.message : 'Cannot start storage setup.')
    process.exitCode=1
  }
}
