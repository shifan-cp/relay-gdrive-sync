import { sha256 } from './sha256.mjs'

import { limit, chunk, limitLabel } from './limits.mjs'
export { limit, chunk }

const hex = (digest) => Array.from(digest.digest(), (n) => n.toString(16).padStart(2, '0')).join('')

export async function fileDigest(file, signal, progress) {
  if (file.size > limit) throw Error('File exceeds ' + limitLabel + '.')
  const digest = sha256.create()
  for (let offset = 0; offset < file.size; offset += chunk) {
    signal?.throwIfAborted()
    digest.update(new Uint8Array(await file.slice(offset, offset + chunk).arrayBuffer()))
    progress?.(Math.min(file.size, offset + chunk), file.size)
  }
  return hex(digest)
}

export function sourceMetadata(file) {
  const type=file?.type || ''
  const mimeType=type.length<=100 && /^[a-z0-9.+_-]+\/[a-z0-9.+_-]+$/i.test(type) &&
    !/^application\/vnd\.google-apps\./i.test(type) ? type : 'application/octet-stream'
  const ms=file?.lastModified
  return Number.isSafeInteger(ms) && ms>0 && ms<253402300800000 ?
    {mimeType,modifiedTime:new Date(ms).toISOString()} : {mimeType}
}

export function byteRate(now = () => performance.now()) {
  let start = now(), base = 0, previous = 0, label = ''
  return (bytes) => {
    const time = now()
    if (bytes < previous) {
      base = bytes
      start = time
      label = ''
    }
    previous = bytes
    const elapsed = time - start
    if (bytes > base && elapsed > 0) {
      const rate = (bytes - base) * 1000 / elapsed
      const unit = rate >= 1048576 ? 'MB/s' : rate >= 1024 ? 'KB/s' : 'B/s'
      label = (rate / (unit === 'MB/s' ? 1048576 : unit === 'KB/s' ? 1024 : 1)).toFixed(1) + ' ' + unit
      if (elapsed >= 1500) {
        base = bytes
        start = time
      }
    }
    return label
  }
}

export function presence(value, now = Date.now()) {
  const time = Number(value)
  if (!Number.isFinite(time) || time <= 0) return 'Last seen unknown'
  const recent = now - time >= 0 && now - time < 180000
  return (recent ? 'Recently online' : 'Likely offline') + ' · Last seen ' + new Date(time).toLocaleString()
}

export async function* ranges(size, read, signal) {
  if (!Number.isSafeInteger(size) || size < 0 || size > limit) throw Error('Invalid transfer size.')
  for (let start = 0; start < size; start += chunk) {
    const end = Math.min(size, start + chunk)
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted()
      let blob
      try {
        blob = await read(start, end - 1, signal)
      } catch (error) {
        if (
          signal.aborted ||
          attempt >= 5 ||
          !(error.retry || error instanceof TypeError || error.name === 'TimeoutError')
        )
          throw error
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt))
        continue
      }
      if (blob.size !== end - start) throw Error('Drive returned an incomplete download.')
      yield blob
      break
    }
  }
}

// Only close the writable after the entire file has passed verification.
export async function streamDigest(size, read, progress, signal, writer) {
  const digest = sha256.create()
  let offset = 0
  for await (const blob of ranges(size, read, signal)) {
    digest.update(new Uint8Array(await blob.arrayBuffer()))
    if (writer) await writer.write(blob)
    progress((offset += blob.size))
  }
  signal.throwIfAborted()
  return hex(digest)
}

export function driveDownload(item, url, send, progress = () => {}, signal = new AbortController().signal) {
  const read = (start, end) =>
    send(
      url,
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout(180000)]),
        headers: { Range: 'bytes=' + start + '-' + end }
      },
      true
    )
  return {
    async download() {
      const size = Number(item.size)
      if (size > chunk) throw Error('Use streaming for large downloads.')
      for await (const blob of ranges(size, read, signal)) {
        progress(size)
        return blob
      }
      return new Blob()
    },
    stream: (writer) => streamDigest(Number(item.size), read, progress, signal, writer)
  }
}

