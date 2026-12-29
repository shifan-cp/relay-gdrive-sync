import { checkDriveSpace, limitLabel } from './limits.mjs'
import { sourceMetadata, byteRate, chunk, driveDownload, fileDigest, limit, presence, uploadChunks, uploadQueue, uploadRanges } from './queue.mjs'
import { parallel } from './jobs.mjs'
import { staging } from './staging.mjs'
import { folderFiles } from './mobile.mjs'
const isParcel = (p) => p.kind === 'parcel' || p.kind === 'routed'
const space = 'appDataFolder'
const version = 'relay-transfer-1'
const fields =
  'id,name,description,webContentLink,size,appProperties,createdTime,sha256Checksum,parents,mimeType,ownedByMe'
const $ = (id) => document.getElementById(id)

async function storageRequest(action, body, signal, headers = {}) {
  const response = await fetch('/auth/storage-' + action, {
    method: 'POST', redirect: 'manual', cache: 'no-store', body, headers,
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)])
  })
  if (!response.ok && response.status !== 308) {
    const message = response.status === 507 ? 'Temporary Drive is full. Use personal Drive.' :
      response.status === 413 ? 'Temporary storage limit reached. Use your own Drive.' :
      response.status === 410 ? 'Temporary copy expired after 3 days. Send it again.' :
      response.status === 404 ? 'Temporary file unavailable. Ask the sender to send it again.' :
      'Temporary storage unavailable. Check your sign-in and retry.'
    throw Object.assign(Error(message), { retry: response.status >= 500 || response.status === 429 })
  }
  return response
}
async function temporaryUpload(item, job, progress, signal) {
  const probe = !!item.url
  if (!probe) {
    const result = await (await storageRequest('open', JSON.stringify({
      operation: 'write', batch: job.id, part: item.id, size: item.file.size,
      name:item.name.split('/').at(-1), mimeType:sourceMetadata(item.file).mimeType, mtime:item.file.lastModified
    }), signal)).json()
    if (result.id) return result
    if (!result.ticket) throw Error('Temporary storage did not return an upload session.')
    item.url = result.ticket
  }
  return uploadRanges(item, item.file, async (ticket, options) => {
    const response = await storageRequest('chunk', options.body, signal, {
      ...options.headers, 'X-Relay-Ticket': ticket
    })
    return response.headers.get('X-Relay-Continue') === '1'
      ? new Response(null, { status: 308, headers: response.headers }) : response
  }, progress, signal, probe)
}
async function temporaryReader(id, signal) {
  const { ticket } = await (await storageRequest('open', JSON.stringify({ operation: 'read', id }), signal)).json()
  return async (_, options) => {
    const response = await storageRequest('chunk', null, signal, {
      'X-Relay-Ticket': ticket, 'X-Relay-Range': options.headers.Range
    })
    if (response.status !== 206) throw Error('Invalid temporary download range.')
    return response.blob()
  }
}

