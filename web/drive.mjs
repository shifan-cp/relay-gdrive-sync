import { fileDigest, driveDownload, uploadChunks, chunk, limit } from './queue.mjs'
import { driveQuery } from './folders.mjs'

export const api = 'https://www.googleapis.com/drive/v3/files',
  folder = 'application/vnd.google-apps.folder'
export const json = (data) => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data)
})
export const pickerFields =
  'id,name,webContentLink,mimeType,appProperties,shared,owners(displayName,emailAddress),capabilities(canAddChildren,canDownload)'

export async function driveRequest(access, url, options = {}, binary = false, expire) {
  const r = await fetch(url, {
    ...options,
    cache: 'no-store',
    headers: { Authorization: 'Bearer ' + access, ...options.headers }
  })
  if (binary === 'upload' && [308, 404, 410].includes(r.status)) return r
  if (r.status === 401) expire()
  if (!r.ok)
    throw Object.assign(
      Error(
        r.status === 401
          ? 'Reconnect Google by reloading.'
          : (await r.json().catch(() => null))?.error?.message || 'Drive error ' + r.status
      ),
      { retry: r.status === 429 || r.status >= 500 }
    )
  if (options.headers?.Range && r.status !== 206) {
    await r.body?.cancel()
    throw Error('Drive did not honor the requested byte range.')
  }
  if (binary === 'upload') return r
  if (r.status === 204) return null
  return binary ? r.blob() : r.json()
}