// Keep the session URL in memory only. After interruption ask Drive which bytes it saved.
export async function uploadChunks(state, file, open, request, progress, signal) {
  const probe = !!state.url
  if (!state.url) {
    const response = await open()
    const location = response.headers.get('location')
    if (!location || new URL(location).origin !== 'https://www.googleapis.com')
      throw Error('Drive upload session unavailable.')
    state.url = location
  }
  return uploadRanges(state, file, request, progress, signal, probe)
}

export async function uploadRanges(state, file, request, progress, signal, probe) {
  let offset = 0
  while (true) {
    signal.throwIfAborted()
    const end = Math.min(offset + chunk, file.size)
    const range = probe ? '*/' + file.size : offset + '-' + (end - 1) + '/' + file.size
    const response = await request(
      state.url,
      {
        method: 'PUT',
        signal,
        redirect: 'error',
        headers: { 'Content-Range': 'bytes ' + range, 'Content-Type': sourceMetadata(file).mimeType },
        body: probe ? new Blob() : file.slice(offset, end)
      },
      'upload'
    )
    if (response.status === 404 || response.status === 410) {
      delete state.url
      throw Object.assign(Error('Upload session expired. Restarting file.'), { retry: true })
    }
    if (response.status !== 308) return response.json()
    const rangeHeader = response.headers.get('range')
    const next = rangeHeader ? Number(/^bytes=0-(\d+)$/i.exec(rangeHeader)?.[1]) + 1 : 0
    if (!Number.isSafeInteger(next) || next >= file.size || (!probe && (next <= offset || next > end)))
      throw Error('Drive did not confirm the uploaded range. Retry this file.')
    offset = next
    probe = false
    progress(offset)
  }
}

export function uploadQueue(send, update, online = () => navigator.onLine) {
  const jobs = []
  let running = 0
  function change(job, state, message = '') {
    job.state = state
    job.message = message
    update(job)
  }
  function pump() {
    for (const job of jobs) {
      if (running >= 2 || !online()) return
      if (job.state !== 'Queued' || job.controller) continue
      running++
      job.controller = new AbortController()
      change(job, 'Uploading')
      const item = job.items[job.done]
      Promise.resolve()
        .then(() =>
          send(job, item, job.controller.signal, (bytes) => {
            job.partial = bytes
            update(job)
          })
        )
        .then(() => {
          if (job.state === 'Cancelled') return
          job.bytes += item.file.size
          job.partial = 0
          job.items[job.done++] = null
          job.attempt = 0
          if (job.done === job.total) change(job, 'Uploaded')
          else if (job.state === 'Uploading') change(job, 'Queued')
        })
        .catch((error) => {
          if (job.state !== 'Uploading') return
          if (!online()) change(job, 'Queued')
          else if (
            (error.retry || error instanceof TypeError || error.name === 'TimeoutError') &&
            job.attempt < 5
          ) {
            const delay = 2000 * 2 ** job.attempt++
            change(job, 'Retrying', error.message)
            job.timer = setTimeout(() => resume(job), delay)
          } else change(job, 'Failed', error.message)
        })
        .finally(() => {
          job.controller = null
          running--
          pump()
        })
    }
  }
  function resume(job) {
    if (!['Paused', 'Retrying', 'Failed'].includes(job.state)) return
    clearTimeout(job.timer)
    if (job.state === 'Failed') job.attempt = 0
    change(job, 'Queued')
    pump()
  }
  function stop(job, cancel = false) {
    if (['Uploaded', 'Cancelled'].includes(job.state)) return
    clearTimeout(job.timer)
    job.controller?.abort()
    if (cancel) {
      job.items = []
      job.partial = 0
    }
    change(job, cancel ? 'Cancelled' : 'Paused')
    pump()
  }
  function add(info) {
    if (!info.items.length) throw Error('No files selected.')
    const job = {
      ...info,
      id: crypto.randomUUID(),
      done: 0,
      bytes: 0,
      partial: 0,
      attempt: 0,
      total: info.items.length,
      size: info.items.reduce((n, item) => n + item.file.size, 0)
    }
    jobs.push(job)
    change(job, 'Queued')
    pump()
    return job
  }
  function reconnect() {
    for (const job of jobs) if (job.state === 'Retrying') resume(job)
    pump()
  }
  return { add, stop, resume, reconnect, jobs }
}
