import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from '../scripts/build.mjs'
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