export function driveFilesApi(request) {
  async function list(id, folders = false, picker = false, starred = false, send = request) {
    let pageToken = '',
      all = []
    do {
      const q = driveQuery(id, folders, starred)
      const fields =
        (picker ? pickerFields : 'id,name,mimeType,appProperties') + ',size,version,sha256Checksum'
      const data = await send(
        api +
          '?' +
          new URLSearchParams({
            q,
            pageToken,
            pageSize: 1000,
            fields: 'nextPageToken,incompleteSearch,files(' + fields + ')'
          })
      )
      if (data.incompleteSearch || !data.files) throw Error('Incomplete Drive listing.')
      all.push(...data.files)
      pageToken = data.nextPageToken
    } while (pageToken)
    return all.sort((a, b) => a.name.localeCompare(b.name))
  }

  async function driveParent(root, item, send = request) {
    let parent = root.id
    const parts = item.name.split('/'),
      name = parts.pop()
    for (const part of parts) {
      const matches = (await list(parent, false, false, false, send)).filter((f) => f.name === part)
      if (
        matches.length > 1 ||
        matches.some(
          (f) => f.mimeType !== folder || f.appProperties?.relayPair || f.appProperties?.kind === 'stage'
        )
      )
        throw Error('Choose a different destination for ' + part)
      parent =
        matches[0]?.id ||
        (await send(api, { method: 'POST', ...json({ name: part, mimeType: folder, parents: [parent] }) })).id
    }
    const existing = (await list(parent, false, false, false, send)).filter((f) => f.name === name)
    if (existing.some((f) => f.appProperties?.relayUpload === item.id && f.sha256Checksum === item.digest))
      return null
    if (existing.length)
      throw Error('Already in Drive: ' + item.name + '. Rename it or choose a different folder.')
    return parent
  }
  const dict = () => Object.create(null)
  const remoteFile = (f, report) => driveDownload(f, api + '/' + f.id + '?alt=media', request, report)
  async function currentHash(f, progress) {
    if (!f.id) return fileDigest(await f.handle.getFile(), undefined, progress)
    if (!Number.isSafeInteger(Number(f.size))) throw Error('Drive file size unavailable for ' + f.name)
    if (Number(f.size) > chunk) return remoteFile(f).stream()
    return fileDigest(await request(api + '/' + f.id + '?alt=media', {}, true))
  }
  async function scan({ phone, drive }, say) {
    const left = dict(),
      right = dict(),
      dirs = new Map([['', drive.id]]),
      types = new Map()
    function check(path, isDir) {
      const key = path.normalize().toLowerCase(),
        value = path + isDir
      if (types.has(key) && types.get(key) !== value) throw Error('Name or folder collision at ' + path)
      types.set(key, value)
    }
    async function walk(root, prefix, cloud) {
      const entries = []
      if (cloud) entries.push(...(await list(root)))
      else for await (const handle of root.values()) entries.push({ name: handle.name, handle })
      const seen = new Set()
      for (const f of entries) {
        const path = prefix + f.name
        if (cloud && (f.appProperties?.relayPair || f.appProperties?.kind === 'stage'))
          throw Error('Choose a sync folder outside the Relay transfer at ' + path)
        if (!f.name || /[\/\\]/.test(f.name) || ['.', '..'].includes(f.name) || seen.has(f.name))
          throw Error('Unsafe or duplicate path ' + path)
        seen.add(f.name)
        const dir = cloud ? f.mimeType === folder : f.handle.kind === 'directory'
        check(path, dir)
        if (dir) {
          if (cloud) dirs.set(path + '/', f.id)
          await walk(cloud ? f.id : f.handle, path + '/', cloud)
        } else {
          if (cloud && f.mimeType.startsWith('application/vnd.google-apps.'))
            throw Error('Unsupported Google document or shortcut at ' + path)
          if (cloud && !Number.isSafeInteger(Number(f.size)))
            throw Error('Drive file size unavailable at ' + path)
          if (Number(f.size) > limit) throw Error('Over 15 GiB at ' + path)
          say('Checking ' + path)
          // Drive supplies a digest for stored binary files. Recheck actual bytes in apply.
          f.hash =
            cloud && /^[a-f0-9]{64}$/.test(f.sha256Checksum)
              ? f.sha256Checksum
              : await currentHash(f, (done, size) => {
                  if (size > chunk) say('Checking ' + path + ' - ' + Math.floor((100 * done) / size) + '%')
                })
          ;(cloud ? right : left)[path] = f
        }
      }
    }
    const meta = await request(api + '/' + drive.id + '?fields=trashed,mimeType')
    if (meta.trashed || meta.mimeType !== folder) throw Error('Drive folder unavailable.')
    await walk(phone, '', false)
    await walk(drive.id, '', true)
    return { left, right, dirs }
  }
  async function apply({ path, toDrive }, { left, right, dirs }, { phone, drive }, report) {
    const [src, dst] = toDrive ? [left[path], right[path]] : [right[path], left[path]]
    const parts = path.split('/'),
      name = parts.pop()
    if (!src) throw Error('Source file unavailable: ' + path)
    const streaming = !toDrive && Number(src.size) > chunk
    const blob = toDrive
      ? await src.handle.getFile()
      : streaming
        ? null
        : await request(api + '/' + src.id + '?alt=media', {}, true)
    const size = toDrive ? blob.size : Number(src.size)
    const update = (bytes) => report(path + ' - ' + Math.round((bytes * 100) / size) + '%')
    if ((blob && (await fileDigest(blob)) !== src.hash) || (dst && (await currentHash(dst)) !== dst.hash))
      throw Error('File changed at ' + path)
    if (toDrive) {
      let prefix = '',
        parent = drive.id
      for (const part of parts) {
        prefix += part + '/'
        if (!dirs.has(prefix))
          dirs.set(
            prefix,
            (
              await request(api, {
                method: 'POST',
                ...json({ name: part, mimeType: folder, parents: [parent] })
              })
            ).id
          )
        parent = dirs.get(prefix)
      }
      const url = api.replace('/drive/', '/upload/drive/')
      if (size > chunk) {
        const signal = new AbortController().signal
        const state = {}
        const open = () =>
          request(
            url + (dst ? '/' + dst.id : '') + '?uploadType=resumable&fields=id,sha256Checksum',
            {
              method: dst ? 'PATCH' : 'POST',
              signal: AbortSignal.timeout(180000),
              headers: {
                'Content-Type': 'application/json',
                'X-Upload-Content-Type': 'application/octet-stream',
                'X-Upload-Content-Length': String(size)
              },
              body: JSON.stringify(dst ? {} : { name, parents: [parent] })
            },
            'upload'
          )
        const put = (url, options, type) =>
          request(url, { ...options, signal: AbortSignal.timeout(180000) }, type)
        for (let attempt = 0; ; attempt++) {
          try {
            const result = await uploadChunks(state, blob, open, put, update, signal)
            if (!result.id || result.sha256Checksum !== src.hash)
              throw Error('Upload verification failed at ' + path)
            return
          } catch (error) {
            if (attempt >= 5 || !(error.retry || error instanceof TypeError || error.name === 'TimeoutError'))
              throw error
            await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt))
          }
        }
      }
      if (dst)
        return request(url + '/' + dst.id + '?uploadType=media', {
          method: 'PATCH',
          body: blob,
          headers: { 'Content-Type': 'application/octet-stream' }
        })
      const boundary = crypto.randomUUID()
      const body = new Blob([
        '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
        JSON.stringify({ name, parents: [parent] }),
        '\r\n--' + boundary + '\r\nContent-Type: application/octet-stream\r\n\r\n',
        blob,
        '\r\n--' + boundary + '--\r\n'
      ])
      return request(url + '?uploadType=multipart', {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }
      })
    }
    let dir = phone
    for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
    if (!dst) {
      try {
        await dir.getFileHandle(name)
        throw Error('File appeared at ' + path)
      } catch (e) {
        if (e.name !== 'NotFoundError') throw e
      }
    }
    const handle = dst?.handle || (await dir.getFileHandle(name, { create: true }))
    const writer = await handle.createWritable()
    try {
      if (streaming) {
        if ((await remoteFile(src, update).stream(writer)) !== src.hash)
          throw Error('File changed at ' + path)
        if (dst && (await currentHash(dst)) !== dst.hash) throw Error('File changed at ' + path)
      } else await writer.write(blob)
      await writer.close()
    } catch (error) {
      try {
        await writer.abort()
      } catch {}
      throw error
    }
  }
  return { list, driveParent, scan, apply }
}
