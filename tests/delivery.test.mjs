import assert from 'node:assert/strict'
import { deliver, confirmedDelivery, downloadMetadata, folderHistory } from '../web/transfer.mjs'
import { createHash } from 'node:crypto'
const digest = (x) => createHash('sha256').update(x).digest('hex')
const history=folderHistory([
  ['phone','pc','one'],['pc','phone','two'],['other','pc','unrelated']
].map(([sender,target,digest])=>({name:'Photos/a.jpg',appProperties:{sender,target,digest,kind:'mobile',sync:'yes'}})), 'phone','pc')
assert.deepEqual([...history.get('Photos/a.jpg')],['one','two'])
const received={name:'My Pics Edited/1692429039889 (1).jpg',appProperties:{
 kind:'receipt',target:'pc',parcel:'id',batch:'batch',sourceMtime:'1692429039889',sourceMime:'image/jpeg',digest:digest('photo'),bytes:'5'}}
const [meta]=downloadMetadata([received],'pc')
assert.equal(meta.originalName,'1692429039889 (1).jpg')
assert.equal(meta.path,received.name)
assert.equal(meta.mtime,1692429039889)
assert.equal(meta.mimeType,'image/jpeg')
assert.equal(downloadMetadata([received],'another').length,0)
const parcel = {
  id: 'temporary',
  name: 'docs/file.txt',
  size: 4,
  appProperties: {
    protocol: 'relay-transfer-1',
    kind: 'parcel',
    digest: digest('data'),
    target: 'pc'
  }
}
function fixture({ existing, download = 'data', badWrite = false, ack = true } = {}) {
  const events = []
  let saved = existing
  const dir = {
    getDirectoryHandle: async () => dir,
    async getFileHandle(name, opts) {
      if (saved === undefined && !opts?.create) throw new DOMException('missing', 'NotFoundError')
      return {
        getFile: async () => {
          events.push('read')
          return saved
        },
        createWritable: async () => ({
          write: async (v) => {
            events.push('write')
            saved = badWrite ? 'bad' : v
          },
          close: async () => events.push('close')
        })
      }
    }
  }
  const io = {
    device: 'pc',
    hash: digest,
    download: async () => download,
    confirm: async () => {
      events.push('receipt')
      if (!ack) throw Error('offline')
    },
    remove: async () => events.push('delete')
  }
  return { events, receive: (file = parcel) => deliver(file, dir, io) }
}
const good = fixture()
await good.receive()
assert.deepEqual(good.events, ['write', 'close', 'read', 'receipt'])
const retry = fixture({ existing: 'data' })
await retry.receive()
assert.deepEqual(retry.events, ['read', 'receipt'])
for (const options of [{ existing: 'mine' }, { badWrite: true }, { download: 'broken' }, { ack: false }]) {
  const f = fixture(options)
  await assert.rejects(f.receive())
  assert(!f.events.includes('delete'))
  if (options.existing) assert(!f.events.includes('write'))
}
for (const name of ['../file', 'a//b', '/unsafe']) {
  const f = fixture()
  await assert.rejects(f.receive({ ...parcel, name }))
  assert.equal(f.events.length, 0)
}
console.log('Receipt ordering, retries, conflicts and failed transfer checks passed')

import { address, intendedFor, destinationPath } from '../web/transfer.mjs'
const receiver = { id: 'desktop', name: 'Home PC' }
const registration = { name: 'home PC', appProperties: { kind: 'inbox', device: 'desktop' } }
const duplicate = { name: 'HOME pc', appProperties: { kind: 'inbox', device: 'other' } }
const waiting = {
  ...parcel,
  appProperties: { ...parcel.appProperties, sender: 'mobile', target: address(' Home PC ', [], 'mobile') }
}
assert.equal(intendedFor(waiting, [], receiver), false)
assert.equal(intendedFor(waiting, [registration], receiver), true)
const receipt = {
  name: waiting.name,
  appProperties: { ...waiting.appProperties, kind: 'receipt', parcel: waiting.id, target: receiver.id }
}
assert.equal(confirmedDelivery(waiting, [registration, receipt], receiver), true)
for (const key of ['digest', 'sender', 'target', 'parcel', 'protocol']) {
  const invalid = { ...receipt, appProperties: { ...receipt.appProperties, [key]: 'wrong' } }
  assert.equal(confirmedDelivery(waiting, [registration, invalid], receiver), false)
}
assert.equal(intendedFor(waiting, [registration], { ...receiver, id: 'other' }), false)
assert.equal(intendedFor(waiting, [registration, duplicate], receiver), false)
assert.throws(() => address('home pc', [registration, duplicate], 'mobile'))
assert.equal(address('home pc', [registration], 'mobile'), 'desktop')
assert.equal(destinationPath('Trips\\2026', 'pics/a.jpg'), 'Trips/2026/pics/a.jpg')
assert.equal(destinationPath('', 'a.jpg'), 'a.jpg')
for (const path of ['..', '/system', 'x/../y', 'D:\\Files', '//', 'abc/CON'])
  assert.throws(() => destinationPath(path, 'a.jpg'))
const created = []
const directory = {
  async getDirectoryHandle(name, options) {
    assert.equal(options.create, true)
    created.push(name)
    return directory
  },
  async getFileHandle() {
    return { getFile: async () => 'data' }
  }
}
const order = []
await deliver({ ...waiting, name: destinationPath('Photos/Trips', 'pics/a.jpg') }, directory, {
  device: waiting.appProperties.target,
  hash: digest,
  confirm: async () => order.push('receipt'),
  remove: async () => order.push('cleanup')
})
assert.deepEqual(created, ['Photos', 'Trips', 'pics'])
assert.deepEqual(order, ['receipt'])
console.log('Offline addressing and nested folder delivery checks passed')

import { deliveryHistory } from '../web/transfer.mjs'
{
  const row = (id, kind, extra = {}) => ({
    id,
    name: id,
    createdTime: id,
    appProperties: { kind, sender: 'pc', target: 'phone', digest: 'abc', ...extra }
  })
  const rows = Array.from({ length: 35 }, (_, i) => row('r' + (100 + i), 'receipt', { parcel: 'done' + i }))
  rows.push(
    row('Phone', 'inbox', { device: 'phone' }),
    row('a', 'routed'),
    row('b', 'parcel', { target: 'name:tablet' }),
    { ...row('c', 'receipt', { parcel: 'a' }), name: 'a' },
    row('d', 'parcel', { sender: 'other', target: 'tablet' })
  )
  const history = deliveryHistory(rows, { id: 'pc' })
  assert.equal(history.recent.length, 30)
  assert.equal(history.recent[0].name, 'r134')
  assert.deepEqual(
    history.active.map((r) => [r.state, r.route]),
    [['Waiting', 'To tablet']]
  )
  const incoming = deliveryHistory(rows, { id: 'phone' })
  assert.equal(incoming.active.length, 0)
  assert.equal(incoming.recent[0].route, 'From pc')
  assert.equal(deliveryHistory(rows, { id: 'unrelated' }).recent.length, 0)
  console.log('Transfer history, device visibility and receipt grouping passed')
}
