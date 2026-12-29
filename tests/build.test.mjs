import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from '../scripts/build.mjs'
import { checkContent, checkFile } from '../scripts/check-secrets.mjs'

for (const name of ['.dev.vars', '.env.production', 'client_secret_demo.json', 'android.jks', 'signing.pfx']) {
  assert.throws(() => checkFile(name), /Unsafe release file/)
}
const dummy = 'x'.repeat(32)
for (const value of ['SESSION_KEY=' + dummy, 'GOCSPX-' + dummy, JSON.stringify({client_secret:dummy})]) {
  assert.throws(() => checkContent('demo.js', value), e =>
    e.message.includes('Possible credential') && !e.message.includes(dummy))
}
import assets from '../scripts/assets.json' with { type: 'json' }

const dir = mkdtempSync(join(tmpdir(), 'relay-build-'))
try {
  build(dir)
  build(dir)
  const read = path => readFileSync(join(dir, path), 'utf8')
  const images = readdirSync(join(dir, 'docs/screenshots'))
  assert.deepEqual(images.sort(), [...assets.screenshots].sort())
  assert.deepEqual(readdirSync(dir).sort(), [...assets.web, 'README.md', 'docs'].sort())
  for (const image of images) {
    assert.ok(read('README.md').includes('docs/screenshots/' + image), 'Unused screenshot: ' + image)
  }
  const shell = read('sw.js')
  for (const file of assets.web.filter(name => /.(css|mjs)$/.test(name))) {
    assert.ok(shell.includes('./' + file), 'Missing from offline shell: ' + file)
  }
  writeFileSync(join(dir, 'docs/screenshots/extra.txt'), 'unexpected')
  assert.throws(() => build(dir), /Unexpected build entry/)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
