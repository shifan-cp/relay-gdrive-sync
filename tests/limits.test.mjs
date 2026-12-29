import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { batchBytes, checkDriveSpace, chunk, limit, limitGiB, limitLabel } from '../web/limits.mjs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
assert.ok(read('android/Transfer.java').includes('LIMIT_GIB = ' + limitGiB + ';'))
assert.equal(read('web/index.html').split(limitLabel).length, 3)
const batch = (...sizes) => sizes.map(size => ({ file: { size } }))
assert.equal(batchBytes(batch(limit - 1, 1)), limit)
assert.throws(() => batchBytes(batch(limit - 1, 2)), /100 GiB/)
assert.equal(batchBytes(batch(limit)), limit)
const quota = (capacity, usage) => async () => ({ storageQuota: { limit: capacity, usage } })
await checkDriveSpace(quota(String(limit + 1), '1'), limit)
await assert.rejects(checkDriveSpace(quota(String(limit), '1'), limit), /Not enough space/)
await checkDriveSpace(quota(undefined, '100'), limit)
await checkDriveSpace(async () => { throw new TypeError('Network') }, limit)
await assert.rejects(checkDriveSpace(async () => { throw new DOMException('', 'AbortError') }, limit), /AbortError/)
let calls = 0
await checkDriveSpace(async () => { calls++ }, chunk)
assert.equal(calls, 0)