function pathParts(path) {
  const parts = path.split('/')
  if (parts.some((s) => !s || s === '.' || s === '..' || /[\\\x00-\x1f]/.test(s)))
    throw Error('Invalid path.')
  if (
    parts.some(
      (s) => /[<>:"|?*]/.test(s) || /[. ]$/.test(s) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])([.]|$)/i.test(s)
    )
  )
    throw Error('Use folder and file names valid on both PC and phone.')
  return parts
}
function expired(row) {
  return row.appProperties.temporary === 'yes' && Date.parse(row.createdTime) + 72 * 3600000 <= Date.now()
}
export function folderHistory(rows, local, peer) {
  const received = new Set(rows.filter(r=>r.appProperties.kind==='receipt').map(r=>r.appProperties.parcel))
  const known = new Map()
  for (const row of rows) {
    const {name,appProperties:p} = row
    if (expired(row) && !received.has(p.fileId)) continue
    if (!['mobile','delivery'].includes(p.kind) || p.sync !== 'yes' ||
        !((p.sender === local && p.target === peer) || (p.sender === peer && p.target === local))) continue
    if (!known.has(name)) known.set(name,new Set())
    known.get(name).add(p.digest)
  }
  return known
}
export function destinationPath(folder, file) {
  const prefix = folder.trim().replaceAll('\\', '/').replace(/\/+$/, '')
  if (folder.trim() && !prefix) throw Error('Enter a relative folder path.')
  return pathParts(prefix ? prefix + '/' + file : file).join('/')
}
const fileCount = (n) => n + ' file' + (n === 1 ? '' : 's')
const normalize = (name) => name.trim().normalize('NFC').toLowerCase()
export function address(name, rows, sender) {
  const key = normalize(name)
  if (!key || new TextEncoder().encode(key).length > 96) throw Error('Enter a unique, shorter device name.')
  const matches = rows.filter((r) => r.appProperties.kind === 'inbox' && normalize(r.name) === key)
  if (matches.length > 1)
    throw Error('Multiple devices share this name. Choose the exact device from the list.')
  if (matches.length && matches[0].appProperties.device === sender) throw Error('Choose another device.')
  return matches.length ? matches[0].appProperties.device : 'name:' + key
}
export function intendedFor(row, rows, self) {
  const p = row.appProperties
  if (p.target === self.id) return true
  if (!self.name || p.target !== 'name:' + normalize(self.name) || p.sender === self.id) return false
  const matches = rows.filter(
    (r) => r.appProperties.kind === 'inbox' && normalize(r.name) === normalize(self.name)
  )
  return matches.length === 1 && matches[0].appProperties.device === self.id
}

function pendingRecords(rows) {
  const receipts = new Map(
    rows.filter((r) => r.appProperties.kind === 'receipt').map((r) => [r.appProperties.parcel, r])
  )
  return rows.filter((row) => {
    const p = row.appProperties,
      receipt = receipts.get(row.id)
    if (!isParcel(p) || !receipt) return true
    const r = receipt.appProperties
    return !(
      r.sender === p.sender &&
      r.digest === p.digest &&
      receipt.name === row.name &&
      (r.target === p.target || p.target?.startsWith('name:'))
    )
  })
}

function copyName(name,id) {
  const dot=name.lastIndexOf('.')
  const position=dot>0?dot:name.length
  return name.slice(0,position)+' (Relay '+id.replace(/[^a-zA-Z0-9_-]/g,'').slice(-10)+')'+name.slice(position)
}
export function downloadMetadata(rows,device) {
  const output=[]
  for (const row of rows) {
    const p=row.appProperties
    if(p.kind!=='receipt'||p.target!==device||p.confirmation==='manual'||!p.sourceMime||
       !/^[a-f0-9]{64}$/.test(p.digest)||!p.parcel)continue
    const path=row.name.split('/')
    const filename=path.pop()
    path.push(p.keptBoth==='yes'?copyName(filename,p.parcel):filename)
    const ms=Number(p.sourceMtime)
    output.push({transfer:p.batch,originalName:filename,path:path.join('/'),mimeType:p.sourceMime,
      bytes:Number(p.bytes),mtime:Number.isSafeInteger(ms)&&ms>0&&ms<253402300800000?ms:0,
      sha256:p.digest,received:row.createdTime})
  }
  return output.sort((a,b)=>String(b.received).localeCompare(String(a.received)))
}
export function deliveryHistory(rows, self) {
  rows = pendingRecords(rows)
  const devices = new Map(),
    receipts = new Map(),
    pending = new Set()
  for (const row of rows) {
    const p = row.appProperties
    if (p.kind === 'inbox') devices.set(p.device, row.name)
    if (isParcel(p)) pending.add(row.id)
    if (p.kind === 'receipt' && (p.sender === self.id || p.target === self.id)) {
      const previous = receipts.get(p.parcel)
      if (!previous || previous.createdTime < row.createdTime) receipts.set(p.parcel, row)
    }
  }
  function device(id) {
    if (!id) return 'Unknown device'
    if (id.startsWith('name:')) return id.slice(5)
    const short = id.slice(0, 6)
    return devices.has(id) ? devices.get(id) + ' (' + short + ')' : short
  }
  function entry(row, state) {
    const p = row.appProperties
    const route = p.sender === self.id ? 'To ' + device(p.target) : 'From ' + (p.phone || device(p.sender))
    return { state, route, name: row.name, time: row.createdTime, batch: p.batch, description: row.description }
  }
  const active = [],
    recent = []
  for (const row of rows) {
    const p = row.appProperties
    if (!isParcel(p) || (p.sender !== self.id && !intendedFor(row, rows, self))) continue
    if (expired(row)) recent.push(entry(row,'Expired'))
    else active.push(entry(row, 'Waiting'))
  }
  for (const [id, row] of receipts)
    if (!pending.has(id))
      recent.push(
        entry(row, row.appProperties.confirmation === 'manual' ? 'Confirmed by receiver' : 'Delivered')
      )
  const newest = (a, b) => b.time.localeCompare(a.time)
  return { active: active.sort(newest), recent: recent.sort(newest).slice(0, 30) }
}

export async function deliver(item, folder, io) {
  const props = item.appProperties
  if (
    !isParcel(props) ||
    props.target !== io.device ||
    props.protocol !== version ||
    !/^[a-f0-9]{64}$/.test(props.digest) ||
    Number(item.size) > limit
  )
    throw Error('Invalid transfer.')
  const parts = pathParts(item.name)
  let name = parts.pop()
  if (io.copy) name=copyName(name,item.id)
  let dir = folder
  for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
  let handle
  try {
    handle = await dir.getFileHandle(name)
  } catch (e) {
    if (e.name !== 'NotFoundError') throw e
  }
  const streaming = Number(item.size) > chunk
  const retry =
    streaming &&
    handle &&
    io.pending?.handle &&
    (await handle.isSameEntry(io.pending.handle)) &&
    (await handle.getFile()).size === 0
  if (!handle || retry) {
    const blob = streaming ? null : await io.download(item)
    if (blob && (await io.hash(blob)) !== props.digest) throw Error('Download failed verification.')
    io.signal?.throwIfAborted()
    // Do not replace a file added while the transfer was downloading.
    if (!retry)
      try {
        await dir.getFileHandle(name)
        throw Error('File appeared during transfer. Retry.')
      } catch (e) {
        if (e.name !== 'NotFoundError') throw e
      }
    handle ??= await dir.getFileHandle(name, { create: true })
    if (streaming && io.pending) io.pending.handle = handle
    const writer = await handle.createWritable()
    try {
      if (streaming) {
        if ((await io.stream(writer)) !== props.digest) throw Error('Download failed verification.')
      } else await writer.write(blob)
      io.signal?.throwIfAborted()
      await writer.close()
    } catch (e) {
      await writer.abort?.().catch(() => {})
      throw e
    }
  }
  if ((await io.hash(await handle.getFile())) !== props.digest)
    throw Object.assign(Error('Different file already exists. Move it and retry or keep both.'), {
      conflict: true
    })
  await io.confirm(item)
}

export function confirmedDelivery(item, rows, device) {
  const p = item.appProperties
  return (
    isParcel(p) &&
    p.protocol === version &&
    !!p.sender &&
    !!item.id &&
    /^[a-f0-9]{64}$/.test(p.digest) &&
    intendedFor(item, rows, device) &&
    rows.some((row) => {
      const r = row.appProperties
      return (
        r.kind === 'receipt' &&
        r.protocol === version &&
        r.parcel === item.id &&
        r.sender === p.sender &&
        r.target === device.id &&
        r.digest === p.digest &&
        row.name === item.name
      )
    })
  )
}

export function transfers({
  api,
  request,
  store,
  run,
  active,
  checkInbox,
  browseDrive,
  driveParent,
  onDevices,
  offerDownload,
  pickFolder,
  resetDriveFiles,
  confirmShare
}) {
  let self,
    account,
    registrations = []
  const destinations = new Map(),
    deferred = new Set(),
    denied = new Set()
  const folderError = e => ['NotAllowedError','SecurityError','NoModificationAllowedError','NotFoundError'].includes(e?.name)
  const accessHelp = 'Folder access lost. Choose a writable folder such as Documents/Relay. Your files are still queued.'
  async function writable(folder) {
    if (!folder?.queryPermission) return true
    try { return await folder.queryPermission({mode:'readwrite'}) === 'granted' }
    catch { return false }
  }
  function changeDestination(key) {
    if (!active() || !self) return
    // Open the picker directly in the click handler while user activation is valid.
    run(async () => {
      try {
        const folder = await pickFolder('readwrite')
        await checkInbox({handle:folder,label:folder.name})
        if (!await writable(folder)) throw Error(accessHelp)
        destinations.set(key,folder)
        denied.delete(key)
        deferred.delete(key)
        paused.delete(key)
      } catch(e) {
        if (e.name !== 'AbortError') status(e.message)
      }
    }).then(() => { if (destinations.has(key)) poll() })
  }
  let uploadFolder,
    extra = null,
    sourceFiles = [],
    googleName = '',
    primaryEmail = ''
  const primaryStorage = staging(api, request)
  const storageFor = (client) => (client ? staging(api, client.request) : primaryStorage)
  const status = (msg) => ($('deliveryStatus').textContent = msg)
  function card(host, title, batch, description) {
    const box = document.createElement('div'),
      heading = document.createElement('strong')
    const detail = document.createElement('small'),
      bar = document.createElement('progress')
    const actions = document.createElement('div')
    box.className = 'transferCard'
    heading.textContent = title
    bar.setAttribute('aria-label', title)
    box.append(heading)
    if (description) {
      const note = document.createElement('span')
      note.textContent = description
      box.append(note)
    }
    if (batch) {
      const code = document.createElement('code')
      code.className = 'transferId'
      code.textContent = 'ID ' + batch
      box.append(code)
    }
    box.append(bar, detail, actions)
    host.append(box)
    return { box, detail, bar, actions }
  }
  function button(view, label, click) {
    const b = document.createElement('button')
    b.className = 'transferControl'
    b.textContent = label
    b.onclick = click
    view.actions.append(b)
  }
  const pendingUploads = () => queue.jobs.some((j) => !['Uploaded', 'Cancelled'].includes(j.state))
  const queue = uploadQueue(sendItem, (job) => {
    const view = (job.view ??= card($('uploads'), job.title, job.drive ? null : job.id, job.description))
    view.bar.max = job.size || job.total
    view.bar.value = job.size ? job.bytes + job.partial : job.done
    $('uploadCount').textContent =
      queue.jobs.filter((j) => !['Uploaded', 'Cancelled'].includes(j.state)).length + ' active'
    const state = job.state === 'Queued' && !navigator.onLine ? 'Waiting for connection' : job.state
    if (job.state === 'Uploading' && !job.rate) job.rate = byteRate()
    if (job.rate) job.speed = job.rate(job.bytes + job.partial)
    if (job.state !== 'Uploading') job.rate = null
    view.detail.textContent = [
      state,
      ['Uploading','Uploaded'].includes(job.state) && job.speed && '↑ ' + job.speed,
      job.done + ' / ' + job.total + ' files',
      Math.floor((100 * view.bar.value) / view.bar.max) + '%',
      job.message
    ]
      .filter(Boolean)
      .join(' · ')
    if (job.drawn === job.state) return
    job.drawn = job.state
    view.actions.replaceChildren()
    if (['Uploaded', 'Cancelled'].includes(job.state)) {
      button(view, 'Dismiss', () => {
        view.box.remove()
        queue.jobs.splice(queue.jobs.indexOf(job), 1)
      })
      setTimeout(poll, 0)
      return
    }
    if (['Failed', 'Retrying', 'Paused'].includes(job.state))
      button(view, job.state === 'Paused' ? 'Resume' : 'Retry now', () => queue.resume(job))
    else button(view, 'Pause', () => queue.stop(job))
    button(view, 'Cancel', () => queue.stop(job, true))
  })
  // The storage account can write file bytes and grant file access. Only
  // the signed-in account can address a device or publish a receipt.
  async function publishDelivery(client, email, file, props, signal) {
    if (!client) return writeNotice(file, props, signal)
    if (!email || client !== extra || email !== primaryEmail) throw Error('Reconnect the sending accounts.')
    const url = api + '/' + encodeURIComponent(file.id)
    try {
      await client.request(url + '/permissions?sendNotificationEmail=false', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: email })
      })
    } catch (error) {
      if (signal?.aborted || error.retry) throw error
      // A shared parent may already give the primary account access.
    }
    const readable = await request(url + '?fields=id,size,sha256Checksum,capabilities(canDownload)', { signal })
      .catch(error => {
        if (signal?.aborted || error.retry) throw error
        throw Error('Copy stored, but ' + email + ' cannot read it. Grant that account access and retry, or send using your primary Drive.')
      })
    if (readable.id !== file.id || readable.capabilities?.canDownload !== true ||
        readable.sha256Checksum !== props.digest || Number(readable.size) !== Number(file.size))
      throw Error('The primary account could not verify this copy. Check Drive download permissions and retry.')
    if (client !== extra || email !== primaryEmail) throw Error('Sending account changed.')
    await writeNotice(file, props, signal)
  }
  async function writeNotice(file, props, signal) {
    const notice = await create(file.name, { ...props, kind: 'delivery', fileId: file.id,
      bytes: String(file.size) }, null, signal, space, request, file.description)
    if (!notice.id) throw Error('Could not confirm the transfer notice.')
  }
  async function sendItem(job, item, signal, progress) {
    const send = job.client?.request || request
    const { name, file } = item
    if (job.account !== account || job.sender !== self?.id) throw Error('Switch back to the sending account.')
    signal.throwIfAborted()
    item.digest ??= await fileDigest(file, signal, (done, size) => {
      if (size > chunk && !signal.aborted)
        job.view.detail.textContent = 'Checking ' + name + ' - ' + Math.floor((100 * done) / size) + '%'
    })
    signal.throwIfAborted()
    progress(job.partial)
    const original=sourceMetadata(file)
    const props = job.drive
      ? { relayUpload: item.id }
      : {
          ...job.properties,
          sourceMime:original.mimeType,
          ...(original.modifiedTime?{sourceMtime:String(file.lastModified)}:{}),
          sender: job.sender,
          digest: item.digest,
          batch: job.id,
          part: item.id,
          total: String(job.total)
        }
    if (item.started && !job.drive) {
      // A lost response can mean Drive already stored the file, or the PC even received it.
      const found = (await records()).find((r) => {
        const p = r.appProperties
        return (
          p.sender === job.sender &&
          p.part === item.id &&
          p.digest === item.digest &&
          (p.kind === 'receipt' || (isParcel(p) && r.sha256Checksum === item.digest))
        )
      })
      if (found) return
      if (!job.temporary && !item.stored) {
        const stored = (await listRecords('drive', send)).find(r =>
          r.ownedByMe && r.appProperties.kind === 'stored' && r.appProperties.part === item.id &&
          r.parents?.includes(job.stage) && r.sha256Checksum === item.digest)
        if (stored) item.stored = stored.id
      }
    }
    const publish = () => publishDelivery(job.client, job.email,
      { id: item.stored, name, size: file.size, description: job.description }, props, signal)
    if (item.stored) return publish()
    if (job.temporary) {
      const result = await temporaryUpload(item, job, progress, signal)
      if (!result.id || result.sha256Checksum !== item.digest || Number(result.size) !== file.size)
        throw Error('Temporary upload failed verification.')
      item.stored = result.id
      return publish()
    }
    const parent = job.drive
      ? await driveParent(job.drive, item, send)
      : await storageFor(job.client).begin(job)
    if (!parent) return
    const metadata = !job.drive
      ? { protocol: version, kind: 'stored', part: item.id }
      : props
    item.started = true
    signal.throwIfAborted()
    let result
    const timed = () => AbortSignal.any([signal, AbortSignal.timeout(180000)])
    if (file.size > 4 * 1024 ** 2) {
      const open = () =>
        send(
          api.replace('/drive/', '/upload/drive/') + '?uploadType=resumable&fields=' + fields,
          {
            method: 'POST',
            signal: timed(),
            headers: {
              'Content-Type': 'application/json',
              'X-Upload-Content-Type': original.mimeType,
              'X-Upload-Content-Length': String(file.size)
            },
            body: JSON.stringify({
              name: file.name,
              ...original,
              parents: [parent],
              appProperties: metadata
            })
          },
          'upload'
        )
      const put = (url, options, type) => send(url, { ...options, signal: timed() }, type)
      result = await uploadChunks(item, file, open, put, progress, signal)
    } else result = await create(file.name, metadata, file, timed(), parent, send)
    if (!result.id || result.sha256Checksum !== item.digest) throw Error('Could not verify ' + name)
    if (!job.drive) {
      item.stored = result.id
      await publish()
    }
  }
  async function records() {
    const client = extra
    const [privateRows, main, other] = await Promise.all([
      listRecords(space),
      visibleRecords(null),
      client
        ? visibleRecords(client).catch((e) => {
            $('driveMessage').textContent = 'Extra Drive paused. ' + e.message
            return []
          })
        : []
    ])
    const pointers = privateRows.filter(r => ['mobile', 'delivery'].includes(r.appProperties.kind))
    const deliveries = new Map()
    for (const row of pointers) {
      const p = row.appProperties
      if (!/^[a-zA-Z0-9_-]+$/.test(p.fileId || '') || !/^[a-f0-9]{64}$/.test(p.digest) ||
          !/^\d+$/.test(p.bytes) || Number(p.bytes) > limit || !p.sender || !p.target) continue
      deliveries.set(p.fileId, { id: p.fileId, name: row.name, size: p.bytes, createdTime: row.createdTime, description: row.description,
        sha256Checksum: p.digest, appProperties: { ...p, kind: 'parcel' } })
    }
    const legacy = other.filter(row => !deliveries.has(row.id))
    return pendingRecords([...privateRows, ...main, ...legacy, ...deliveries.values()])
  }
  async function visibleRecords(client) {
    const visible = await listRecords('drive', client?.request || request)
    const folders = new Set(
      visible
        .filter(
          (r) =>
            r.appProperties.kind === 'stage' &&
            r.ownedByMe &&
            (client ? r.appProperties.relayOwner === account : !r.appProperties.relayOwner) &&
            r.mimeType === 'application/vnd.google-apps.folder'
        )
        .map((r) => r.id)
    )
    return visible
      .filter(
        (r) =>
          folders.has(r.id) ||
          (isParcel(r.appProperties) &&
            r.ownedByMe &&
            folders.has(r.appProperties.stage) &&
            r.parents?.includes(r.appProperties.stage))
      )
      .map((r) => ({ ...r, client }))
  }
  async function listRecords(where, send = request) {
    let pageToken = '',
      all = []
    do {
      const params = new URLSearchParams({
        spaces: where,
        fields: 'nextPageToken,incompleteSearch,files(' + fields + ')',
        pageSize: 1000,
        q: "trashed=false and appProperties has { key='protocol' and value='" + version + "' }"
      })
      if (pageToken) params.set('pageToken', pageToken)
      const data = await send(api + '?' + params)
      if (data.incompleteSearch || !data.files) throw Error('Incomplete transfer list.')
      all.push(...data.files.filter((file) => file.appProperties?.kind))
      pageToken = data.nextPageToken
    } while (pageToken)
    return all
  }
  async function create(name, properties, blob, signal, parent = space, send = request, description) {
    const meta = {
      name,
      parents: [parent],
      appProperties: parent === space ? { protocol: version, ...properties } : properties
    }
    if (blob) Object.assign(meta,sourceMetadata(blob))
    if (parent === space && description) meta.description = description
    const url = api.replace('/drive/', '/upload/drive/')
    const boundary = crypto.randomUUID()
    const body = new Blob([
      '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify(meta),
      '\r\n--' + boundary + '\r\nContent-Type: ' + sourceMetadata(blob).mimeType + '\r\n\r\n',
      blob || '',
      '\r\n--' + boundary + '--\r\n'
    ])
    return send(url + '?uploadType=multipart&fields=' + fields, {
      method: 'POST',
      body,
      signal,
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }
    })
  }
  let requestedBatch
  function openBatch(id) {
    if (denied.has(id)) return changeDestination(id)
    requestedBatch = id
    deferred.delete(id)
    poll()
  }
  function inboxCards(rows) {
    const groups = new Map()
    for (const row of rows) {
      if (!isParcel(row.appProperties) || expired(row) || !intendedFor(row, rows, self)) continue
      const key = row.appProperties.batch || row.id
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(row)
    }
    $('waitingQueue').replaceChildren(...Array.from(groups, ([key, items]) => {
      const item = items[0], p = item.appProperties
      const box = document.createElement('article')
      const title = document.createElement('strong'), code = document.createElement('code')
      const detail = document.createElement('small'), open = document.createElement('button')
      title.textContent = item.description || item.name
      code.textContent = 'ID ' + key
      code.className = 'transferId'
      const sender = p.phone || registrations.find(r => r.appProperties.device === p.sender)?.name || 'another device'
      detail.textContent = 'From ' + sender + ' · ' + fileCount(items.length) + ' waiting · ' + item.name
      open.textContent = denied.has(key) ? 'Choose another folder' : 'Review transfer'
      open.onclick = () => openBatch(key)
      box.append(title, code, detail, open)
      return box
    }))
  }
  function render(rows) {
    registrations = rows.filter((r) => r.appProperties.kind === 'inbox')
    inboxCards(rows)
    const target = $('destination'),
      previous = target.value
    target.replaceChildren(new Option('Choose receiving device', ''))
    target.add(new Option('Google Drive', 'drive'))
    const others = registrations.filter((r) => r.appProperties.device !== self.id)
    onDevices(self, others)
    $('deviceList').replaceChildren(
      ...others.map((r) => {
        const el = document.createElement('article'),
          info = document.createElement('small')
        el.textContent = r.name + ' · ' + r.appProperties.device.slice(0, 6)
        info.textContent = presence(r.appProperties.seen)
        el.append(info)
        return el
      })
    )
    for (const r of rows) {
      const p = r.appProperties
      if (p.kind === 'inbox' && p.device !== self.id)
        target.add(new Option(r.name + ' (' + p.device.slice(0, 6) + ')', p.device))
    }
    target.add(new Option('New or offline device...', 'new'))
    const names = new Set(
      rows
        .filter(
          (r) =>
            isParcel(r.appProperties) &&
            r.appProperties.target?.startsWith('name:') &&
            r.appProperties.sender !== self.id
        )
        .map((r) => r.appProperties.target.slice(5))
    )
    const options = $('pendingNames'),
      chosen = options.value
    options.replaceChildren(new Option('Choose a pending device name', ''))
    for (const name of names) {
      const taken = rows.filter((r) => r.appProperties.kind === 'inbox' && normalize(r.name) === name)
      if (!taken.length) options.add(new Option(name, name))
    }
    options.hidden = options.options.length === 1
    if (names.has(chosen)) options.value = chosen
    if (previous && [...target.options].some((o) => o.value === previous)) target.value = previous
    showTarget()
    const outgoing = new Map()
    for (const row of rows) {
      if (expired(row)) continue
      const p = row.appProperties
      if (!isParcel(p) || p.sender !== self.id) continue
      const key = p.batch || row.id
      if (!outgoing.has(key)) outgoing.set(key, [])
      outgoing.get(key).push(row)
    }
    $('outgoing').replaceChildren()
    $('uploadCount').textContent =
      queue.jobs.filter((j) => !['Uploaded', 'Cancelled'].includes(j.state)).length +
      ' active · ' +
      outgoing.size +
      ' waiting'
    for (const files of outgoing.values()) {
      const p = files[0].appProperties
      const device =
        registrations.find((r) => r.appProperties.device === p.target)?.name || p.target.replace(/^name:/, '')
      const view = card($('outgoing'), files[0].name.split('/')[0] + ' → ' + device, p.batch, files[0].description)
      view.bar.hidden = true
      view.detail.textContent = files.length + ' waiting in Drive'
      const older = files.filter(file => file.client && file.appProperties.stage)
      if (older.length) button(view, 'Enable primary account download', () => locked(async () => {
        if (!await confirmShare(primaryEmail, older.length)) return
        for (const file of older) await publishDelivery(file.client, primaryEmail, file, file.appProperties)
        await check()
      }))
    }
    const metadata=downloadMetadata(rows,self.id)
    $('metadataExport').hidden=!metadata.length
    $('metadataExport').onclick=()=>{
      const link=document.createElement('a')
      link.href=URL.createObjectURL(new Blob([JSON.stringify(metadata,null,2)],{type:'application/json'}))
      link.download='Relay-metadata.json'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),30000)
    }
    const { active, recent } = deliveryHistory(rows, self)
    const summary = document.createElement('strong')
    summary.textContent = active.length + ' pending · ' + recent.length + ' recently delivered'
    $('deliveryLog').replaceChildren(
      summary,
      ...[...active, ...recent].map((r) => {
        const el = document.createElement('small')
        el.textContent = r.state + ' | ' + r.route + ' | ' + new Date(r.time).toLocaleString() + '\n' + r.name
        if (r.description) el.textContent += '\n' + r.description
        if (r.batch) el.textContent += '\nID ' + r.batch
        return el
      })
    )
  }
  const paused = new Set(),
    partials = new Map(),
    copies = new Set()
  let lastBeat = 0
  async function heartbeat(rows) {
    const own = rows.find((r) => r.appProperties.kind === 'inbox' && r.appProperties.device === self.id)
    if (!own || Date.now() - lastBeat < 90000) return
    const seen = Date.now()
    await request(api + '/' + own.id, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appProperties: { ...own.appProperties, seen: String(seen) } })
    })
    lastBeat = seen
  }
  async function receive(item, rows, progress, signal) {
    if (confirmedDelivery(item, rows, self)) return
    const p = item.appProperties
    const send = p.temporary === 'yes' ? await temporaryReader(item.id, signal) : item.client?.request || request
    const inbox = destinations.get(p.batch || item.id)
    if (!inbox) throw Error('Choose a download folder first.')
    const state = partials.get(item.id) || {}
    partials.set(item.id, state)
    await deliver(item, inbox, {
      hash: (file) => fileDigest(file, signal),
      device: p.target,
      signal,
      copy: copies.has(item.id),
      pending: state,
      ...driveDownload(item, api + '/' + item.id + '?alt=media', send, progress, signal),
      confirm: (file) => recordReceipt(file)
    })
    partials.delete(item.id)
    copies.delete(item.id)
  }
  async function recordReceipt(file, manual = false) {
    const p = file.appProperties
    const extra = p.part ? { part: p.part, batch: p.batch, total: p.total } : {}
    if (p.stage) extra.stage = p.stage
    for (const key of ['sourceMime','sourceMtime','bytes']) if (p[key]) extra[key]=p[key]
    if(copies.has(file.id))extra.keptBoth='yes'
    if (manual) extra.confirmation = 'manual'
    const receipt = await create(file.name, {
      kind: 'receipt',
      sender: p.sender,
      target: self.id,
      parcel: file.id,
      digest: p.digest,
      ...extra
    }, null, undefined, space, request, file.description)
    if (!receipt.id || receipt.appProperties?.parcel !== file.id) throw Error('Receipt not confirmed.')
  }
  async function check() {
    const rows = await records()
    render(rows)
    let warning = ''
    try {
      await heartbeat(rows)
    } catch {
      warning = ' Could not update last seen.'
    }
    const waiting = rows.filter((r) => isParcel(r.appProperties) && !expired(r) && intendedFor(r, rows, self))
    // Older Android versions marked unshared copies. Retry as the primary
    // account so granting access in Drive repairs them without a new login.
    for (const item of waiting.filter(r => r.appProperties.needsDrive === 'yes')) {
      const info = await request(api + '/' + item.id + '?fields=capabilities(canDownload)').catch(() => null)
      item.blocked = !info?.capabilities?.canDownload
    }
    const blocked = waiting.filter(r => r.blocked)
    if (blocked.length) {
      $('receiveExtra').open = true
      $('receiveHelp').textContent = blocked.length + ' waiting. Share the original file with ' + primaryEmail + ' from the sender and check again.'
    } else if (self.name) {
      $('receiveHelp').textContent = 'Select ' + self.name + ' (' + self.id.slice(0, 6) +
        ') on your phone. ' + waiting.length + ' waiting. Choose a download folder when prompted.'
    }
    $('downloadCount').textContent = waiting.length + ' waiting'
    const ids = new Set(waiting.map((r) => r.id))
    for (const id of partials.keys()) if (!ids.has(id)) partials.delete(id)
    $('downloads').replaceChildren()
    if (!waiting.length && !$('pendingNames').hidden) {
      status('Files are waiting. In Profile, select the receiving device name and save it.')
      return
    }
    const keys = new Set(waiting.map((item) => item.appProperties.batch || item.id))
    for (const set of [deferred, destinations, paused, denied])
      for (const key of set.keys()) if (!keys.has(key)) set.delete(key)
    if (!waiting.length) {
      status('Last check ' + new Date().toLocaleTimeString() + warning)
      return
    }
    const groups = new Map(),
      errors = []
    for (const item of waiting) {
      const key = item.appProperties.batch || item.id
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(item)
    }
    let delivered = 0
    const chosen = requestedBatch
    requestedBatch = null
    // With multiple incoming transfers, let the receiver choose which to open.
    const automatic = self.downloadFolder && await writable(self.downloadFolder)
    if (self.downloadFolder && !automatic) $('autoStatus').textContent = 'Choose the folder again to renew write access.'
    if (!automatic && groups.size > 1)
      for (const key of groups.keys()) if (key !== chosen) deferred.add(key)
    for (const [key, items] of groups) {
      if (destinations.has(key) && !await writable(destinations.get(key))) {
        destinations.delete(key)
        denied.add(key)
      }
      if (!destinations.has(key) && self.downloadFolder && !automatic) denied.add(key)
      if (denied.has(key) || destinations.has(key) || deferred.has(key) || paused.has(key)) continue
      if (items.some(item => item.blocked)) continue
      const sender = items[0].appProperties.phone ||
        registrations.find((r) => r.appProperties.device === items[0].appProperties.sender)?.name ||
        'another device'
      deferred.add(key)
      try {
        const folder = automatic ? self.downloadFolder : await offerDownload(sender, items)
        if (!folder) continue
        if (folder === 'manual') {
          for (const item of items) {
            await recordReceipt(item, true)
            delivered++
          }
          groups.delete(key)
          continue
        }
        await checkInbox({ handle: folder, label: folder.name })
        destinations.set(key, folder)
      } catch (e) {
        if (e.name !== 'AbortError') errors.push(e.message)
      }
    }
    const batches = Array.from(groups, ([key, items]) => {
      const view = card($('downloads'), 'Receiving · ' + items[0].name.split('/')[0], key, items[0].description)
      const controller = new AbortController()
      view.bar.max = items.length
      view.detail.textContent = 'Waiting · ' + fileCount(items.length)
      function controls() {
        view.actions.replaceChildren()
        if (items.some(item => item.blocked)) {
          view.detail.textContent = 'The sender needs to share this file with ' + primaryEmail + '.'
          button(view, 'Check access again', poll)
        } else if (denied.has(key)) {
          view.detail.textContent = accessHelp
          button(view, 'Choose another folder', () => changeDestination(key))
        } else if (!destinations.has(key)) {
          view.detail.textContent = fileCount(items.length) + ' waiting'
          button(view, 'Download files', () => openBatch(key))
        } else if (paused.has(key)) {
          view.detail.textContent = 'Paused on this device'
          button(view, 'Resume', () => {
            paused.delete(key)
            view.detail.textContent = 'Queued for next check'
            view.actions.replaceChildren()
            poll()
          })
        } else
          button(view, 'Pause', () => {
            paused.add(key)
            controller.abort()
            controls()
          })
      }
      controls()
      return { key, items, view, controller }
    })
    const results = await parallel(batches, async ({ key, items, view, controller }) => {
      const { signal } = controller
      let done = 0
      if (paused.has(key) || !destinations.has(key)) return
      const rate = byteRate()
      let transferred = 0, speed = ''
      const conflicts = []
      for (const item of items) {
        if (signal.aborted) return
        view.detail.textContent = item.name + ' · ' + done + ' / ' + items.length
        try {
          // Serialize matching names even if two approved roots refer to the same directory.
          const lock = 'relay-save-' + normalize(item.name.split('/').at(-1))
          await navigator.locks.request(lock, { signal }, () =>
            receive(
              item,
              rows,
              (bytes) => {
                view.bar.value = done + bytes / Number(item.size)
                speed = rate(transferred + bytes)
                view.detail.textContent = item.name + ' · ↓ ' + speed
              },
              signal
            )
          )
          transferred += Number(item.size)
          delivered++
          view.bar.value = ++done
        } catch (e) {
          if (signal.aborted) return
          if (e.conflict && item.appProperties.sync === 'yes' && !copies.has(item.id)) {
            copies.add(item.id)
            try {
              await receive(item,rows,()=>{},signal)
              delivered++
              view.bar.value=++done
              continue
            } catch (retryError) { e=retryError }
          }
          if (folderError(e)) {
            destinations.delete(key)
            denied.add(key)
            deferred.add(key)
            if (!errors.includes(accessHelp)) errors.push(accessHelp)
            break
          }
          if (e.conflict && !copies.has(item.id)) conflicts.push(item.id)
          errors.push(item.name + ' - ' + e.message)
          view.bar.value = done
        }
      }
      if (signal.aborted) return
      view.actions.replaceChildren()
      view.detail.textContent = done + ' / ' + items.length + ' delivered' + (speed ? ' · ↓ ' + speed : '')
      if (denied.has(key)) {
        view.detail.textContent = accessHelp
        button(view,'Choose another folder',()=>changeDestination(key))
        return
      }
      if (done === items.length) destinations.delete(key)
      else button(view, 'Retry', poll)
      if (conflicts.length)
        button(view, 'Keep both (' + conflicts.length + ')', () => {
          for (const id of conflicts) copies.add(id)
          poll()
        })
    })
    for (const result of results) if (result?.error) errors.push(result.error)
    if (denied.size) inboxCards(rows)
    if (delivered) {
      const current = await records()
      render(current)
    }
    const remaining = waiting.length - delivered
    $('downloadCount').textContent = remaining + ' waiting'
    status(
      (errors.length
        ? 'Still queued: ' + errors.join('\n')
        : remaining
          ? fileCount(remaining) + ' waiting. Open Activity to download.'
          : 'Delivered ' + fileCount(delivered) + '.') + warning
    )
  }
  function locked(fn) {
    if (!active() || !self) return
    return run(async () => {
      try {
        await navigator.locks.request('relay-sync', { ifAvailable: true }, async (lock) => {
          if (!lock) throw Error('Another tab is syncing.')
          await fn()
        })
      } catch (e) {
        status('Transfer paused. ' + e.message)
      }
    })
  }
  function poll() {
    if (navigator.onLine && (document.visibilityState === 'visible' || self?.downloadFolder) && self) locked(check)
  }
  $('refreshActivity').onclick = $('refreshDelivery').onclick = () => locked(check)
  function clearLocation() {
    uploadFolder = null
    $('uploadPath').textContent = 'No folder selected'
  }
  function selectedClient() {
    return extra && $('driveAccount').value === extra.id ? extra : null
  }
  let temporaryAvailable = false
  const useTemporary = () => temporaryAvailable && $('destination').value !== 'drive' &&
    $('source').value !== 'drive' && $('transferStorage').value === 'temporary'
  function showTarget() {
    const target = $('destination').value
    const direct = target === 'drive'
    $('descriptionField').hidden = direct
    $('temporaryChoice').hidden = !temporaryAvailable || direct
    $('storageChoice').hidden = useTemporary()
    $('temporaryInfo').hidden = !useTemporary()
    if (uploadFolder && uploadFolder.target !== target) clearLocation()
    $('sendOptions').hidden = !target
    if ($('source').value !== 'drive')
      $('accountLabel').textContent = direct ? 'Destination account' : '3. Storage Drive'
    $('storagePurpose').textContent = direct ? 'Destination folder' : 'Transfer folder'
    $('storageHint').textContent = direct
      ? 'These copies stay in the folder you choose.'
      : 'The receiver chooses where to download. Copies stay in Drive. Choose a private folder.' +
        (selectedClient() ? ' Relay will request file access for ' + primaryEmail + '. The receiver uses that account only.' : '')
    $('newTarget').hidden = target !== 'new'
    const device = registrations.find((r) => r.appProperties.device === target)
    $('presence').textContent = device ? presence(device.appProperties.seen) : ''
  }
  $('destination').onchange = showTarget
  $('transferStorage').onchange = showTarget
  $('driveAccount').onchange = () => {
    clearLocation()
    resetDriveFiles()
    showTarget()
  }
  const locationLabel = (folder) =>
    folder.path + (folder.shared ? ' · Shared' + (folder.owner ? ' · ' + folder.owner : '') : '')
  $('chooseSourceFolder').onclick = () =>
    run(async () => {
      const dir = await pickFolder('read')
      const selected = await folderFiles(dir)
      if (!selected.length) throw Error('This folder is empty. Add files before sending.')
      sourceFiles = selected
      $('sourceFolderPath').textContent =
        dir.name + ' · ' + fileCount(selected.length) + ' including subfolders'
      $('syncLabel').hidden = $('syncHelp').hidden = false
      $('clearSourceFolder').hidden = false
      $('sendFolder').value = ''
    })
  $('clearSourceFolder').onclick = () => {
    sourceFiles = []
    $('sourceFolderPath').textContent = ''
    $('syncLabel').hidden = $('syncHelp').hidden = true
    $('syncChanges').checked = false
    $('clearSourceFolder').hidden = true
  }
  $('sendFolder').onchange = () => {
    if ($('sendFolder').files.length) $('clearSourceFolder').onclick()
  }
  $('chooseUpload').onclick = () =>
    run(async () => {
      const target = $('destination').value,
        client = selectedClient()
      if (!target) throw Error('Choose a destination first.')
      const picked = await browseDrive(false, true, false, client)
      if (!picked || client !== selectedClient() || target !== $('destination').value) return
      uploadFolder = { ...picked, target, client }
      $('uploadPath').textContent = locationLabel(picked)
    })
  $('registerDevice').onclick = () =>
    locked(async () => {
      $('profileResult').textContent = ''
      const name = $('deviceName').value.trim()
      if (!name) throw Error('Enter a device name.')
      const rows = await records()
      const existing = rows.find(
        (r) => r.appProperties.kind === 'inbox' && r.appProperties.device === self.id
      )
      if (
        !address(
          name,
          rows.filter((r) => r !== existing),
          self.id
        ).startsWith('name:')
      )
        throw Error('Choose a unique device name.')
      if (
        self.name &&
        normalize(self.name) !== normalize(name) &&
        rows.some(
          (r) => isParcel(r.appProperties) && r.appProperties.target === 'name:' + normalize(self.name)
        )
      )
        throw Error('Receive files waiting under your current name first.')
      if (existing)
        await request(api + '/' + existing.id, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name })
        })
      else await create(name, { kind: 'inbox', device: self.id, seen: String(Date.now()) })
      const updated = { ...self, name, displayName: $('profileName').value.trim() || googleName }
      await store(account, updated)
      self = updated
      $('profileName').value = self.displayName
      display()
      $('profileResult').textContent = 'Profile saved on this device.'
      await check()
    })
  $('pendingNames').onchange = () => {
    $('deviceName').value = $('pendingNames').value
  }
  $('queueFiles').onclick = () =>
    locked(async () => {
      let target = $('destination').value
      if (!target) throw Error('Choose the receiving device first.')
      const registration = registrations.find((r) => r.appProperties.device === target)
      const direct = target === 'drive'
      const temporary = useTemporary()
      if (!temporary && (!uploadFolder?.id || uploadFolder.target !== target || uploadFolder.client !== selectedClient()))
        throw Error('Choose a ' + (direct ? 'destination' : 'transfer') + ' Drive folder for this send.')
      const location = temporary ? {} : uploadFolder
      if (!direct && target !== 'new' && !registration) throw Error('Choose the receiving device again.')
      const destinationName = $('newTarget').value
      const files = [
        ...$('sendFiles').files,
        ...$('sendFolder').files,
        ...sourceFiles.map((item) => item.file)
      ]
      if (!files.length) throw Error('Choose files or a folder.')
      if (temporary && files.some(f => !f.size)) throw Error('Use personal Drive for empty files.')
      if (files.some((f) => f.size > limit)) throw Error('Each file must be ' + limitLabel + ' or smaller.')
      const group = $('fileGroup').value.trim()
      if (group && /[\\/]/.test(group)) throw Error('Use a single folder name for selected files.')
      const firstManaged = files.length - sourceFiles.length
      const paths = files.map((f, i) =>
        destinationPath(
          '',
          sourceFiles[i - firstManaged]?.path || f.webkitRelativePath || (group ? group + '/' : '') + f.name
        )
      )
      if (new Set(paths.map(normalize)).size !== paths.length)
        throw Error('Two files share the same destination path.')
      if (target === 'new') {
        target = address(destinationName, registrations, self.id)
        if (!target.startsWith('name:'))
          throw Error('Device already registered. Tap Refresh and choose it from the list.')
      }
      const label =
        firstManaged === 0
          ? sourceFiles[0].path.split('/')[0]
          : files[0].webkitRelativePath?.split('/')[0] || group || files[0].name
      const route = registration?.name || destinationName
      if (!direct && location.client) {
        if (!primaryEmail) throw Error('Sign in again to confirm your primary email.')
        if (!await confirmShare(primaryEmail, files.length)) return
      }
      const sync = !direct && !$('syncLabel').hidden && $('syncChanges').checked
      let items = files.map((file,i) => ({file,name:paths[i],id:crypto.randomUUID()}))
      if (sync) {
        if (!registration || firstManaged) throw Error('Select a registered receiver and one whole folder for sync.')
        const known=folderHistory(await listRecords(space),self.id,target)
        const changed=[]
        for (const item of items) {
          status('Comparing '+item.name)
          item.digest=await fileDigest(item.file,new AbortController().signal)
          if (!known.get(item.name)?.has(item.digest)) changed.push(item)
        }
        if (!changed.length) return status('No new file versions to send.')
        items=changed
      }
      const bytes = items.reduce((sum, item) => sum + item.file.size, 0)
      if (temporary && bytes > limit)
        throw Error('Temporary storage holds up to ' + limitLabel + ' per account. Use personal Drive.')
      if (!temporary) await checkDriveSpace(location.client?.request || request, bytes)
      const job = queue.add({
        temporary,
        description: direct ? '' : $('transferDescription').value.trim().slice(0, 240),
        title:
          label +
          ' → ' +
          (direct ? location.path : route) +
          ' · ' +
          (temporary ? 'Relay temporary storage' : location.client?.email || $('profileEmail').value),
        account,
        email: primaryEmail,
        sender: self.id,
        drive: direct ? location : null,
        client: location.client,
        parent: location.id,
        properties: { kind: 'parcel', target, ...(sync ? {sync:'yes'} : {}), ...(temporary ? { temporary: 'yes' } : {}) },
        items
      })
      $('transferDescription').value = ''
      $('sendFiles').value = $('sendFolder').value = $('fileGroup').value = ''
      $('clearSourceFolder').onclick()
      clearLocation()
      showTarget()
      status(
        'Added ' +
          fileCount(items.length) +
          (direct ? '' : ' · ID ' + job.id) + '. Open Activity for progress.'
      )
    })
  function display() {
    $('accessResults').replaceChildren()
    const title = self.displayName || googleName
    $('profileTitle').textContent = title
    $('initials').textContent = title
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join('')
      .toUpperCase()
    $('myDevice').textContent = self.name || 'This device'
    $('senderName').textContent = $('downloadDevice').textContent = self.name
      ? 'This device - ' + self.name
      : 'This device'
    $('deviceName').value = self.name || ''
  }
  window.addEventListener('online', () => {
    deferred.clear()
    queue.reconnect()
    poll()
  })
  window.addEventListener('beforeunload', (event) => {
    if (pendingUploads()) {
      event.preventDefault()
      event.returnValue = true
    }
  })
  document.addEventListener('visibilitychange', poll)
  setInterval(poll, 60000)
  function showAutomatic() {
    $('autoStatus').textContent = self?.downloadFolder ? 'Saving to ' + self.downloadFolder.name : 'Ask before saving'
    $('disableAuto').hidden = !self?.downloadFolder
  }
  $('autoFolder').onclick = () => locked(async () => {
    const folder = await pickFolder('readwrite')
    await checkInbox({handle:folder,label:folder.name})
    await store(account, {...self,downloadFolder:folder})
    const previous = self.downloadFolder
    self.downloadFolder=folder
    for (const [key,dir] of destinations) if (dir === previous) destinations.delete(key)
    denied.clear()
    deferred.clear()
    showAutomatic()
    await check()
  })
  $('disableAuto').onclick = () => locked(async () => {
    delete self.downloadFolder
    await store(account,self)
    destinations.clear()
    showAutomatic()
  })
  const init = async (id, user = {}) => {
    paused.clear()
    denied.clear()
    destinations.clear()
    deferred.clear()
    if (account && account !== id) {
      partials.clear()
      copies.clear()
      lastBeat = 0
      for (const job of queue.jobs) queue.stop(job, true)
      queue.jobs.length = 0
      $('uploads').replaceChildren()
      $('downloads').replaceChildren()
    }
    self = null
    $('transferStorage').value = 'personal'
    requestedBatch = null
    $('transferDescription').value = ''
    $('waitingQueue').replaceChildren()
    account = id
    primaryEmail = user.emailAddress || ''
    extra = null
    clearLocation()
    $('driveAccount').replaceChildren(new Option(user.emailAddress || 'My Google Drive', 'primary'))
    $('disconnectDrive').hidden = true
    $('driveMessage').textContent = ''
    $('clearSourceFolder').onclick()
    $('profileResult').textContent = ''
    googleName = user.displayName || user.emailAddress?.split('@')[0] || 'Relay user'
    $('profileEmail').value = user.emailAddress || ''
    $('uploadPath').textContent = ''
    $('sendFiles').value = $('sendFolder').value = $('fileGroup').value = ''
    $('destination').replaceChildren()
    $('pendingNames').replaceChildren()
    $('pendingNames').hidden = true
    registrations = []
    $('newTarget').value = ''
    showTarget()
    $('deliveryLog').replaceChildren()
    $('outgoing').replaceChildren()
    status('')
    self = await store(id)
    showAutomatic()
    if (!self) {
      self = { id: crypto.randomUUID() }
      await store(id, self)
    }
    $('profileName').value = self.displayName || googleName
    if ('tempFolder' in self) {
      delete self.tempFolder
      await store(id, self)
    }
    display()
    render([])
    if(self.downloadFolder) setTimeout(poll,1500)
    poll()
  }
  init.identity = () => self
  init.enableTemporary = enabled => {
    temporaryAvailable = enabled
    showTarget()
  }
  init.selectedClient = selectedClient
  init.extraInUse = () =>
    queue.jobs.some((job) => job.client && !['Cancelled', 'Uploaded'].includes(job.state))
  init.attach = (client, select) => {
    const previous = $('driveAccount').value
    extra = client
    $('driveAccount').replaceChildren(new Option($('profileEmail').value || 'My Google Drive', 'primary'))
    if (client) {
      $('driveAccount').add(new Option(client.email, client.id))
      if (select || previous === client.id) $('driveAccount').value = client.id
    }
    $('disconnectDrive').hidden = !client
    if (previous !== $('driveAccount').value || uploadFolder?.client) {
      clearLocation()
      resetDriveFiles()
    }
    showTarget()
    if (client) {
      // Sign-in can finish inside run() or during the first primary scan.
      const refresh = () => {
        if (extra !== client || !self || document.visibilityState !== 'visible') return
        if (active()) poll()
        else setTimeout(refresh, 500)
      }
      refresh()
    }
  }
  init.refresh = async () => render(await records())
  init.roots = () => [...new Set([...destinations.values(),self?.downloadFolder].filter(Boolean))].map(handle => ({handle,label:handle.name}))
  return init
}
