import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'

const sensitiveFile = /^(?:\.dev\.vars.*|\.env.*|\.npmrc|key\.properties|google-services\.json|.*(?:client_secret|credentials|service-account).*\.json|.*\.(?:env|pem|key|p12|pfx|jks|keystore|zip))$/i
const token = /GOCSPX-[\w-]{16,}|AIza[\w-]{35}|gh[pousr]_\w{30,}|github_pat_\w{30,}|ya29\.[\w.-]{20,}|1\/\/[\w-]{30,}|-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/
const assignment = /["']?\b(?:GOOGLE_CLIENT_SECRET|SESSION_KEY|CLOUDFLARE_API_TOKEN|client_secret|refresh_token|private_key|access_token)\b["']?\s*[:=]\s*(?:["'][^"'\r\n]{12,}["']|[\w+/=-]{20,})/i

export function checkContent(name, data) {
  const text = data.toString('utf8')
  const storage = /\bSTORAGE_(?:CLIENT_SECRET|REFRESH_TOKEN)["']?\s*[:=]\s*["']?[\w+/=-]{18,}/i
  if (token.test(text) || assignment.test(text) || storage.test(text)) {
    throw Error('Possible credential detected in ' + name + '. Remove it before publishing.')
  }
}

export function checkFile(name) {
  const base = basename(name)
  if ((sensitiveFile.test(base) && !['.dev.vars.example', '.env.example'].includes(base)) ||
      /(^|\/)\.(aws|wrangler)\//.test(name) || !lstatSync(name).isFile()) {
    throw Error('Unsafe release file: ' + name)
  }
  checkContent(name, readFileSync(name))
}

if (import.meta.main) {
  const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
  for (const name of tracked.split('\0').filter(Boolean)) checkFile(name)
  console.log('Tracked working files passed credential checks.')
}
