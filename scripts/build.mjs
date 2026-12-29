import { mkdirSync, copyFileSync, readdirSync, lstatSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import assets from './assets.json' with { type: 'json' }
import { checkFile } from './check-secrets.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))

// Only publish expected regular files. Reject links and unrelated output before copying.
function checkDirectory(dir, files, subdirectory) {
  mkdirSync(dir, { recursive: true })
  if (!lstatSync(dir).isDirectory()) throw Error('Use a regular build directory.')
  for (const name of readdirSync(dir)) {
    const entry = lstatSync(join(dir, name))
    if (name === subdirectory && entry.isDirectory()) continue
    if (!files.includes(name) || !entry.isFile() || entry.nlink !== 1) {
      throw Error('Unexpected build entry. Move it outside the deployment directory before building: ' + name)
    }
  }
}

export function build(dir = join(root, 'dist')) {
  for (const path of ['wrangler.jsonc', 'server/worker.mjs', 'server/storage.mjs', 'README.md',
    ...assets.web.map(name => 'web/' + name),
    ...assets.screenshots.map(name => 'docs/screenshots/' + name)]) {
    checkFile(join(root, path))
  }
  const docs = join(dir, 'docs')
  const images = join(docs, 'screenshots')
  checkDirectory(dir, [...assets.web, 'README.md'], 'docs')
  checkDirectory(docs, [], 'screenshots')
  checkDirectory(images, assets.screenshots)
  for (const file of assets.web) copyFileSync(join(root, 'web', file), join(dir, file))
  copyFileSync(join(root, 'README.md'), join(dir, 'README.md'))
  for (const file of assets.screenshots) {
    copyFileSync(join(root, 'docs', 'screenshots', file), join(images, file))
  }
}

if (import.meta.main) build()
