import { plan } from '../web/plan.mjs'
import assert from 'node:assert/strict'
const files = (h) => (h ? { 'sub/file': { hash: h } } : {})
assert.throws(() => plan(files('A'), {}, 2), /one-way/)
let count = 0
for (const mode of [0, 1])
  for (const l of [undefined, 'A', 'B'])
    for (const r of [undefined, 'A', 'C']) {
      const actions = plan(files(l), files(r), mode)
      const up = mode === 0
      const expected = Boolean(up ? l : r) && l !== r
      assert.equal(actions.length, Number(expected))
      if (expected) {
        const a = actions[0]
        assert.equal(a.toDrive, up)
        assert.equal(a.op.startsWith('Delete'), false)
        assert.equal(a.op.startsWith('Replace'), Boolean(l && r))
      }
      count++
    }
console.log(count + ' sync cases passed')

import { parallel, independent, separateInbox } from '../web/jobs.mjs'
let active = 0,
  peak = 0
const result = await parallel([1, 2, 3, 4], async (n) => {
  peak = Math.max(peak, ++active)
  await new Promise((resolve) => setTimeout(resolve, 5))
  active--
  if (n === 2) throw Error('failed')
  return n * 2
})
assert.equal(peak, 2)
assert.deepEqual(result, [2, { error: 'failed' }, 6, 8])
function job(path, id, children = []) {
  return {
    title: path,
    phone: {
      path,
      async resolve(other) {
        return other.path === path ? [] : other.path.startsWith(path + '/') ? ['child'] : null
      }
    },
    dirs: new Map([id, ...children].map((k) => [k, k])),
    drive: { id }
  }
}
const a = job('camera', 'photos', ['vacation'])
await independent([a, job('docs', 'work')])
for (const b of [
  job('camera', 'work'),
  job('camera/raw', 'work'),
  job('docs', 'photos'),
  job('docs', 'vacation')
]) {
  await assert.rejects(independent([a, b]), /overlapping/)
  await assert.rejects(independent([b, a]), /overlapping/)
}
for (const path of ['camera', 'camera/raw']) {
  const inbox = job(path, 'work')
  await assert.rejects(separateInbox([a], [{ label: path, handle: inbox.phone }]), /overlaps/)
  await assert.rejects(separateInbox([inbox], [{ label: 'camera', handle: a.phone }]), /overlaps/)
}
await separateInbox([a], [{ label: 'other', handle: job('other', 'other').phone }])
console.log('Parallel execution, failure handling and folder overlap checks passed')

import { bridgeSettings } from '../web/plan.mjs'
for (const mode of [0, 1]) {
  const leftOnly = plan(files('A'), {}, mode)
  const rightOnly = plan({}, files('A'), mode)
  assert.deepEqual(
    leftOnly.map((a) => a.op),
    mode === 1 ? [] : ['Create on Drive']
  )
  assert.deepEqual(
    rightOnly.map((a) => a.op),
    mode === 0 ? [] : ['Create on device']
  )
  const p = { left: 'pc-1', right: 'pc-2', flow: String(mode), revision: 'r1', erase: 'no' }
  const left = bridgeSettings(p, p.left),
    right = bridgeSettings(p, p.right)
  assert.equal(left.mode, mode)
  assert.equal(right.mode, 1 - mode)
  assert.equal(right.waiting, mode === 0)
  assert.equal(left.waiting, mode === 1)
  assert.throws(() => bridgeSettings(p, 'wrong'))
  p.published = 'r1'
  assert.equal(bridgeSettings(p, p.right).waiting, false)
  p.revision = 'r2'
  p.erase = 'yes'
  assert.equal(bridgeSettings(p, p.right).waiting, mode === 0)
  assert.equal(left.deletes, false)
  assert.equal(bridgeSettings(p, p.left).deletes, false)
}
console.log('Direction, deletion policy, first sync and settings snapshot checks passed')

import { driveQuery, canCreateIn, newDriveFolder } from '../web/folders.mjs'
assert.match(driveQuery(null, true), /^sharedWithMe = true and trashed=false and mimeType=/)
assert.match(driveQuery(null, true, true), /^starred = true and trashed=false and mimeType=/)
assert.equal(driveQuery('parent', false), "'parent' in parents and trashed=false")
assert.equal(canCreateIn({ id: null }), false)
assert.equal(canCreateIn({ id: 'root' }), true)
const sharedParent = { id: 'other-owner', capabilities: { canAddChildren: true } }
assert.deepEqual(newDriveFolder(sharedParent, '  Project files  ', []), {
  name: 'Project files',
  mimeType: 'application/vnd.google-apps.folder',
  parents: ['other-owner']
})
assert.throws(() => newDriveFolder({ id: 'read-only' }, 'Folder', []), /Editor/)
assert.throws(() => newDriveFolder(sharedParent, 'docs', [{ name: 'Docs' }]), /exists/)
for (const name of ['', '..', 'notes/sub', 'a\\b'])
  assert.throws(() => newDriveFolder(sharedParent, name, []))
console.log('Drive picker query, parent selection and folder creation checks passed')
