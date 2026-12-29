import { transfers, deliver } from './transfer.mjs'
import { byteRate, fileDigest, driveDownload, limit } from './queue.mjs'
import { api, folder, json, driveRequest, driveFilesApi, pickerFields } from './drive.mjs'
import { mobileFolders } from './mobile.mjs'
import { canCreateIn, newDriveFolder } from './folders.mjs'
import { parallel, independent, separateInbox } from './jobs.mjs'
import { plan, bridgeSettings } from './plan.mjs'
const $ = (id) => document.getElementById(id),
  say = (s) => ($('status').textContent = s)
// Allow the Windows launcher to find this app window without touching browser tabs.
if (/^#Relay-[a-f0-9]{32}$/.test(location.hash)) {
  const originalTitle = document.title
  document.title = location.hash.slice(1)
  setTimeout(() => { document.title = originalTitle }, 3500)
}
let account,
  token,
  phone,
  drive,
  mode = 0,
  busy = false
const db = await new Promise((resolve, reject) => {
  const r = indexedDB.open('relay', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('pairs')
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
})
const savedPairs = (value) => storage([account.permissionId], value)
function storage(key, value) {
  return new Promise((resolve, reject) => {
    const writing = value !== undefined
    const tx = db.transaction('pairs', writing ? 'readwrite' : 'readonly'),
      s = tx.objectStore('pairs')
    const r = writing ? s.put(value, key) : s.get(key)
    tx.oncomplete = () => resolve(r.result)
    tx.onabort = () => reject(tx.error)
  })
}
async function run(fn) {
  if (busy) return
  busy = true
  const controls = document.querySelectorAll(
    'main button:enabled:not(.transferControl):not([data-page]),main input:enabled:not(.live),main select:enabled:not(.live)'
  )
  controls.forEach((b) => (b.disabled = true))
  try {
    await fn()
  } catch (e) {
    say(e.name === 'AbortError' ? 'Cancelled.' : 'Stopped. ' + e.message)
  } finally {
    busy = false
    controls.forEach((b) => (b.disabled = false))
  }
}
function ask(title, content, label, cancel = 'Cancel') {
  $('cancel').textContent = cancel
  $('heading').textContent = title
  $('body').replaceChildren(content)
  $('confirm').textContent = label || ''
  $('confirm').hidden = !label
  $('modal').returnValue = ''
  return new Promise((resolve) => {
    $('modal').onclose = () => resolve($('modal').returnValue === 'yes')
    $('cancel').onclick = () => $('modal').close()
    $('confirm').onclick = () => $('modal').close('yes')
    $('modal').showModal()
  })
}
let persistent = false,
  expires = 0
async function googleUser(access) {
  const response = await fetch(
    'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress,displayName)',
    { cache: 'no-store', headers: { Authorization: 'Bearer ' + access } }
  )
  if (!response.ok) throw Error('Cannot read the Google account. Check Drive API access.')
  const { user } = await response.json()
  if (!user?.permissionId) throw Error('Could not identify the Drive account.')
  return user
}
async function identify(access) {
  const user = await googleUser(access)
  if (account && account.permissionId !== user.permissionId) {
    token = null
    location.reload()
    throw Error('Account changed. Choose your folders again.')
  }
  account = user
  token = access
}
async function showWorkspace() {
  $('accessResults').replaceChildren()
  driveFiles = []
  $('downloadFiles').hidden = true
  $('fileSelection').textContent = 'Choose files from one Drive folder. Existing local files stay untouched.'
  $('driveProgress').textContent = ''
  $('invites').replaceChildren()
  $('source').value = ''
  $('source').onchange()
  runs = (await storage(['runs', account.permissionId])) || []
  page('home')
  resetEditor()
  jobs = (await savedPairs()) || []
  renderJobs()
  $('account').textContent = account.emailAddress || account.displayName || 'Google Drive'
  $('notice').textContent = ''

  $('welcome').hidden = true
  $('workspace').hidden = false
  await initDelivery(account.permissionId, account)
  if(persistent)showSessions()
  $('connectDrive').hidden = !persistent
  if (persistent) await attachDrive(false)
  $('manageLocal').hidden = !(await localFolders.legacyRoot().catch(() => null))
  say(localFolders.available() ? '' : unsupported)
}
async function renew() {
  const response = await fetch('/auth/token', { method: 'POST', cache: 'no-store' })
  if (response.status === 401) {
    token = null
    $('workspace').hidden = true
    $('welcome').hidden = false
    return false
  }
  if (!response.ok) throw Error('Could not refresh Google access. Check your connection.')
  const data = await response.json()
  await identify(data.token)
  expires = Date.now() + 1000 * (data.seconds - 90)
  return true
}
$('switch').onclick = () => {
  $('signin').requestSubmit()
}
$('login').onclick = () =>
  run(async () => {
    if (persistent) {
      const response = await fetch('/auth/logout', { method: 'POST' })
      if (!response.ok) throw Error('Sign-out failed. Try again online.')
    }
    location.replace('/')
  })
async function initialize() {
  const driveResult = new URLSearchParams(location.search).get('drive')
  if (['connected', 'failed'].includes(driveResult)) {
    history.replaceState(null, '', '/')
    $('start').hidden = true
    $('notice').textContent =
      driveResult === 'connected'
        ? 'Drive connected. Return to your Relay tab.'
        : 'Drive sign-in failed. Return to Relay and check account access.'
    driveEvents?.postMessage(driveResult)
    if (driveEvents) setTimeout(() => window.close(), 500)
    return
  }
  const failed = new URLSearchParams(location.search).get('login') === 'failed'
  history.replaceState(null, '', location.pathname)
  const notice = (message) => ($('notice').textContent = message)
  const start = $('start')
  const config = await fetch('/auth/config', { cache: 'no-store' })
  persistent =
    config.ok &&
    config.headers.get('content-type')?.includes('application/json') &&
    (await config.json()).configured
  start.disabled = false
  if (persistent) {
    fetch('/auth/storage-status', { cache: 'no-store' }).then(r => r.json())
      .then(data => initDelivery.enableTemporary(data.enabled === true)).catch(() => {})
    start.textContent = 'Sign in with Google'
    notice(
      failed
        ? 'Sign-in did not finish. Check Google account access and allow both Drive permissions.'
        : 'Use the same Google account on each device.'
    )
    if (!failed && (await renew())) await showWorkspace()
    return
  }
  if (config.ok || !['localhost', '127.0.0.1'].includes(location.hostname)) {
    start.disabled = true
    start.textContent = 'Sign in with Google'
    notice(
      ['localhost', '127.0.0.1'].includes(location.hostname)
        ? 'Local Worker setup is incomplete. Check .dev.vars and restart npm run dev.'
        : 'Google sign-in is being set up. Please check back later.'
    )
    return
  }
  $('setup').hidden = false
  $('origin').textContent = location.origin
  $('redirect').textContent = location.origin + '/auth/callback'
  const validClient = (id) => /^\d+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(id)
  const saved = localStorage.client || ''
  $('client').value = saved
  $('setup').open = !validClient(saved)
  start.disabled = !validClient(saved)
  $('save').onclick = () => {
    const id = $('client').value.trim()
    if (!validClient(id))
      return notice('Enter the complete Web client ID including the numeric project prefix.')
    localStorage.client = id
    location.reload()
  }
  start.textContent = 'Sign in with Google'
  notice(
    start.disabled
      ? 'Local sign-in needs a complete Google Web client ID including its numeric project prefix.'
      : 'Temporary local sign-in. If Google reports invalid_client, check the saved Web client ID below.'
  )
  const script = document.createElement('script')
  script.src = 'https://accounts.google.com/gsi/client'
  document.head.append(script)
  $('signin').onsubmit = (e) => {
    e.preventDefault()
    if (!localStorage.client) {
      $('setup').open = true
      $('client').focus()
      return
    }
    if (!window.google?.accounts)
      return notice('Google sign-in unavailable. Check your connection and reload.')
    google.accounts.oauth2
      .initTokenClient({
        client_id: localStorage.client,
        scope: 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/drive.appdata',
        prompt: 'select_account',
        callback: async (r) => {
          if (!r.access_token) return ($('workspace').hidden ? notice : say)('Google sign-in failed.')
          account = token = drive = phone = null
          $('local').textContent = $('remote').textContent = 'Choose a folder'
          $('cloud').textContent = 'Browse'
          try {
            await identify(r.access_token)
            await showWorkspace()
          } catch (e) {
            $('workspace').hidden = true
            $('welcome').hidden = false
            notice(e.message)
          }
        }
      })
      .requestAccessToken()
  }
}
const unsupported =
  'Use Send to download through Google Drive. Folder pairs require a browser with device folder access.'
const localFolders = mobileFolders(ask, () => account.permissionId)
$('chooseSourceFolder').hidden = !localFolders.available()
$('manageLocal').onclick = () => run(localFolders.manage)
$('sendFolderLabel').hidden = !('webkitdirectory' in $('sendFolder'))
$('pick').onclick = () =>
  run(async () => {
    phone = await localFolders.pick(mode === 1 ? 'readwrite' : 'read')
    $('local').textContent = phone.name
    say('')
  })
$('pick').hidden = !localFolders.available()
if (!localFolders.available()) $('storageHelp').textContent = unsupported
const buttons = [...document.querySelectorAll('nav button')]
buttons.forEach(
  (b, i) =>
    (b.onclick = () => {
      mode = i
      buttons.forEach((x) => x.setAttribute('aria-pressed', x === b))
      $('peer').value = i === 1 || editing ? 'drive' : ''
      updateReceivers()
    })
)
let refreshing
async function request(url, options = {}, binary = false) {
  if (
    persistent &&
    Date.now() >= expires &&
    !(await (refreshing ??= renew().finally(() => {
      refreshing = null
    })))
  )
    throw Error('Sign in again.')
  if (!token) throw Error('Connect Google first.')
  return driveRequest(token, url, options, binary, () => {
    expires = 0
  })
}
const { list, driveParent, scan, apply } = driveFilesApi(request)
let driveFiles = []
$('source').onchange = () => {
  const direct = $('source').value === 'drive'
  $('destination').value = ''
  $('destination').onchange?.()
  $('downloadTarget').value = ''
  $('driveSourceControls').hidden = !direct
  $('sendLocal').hidden = $('source').value !== 'local'
  $('sendDrive').hidden = true
  resetDriveFiles()
  $(direct ? 'sendDrive' : 'storageChoice').prepend($('accountPicker'))
}
$('downloadTarget').onchange = () => {
  $('sendDrive').hidden = !$('downloadTarget').value
  $('accountLabel').textContent = '3. Source Drive'
}
async function browseDrive(files = false, allowRoot = false, readOnly = false, client = null) {
  const send = client?.request || request
  const roots = [
    { id: 'root', name: 'My Drive' },
    { id: null, name: 'Shared with me' },
    { id: null, name: 'Starred', starred: true }
  ]
  const stack = [roots[0]]
  let feedback = ''
  while (true) {
    const here = stack.at(-1),
      box = document.createElement('div')
    const path = stack.map((x) => x.name).join(' / ')
    let next
    box.className = 'drivePicker'
    say('Loading folders…')
    function add(tag, text, host = box) {
      const el = document.createElement(tag)
      el.textContent = text
      host.append(el)
      return el
    }
    function go(item) {
      next = item
      $('modal').close()
    }
    const tabs = add('div', '')
    tabs.className = 'driveTabs'
    for (const root of roots) {
      const tab = add('button', root.name, tabs)
      tab.setAttribute('aria-pressed', stack[0] === root)
      tab.onclick = () => go(root)
    }
    add('small', client?.email || account.emailAddress || account.displayName || 'Google Drive')
    if (stack.length > 1) add('button', '↑ Parent folder').onclick = () => go('up')
    if (here.starred) add('small', 'Open a starred folder to select it or create a subfolder.')
    else if (!here.id) add('small', 'Open a shared folder. Ask the owner for Editor access to upload files.')
    else if (here.shared || stack[0] === roots[1])
      add('small', 'Shared folder. People with access may see files you put here.')
    const writable = canCreateIn(here)
    if (here.id && !writable) add('small', 'Read only. You cannot add files here.')
    const entries = await list(here.id, !files, true, here.starred, send)
    if (!files && writable) {
      const create = add('details', '')
      add('summary', 'New folder', create)
      const input = add('input', '', create)
      input.placeholder = 'Folder name'
      input.setAttribute('aria-label', 'New Drive folder name')
      const save = add('button', 'Create and open', create)
      const error = add('small', '', create)
      save.onclick = () => {
        try {
          go({ create: newDriveFolder(here, input.value, entries) })
        } catch (e) {
          error.textContent = e.message
          input.focus()
        }
      }
      input.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          save.click()
        }
      }
    }
    if (feedback) {
      add('small', feedback)
      feedback = ''
    }
    const selected = new Set()
    const grid = add('div', '')
    grid.className = 'folderGrid'
    let visible = 0
    for (const f of entries) {
      if (f.appProperties?.relayPair || f.appProperties?.kind === 'stage') continue
      visible++
      if (f.mimeType === folder) {
        const owner = f.owners?.[0]
        const by = owner?.emailAddress || owner?.displayName
        add('button', f.name + (!here.id && by ? ' · ' + by : '') + '  ›', grid).onclick = () => go(f)
        continue
      }
      if (!files) continue
      const label = add('label', ''),
        check = add('input', '', label)
      label.className = 'fileOption'
      check.type = 'checkbox'
      check.disabled = f.capabilities?.canDownload === false || !f.sha256Checksum || Number(f.size) > limit
      check.onchange = () => (check.checked ? selected.add(f) : selected.delete(f))
      label.append(f.name + (check.disabled ? ' (unavailable)' : ''))
    }
    if (!visible) add('small', files ? 'No files here.' : 'No subfolders here.')
    say('')
    const selectable = here.id && (stack.length > 1 || allowRoot) && (writable || readOnly)
    if (await ask(path, box, files ? 'Select files' : selectable ? 'Use this folder' : null)) {
      if (files) return [...selected]
      return {
        id: here.id,
        name: here.name,
        path,
        shared: !!here.shared || stack[0] === roots[1],
        owner: here.owners?.[0]?.emailAddress
      }
    }
    if (!next) return
    if (next.create) {
      say('Creating folder…')
      try {
        const created = await send(api + '?fields=' + pickerFields, { method: 'POST', ...json(next.create) })
        if (!created?.id) throw Error('No folder ID returned. Refresh before retrying.')
        stack.push(created)
      } catch (e) {
        feedback = 'Could not confirm creation. ' + e.message
      }
    } else if (roots.includes(next)) stack.splice(0, stack.length, next)
    else if (next === 'up') stack.pop()
    else stack.push(next)
  }
}
$('selectDriveFiles').onclick = () =>
  run(async () => {
    const client = initDelivery.selectedClient()
    const chosen = await browseDrive(true, false, false, client)
    if (!chosen || client !== initDelivery.selectedClient()) return
    driveFiles = chosen.map((f) => ({ ...f, client }))
    $('fileSelection').textContent = chosen.length
      ? chosen.map((f) => f.name).join(', ')
      : 'No files selected.'
    $('downloadFiles').hidden = !chosen.length
  })
$('downloadFiles').onclick = () =>
  run(async () => {
    let dir
    if (localFolders.available()) {
      try {
        dir = await localFolders.pick()
      } catch (e) {
        if (e.name === 'AbortError') return
      }
    }
    if (!dir) dir = await localFolders.downloads(driveFiles)
    if (!dir) return
    page('activity')
    await navigator.locks.request('relay-sync', async () => {
      const progress = $('driveProgress'),
        failed = []
      const signal = new AbortController().signal
      for (const [index, f] of driveFiles.entries()) {
        const rate = byteRate()
        const label = index + 1 + ' / ' + driveFiles.length + ' · ' + f.name
        progress.textContent = label
        try {
          if (/[\\/]/.test(f.name)) throw Error('Rename the file in Drive first.')
          await deliver(
            {
              ...f,
              appProperties: {
                kind: 'parcel',
                target: 'local',
                protocol: 'relay-transfer-1',
                digest: f.sha256Checksum
              }
            },
            dir,
            {
              device: 'local',
              hash: fileDigest,
              confirm: async () => {},
              pending: f,
              ...driveDownload(
                f,
                api + '/' + f.id + '?alt=media',
                f.client?.request || request,
                (bytes) => {
                  progress.textContent = label + ' - ' + Math.round((bytes * 100) / Number(f.size)) + '% · ↓ ' + rate(bytes)
                },
                signal
              )
            }
          )
        } catch (e) {
          failed.push(
            f.name +
              ' — ' +
              (e.conflict ? 'A different local file exists. Choose another folder.' : e.message)
          )
        }
      }
      progress.textContent =
        driveFiles.length - failed.length + ' saved to ' + dir.name + '. ' + failed.join(' / ')
      if (!failed.length) resetDriveFiles()
      say(progress.textContent)
    })
  })
$('cloud').onclick = () =>
  run(async () => {
    const picked = await browseDrive(false, false, mode === 1)
    if (picked) {
      drive = picked
      $('cloud').textContent = 'Change'
      $('remote').textContent = picked.path
    }
  })
let jobs = [],
  editing = null,
  bridgeParent,
  step = 0,
  runs = []
const steps = [...document.querySelectorAll('[data-step]')]
function showStep(n) {
  step = n
  steps.forEach((part, i) => (part.hidden = i !== n))
  $('stepLabel').textContent = 'Step ' + (n + 1) + ' of ' + steps.length
  $('steps').value = n + 1
  $('backStep').hidden = !n
  $('nextStep').hidden = n === 5
  $('saveJob').hidden = n !== 5
  $('preview').hidden = n !== 5 || $('peer').value !== 'drive'
  if (n === 1) updateReceivers()
  if (n === 2) $('leftName').textContent = localName()
  $('localTitle').textContent = mode === 1 ? 'Receiver folder' : 'Sender folder'
  $('driveTitle').textContent =
    mode === 1
      ? 'Source Drive folder'
      : $('peer').value === 'drive'
        ? 'Destination Drive folder'
        : 'Transfer Drive folder'
  if (n === 5) {
    const right =
      $('peer').value === 'drive'
        ? $('remote').textContent
        : deviceLabel($('peer').value) + ' via ' + $('bridgePath').textContent
    $('review').replaceChildren()
    const local = $('local').textContent
    const rows = [
      ['Sender', mode === 1 ? 'Google Drive' : localName(), 0],
      [
        'Receiver',
        mode === 1
          ? localName()
          : $('peer').value === 'drive'
            ? 'Google Drive'
            : deviceLabel($('peer').value),
        1
      ],
      ['Device folder', local, 2],
      ['Google Drive', right, 3],
      ['Preview', $('interval').selectedOptions[0].text, 4]
    ]
    for (const [key, value, index] of rows) {
      const button = document.createElement('button')
      button.textContent = key + ' · ' + value
      button.onclick = () => showStep(index)
      $('review').append(button)
    }
    if (!$('name').value.trim())
      $('name').value = (
        phone.name +
        ' ' +
        directions[mode] +
        ' ' +
        ($('peer').value === 'drive' ? drive.name : deviceLabel($('peer').value))
      ).slice(0, 70)
  }
  if ($('connectionEditor').open) $('connectionEditor').scrollIntoView({ block: 'start' })
}
$('nextStep').onclick = () => {
  if (step === 0 && mode !== 0 && mode !== 1) return say('Choose the sender first.')
  if (step === 1 && !$('peer').value) return say('Choose the receiver first.')
  if (step === 2 && !phone) return say('Choose the device folder first.')
  if (step === 3 && ($('peer').value === 'drive' ? !drive : !bridgeParent))
    return say('Choose a Drive folder first.')
  say('')
  showStep(step + 1)
}
$('backStep').onclick = () => {
  say('')
  showStep(step - 1)
}
function openPair(job) {
  page('connections')
  resetEditor(job)
  $('connectionEditor').open = true
  $('connectionEditor').scrollIntoView({ block: 'start' })
}
for (const b of document.querySelectorAll('.createPair')) b.onclick = () => openPair()
$('historyLink').onclick = () => page('activity')
$('syncAll').onclick = () => {
  if (!jobs.length) return openPair()
  page('connections')
  start([...jobs])
}
function dashboard() {
  const date = (t) =>
    new Date(t).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    })
  $('pairCount').textContent = String(jobs.length)
  $('network').textContent = navigator.onLine ? 'Online' : 'Offline'
  $('lastRun').textContent = runs.length ? date(runs[0].at) : 'No sync yet'
  const next = Math.min(...jobs.filter((j) => j.interval).map((j) => j.next))
  $('nextRun').textContent = Number.isFinite(next) ? date(next) : 'Manual'
  $('runs').replaceChildren()
  if (!runs.length) $('runs').textContent = 'Completed syncs will appear here.'
  for (const r of runs.slice(0, 30)) {
    const row = document.createElement('p')
    row.textContent = r.title + ' · ' + r.count + ' changes · ' + date(r.at)
    $('runs').append(row)
  }
  const counts = new Map()
  for (const run of runs) {
    const key = new Date(run.at).toDateString()
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = new Date()
    day.setDate(day.getDate() + i - 6)
    return { day, count: counts.get(day.toDateString()) || 0 }
  })
  const max = Math.max(1, ...days.map((d) => d.count))
  $('chart').replaceChildren()
  for (const { day, count } of days) {
    const col = document.createElement('div'),
      bar = document.createElement('i')
    bar.style.height = 3 + (count * 85) / max + 'px'
    col.append(String(count), bar, day.toLocaleDateString(undefined, { weekday: 'short' }))
    $('chart').append(col)
  }
  const total = days.reduce((n, d) => n + d.count, 0)
  $('weekTotal').textContent = total + ' completed sync' + (total === 1 ? '' : 's') + ' · Last 7 days'
}
function scheduled() {
  if (
    !token ||
    busy ||
    $('workspace').hidden ||
    document.hidden ||
    !navigator.onLine ||
    $('connectionEditor').open
  )
    return
  const due = jobs.find((j) => j.interval && j.next <= Date.now())
  if (!due) return
  run(() =>
    navigator.locks.request('relay-sync', { ifAvailable: true }, async (lock) => {
      if (!lock) return
      await saving
      if (!jobs.includes(due)) return
      due.next = Date.now() + due.interval * 60000
      await savedPairs(jobs)
      dashboard()
      await batch([due])
    })
  )
}
setInterval(scheduled, 30000)
window.addEventListener('online', () => {
  dashboard()
  scheduled()
})
window.addEventListener('offline', dashboard)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) dashboard()
  scheduled()
})
$('chooseBridge').onclick = () =>
  run(async () => {
    const picked = await browseDrive()
    if (picked) {
      bridgeParent = picked
      $('bridgePath').textContent = picked.path
    }
  })
$('resetBridge').onclick = () => {
  bridgeParent = { id: 'root' }
  $('bridgePath').textContent = 'My Drive'
}
const outputs = new Map()
const directions = ['\u2192', '\u2190', '\u21c4']
const devices = new Map()
const deviceLabel = (id) => devices.get(id) || 'Device ' + id.slice(0, 6)
const localName = () => initDelivery.identity()?.name || 'This device'
const describe = (j) =>
  j.link
    ? deviceLabel(j.link.left) +
      ' ' +
      directions[j.mode] +
      ' ' +
      deviceLabel(j.link.right) +
      ' · Local folder: ' +
      j.phone.name
    : localName() + ' / ' + j.phone.name + ' ' + directions[j.mode] + ' ' + j.path
$('profileLink').onclick = () => page('devices')
let sessionView=0
async function showSessions(id) {
  const seq=++sessionView
  const rows=$('sessionRows')
  const me=initDelivery.identity()
  rows.textContent='Checking sessions…'
  if(!persistent || !me) {
    rows.textContent='Sign in to hosted Relay to manage sessions.'
    return
  }
  try {
    const response=await fetch('/auth/'+(id?'revoke-session':'sessions'),{
      method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id,label:(me.name || 'Browser')+' · '+me.id.slice(0,6)})
    })
    if(seq!==sessionView)return
    if(response.status===401){
      rows.textContent='Session ended. Sign in again to start a new session.'
      return
    }
    if(!response.ok)throw Error()
    const data=await response.json()
    if(seq!==sessionView)return
    rows.replaceChildren(...data.sessions.map(s=>{
      const card=document.createElement('article')
      const heading=document.createElement('strong')
      heading.textContent=s.label+(s.current?' · This session':'')
      const seen=document.createElement('small')
      seen.textContent='Signed in '+new Date(s.created).toLocaleString()+' · Last active '+new Date(s.seen).toLocaleString()
      card.append(heading,seen)
      if(!s.current){
        const remove=document.createElement('button')
        remove.textContent='Remove session'
        remove.onclick=()=>{
          if(window.confirm('Sign out '+s.label+' from Relay? That device will need to sign in again.'))showSessions(s.id)
        }
        card.append(remove)
      }
      return card
    }))
  }catch{if(seq===sessionView)rows.textContent='Sessions unavailable. Refresh to try again.'}
}
$('refreshSessions').onclick=()=>showSessions()
$('restartSession').onclick=()=>$('login').click()
function page(name) {
  if(name==='devices')showSessions()
  if (name === 'home' || name === 'activity') dashboard()
  for (const button of document.querySelectorAll('[data-page]')) {
    const current = button.dataset.page === name
    button.setAttribute('aria-pressed', current)
    $(button.dataset.page).hidden = !current
  }
  $('deliveryStatus').hidden = name === 'connections' || name === 'home'
  if (name === 'activity') $('activity').prepend($('deliveryStatus'))
  else $('delivery').append($('deliveryStatus'))
  $('namePrompt').hidden = name === 'devices' || !!initDelivery.identity()?.name
}
$('nameThis').onclick = () => {
  page('devices')
  $('deviceName').focus()
}
for (const b of document.querySelectorAll('[data-page]'))
  b.onclick = () => {
    page(b.dataset.page)
    if (b.dataset.page === 'connections') run(refreshLinks)
    document.scrollingElement?.scrollTo(0, 0)
  }
function onDevices(self, others) {
  $('namePrompt').hidden = !$('devices').hidden || !!self.name
  devices.clear()
  devices.set(self.id, self.name || 'This device')
  const value = $('peer').value
  $('peer').replaceChildren(new Option('Choose receiver', ''), new Option('Google Drive', 'drive'))
  for (const row of others) {
    const id = row.appProperties.device
    devices.set(id, row.name)
    $('peer').add(new Option(row.name + ' · ' + id.slice(0, 6), id))
  }
  if (value && value !== 'drive' && !devices.has(value))
    $('peer').add(new Option('Unavailable device', value))
  $('peer').value = value
  updateReceivers()
  $('leftName').textContent = self.name || 'This device'
  for (const job of jobs) if ($('route-' + job.id)) $('route-' + job.id).textContent = describe(job)
}
function updateReceivers() {
  const target = $('peer')
  target.options[1].text = mode === 1 ? localName() : 'Google Drive'
  for (const option of target.options) option.hidden = mode === 1 && option.value !== 'drive'
  if (mode === 1) target.value = 'drive'
  changePeer()
}
function changePeer() {
  const paired = $('peer').value !== 'drive'
  $('driveRow').hidden = paired
  $('bridgeHint').hidden = !paired
  $('bridgeLocation').hidden = !paired
  $('rightInfo').textContent = !$('peer').value
    ? ''
    : mode === 1
      ? 'Choose a local download folder next.'
      : paired
        ? 'Approve the other folder on ' + deviceLabel($('peer').value) + '.'
        : account?.emailAddress || 'Main Drive'
  $('preview').hidden = paired || step !== 5
}
$('peer').onchange = changePeer
function resetEditor(job) {
  bridgeParent = null
  $('bridgePath').textContent = 'Choose where to keep the sync folder'
  editing = job?.id
  phone = job?.phone
  drive = job?.drive
  $('local').textContent = job?.localLabel || phone?.name || 'Choose a folder'
  $('remote').textContent = job?.path || 'Choose a folder'
  $('cloud').textContent = job ? 'Change' : 'Browse'
  $('name').value = job?.title || ''
  $('formTitle').textContent = job ? 'Edit folder pair' : 'Create folder pair'
  $('saveJob').textContent = job ? 'Update' : 'Save connection'
  $('interval').value = String(job?.interval || 0)
  $('peer').value = 'drive'
  $('peer').disabled = !!job
  mode = job?.mode ?? null
  buttons.forEach((b, i) => b.setAttribute('aria-pressed', i === mode))
  if (!job) $('peer').value = ''
  updateReceivers()
  showStep(0)
}
function draft() {
  if (![0, 1].includes(mode) || !phone || !drive || $('peer').value !== 'drive')
    throw Error('Choose both folders.')
  return {
    phone,
    drive,
    mode,
    deletes: false,
    title: $('name').value.trim() || phone.name,
    path: $('remote').textContent,
    id: editing || crypto.randomUUID()
  }
}
async function storeJobs(next) {
  await savedPairs(next)
  jobs = next
  resetEditor()
  renderJobs()
  $('connectionEditor').open = false
}
$('reset').onclick = () => {
  resetEditor()
  $('connectionEditor').open = false
  say('')
}
$('fromDrive').onclick = () => {
  page('connections')
  resetEditor()
  buttons[1].onclick()
  showStep(1)
  $('connectionEditor').open = true
  $('connectionEditor').scrollIntoView({ block: 'center' })
  say('Choose a local folder and a Drive folder. Preview once copies files without saving a connection.')
}
const linkFields = 'id,name,mimeType,trashed,appProperties'
function linked(row, handle) {
  const props = row.appProperties
  const settings = bridgeSettings(props, initDelivery.identity().id)
  return {
    id: row.id,
    title: row.name.replace(/^Relay · /, ''),
    drive: { id: row.id },
    phone: handle,
    path: row.name,
    link: props,
    mode: settings.direction,
    deletes: false
  }
}
async function refreshLinks() {
  await initDelivery.refresh()
  const self = initDelivery.identity()
  const rows = []
  let pageToken = ''
  do {
    const params = new URLSearchParams({
      q:
        "trashed=false and mimeType='" + folder + "' and appProperties has { key='relayPair' and value='1' }",
      pageToken,
      spaces: 'drive',
      fields: 'nextPageToken,files(' + linkFields + ')'
    })
    const data = await request(api + '?' + params)
    rows.push(
      ...data.files.filter((row) => [row.appProperties.left, row.appProperties.right].includes(self.id))
    )
    pageToken = data.nextPageToken
  } while (pageToken)
  const links = new Map(rows.map((row) => [row.id, row]))
  jobs = jobs.map((j) => (j.link && links.has(j.id) ? { ...j, ...linked(links.get(j.id), j.phone) } : j))
  renderJobs()
  $('invites').replaceChildren()
  for (const row of rows) {
    if (jobs.some((j) => j.id === row.id)) continue
    const invite = document.createElement('article'),
      b = document.createElement('button')
    const p = row.appProperties
    invite.textContent =
      row.name +
      ' · ' +
      deviceLabel(p.left) +
      ' ' +
      directions[Number(p.flow)] +
      ' ' +
      deviceLabel(p.right) +
      ' '
    b.textContent = 'Connect local folder'
    b.onclick = () =>
      run(async () => {
        const handle = await localFolders.pick()
        const job = linked(row, handle)
        await separateInbox([job], initDelivery.roots())
        await storeJobs([...jobs, job])
        invite.remove()
        say('Connected. Preview this connection before syncing.')
      })
    invite.append(b)
    $('invites').append(invite)
  }
}
$('reloadLinks').onclick = () => run(refreshLinks)
$('saveJob').onclick = () =>
  run(async () => {
    const peer = $('peer').value
    let job
    if (peer === 'drive') job = draft()
    else {
      const self = initDelivery.identity()
      if (!self.name) throw Error('Save a device name under Profile first.')
      if (!phone || !devices.has(peer) || peer === self.id)
        throw Error('Choose your folder and another registered device.')
      if (!bridgeParent) throw Error('Choose a sync parent or select Use My Drive first.')
      const title = $('name').value.trim() || phone.name
      await separateInbox([{ phone, title }], initDelivery.roots())
      const props = {
        relayPair: '1',
        left: self.id,
        right: peer,
        flow: String(mode),
        erase: 'no',
        revision: crypto.randomUUID()
      }
      const row = await request(api + '?fields=' + linkFields, {
        method: 'POST',
        ...json({
          name: 'Relay · ' + title,
          mimeType: folder,
          parents: [bridgeParent.id],
          appProperties: props
        })
      })
      job = linked(row, phone)
    }
    await separateInbox([job], initDelivery.roots())
    job.localLabel = $('local').textContent
    job.interval = Number($('interval').value)
    job.next = job.interval ? Date.now() + job.interval * 60000 : 0
    await storeJobs(editing ? jobs.map((j) => (j.id === editing ? job : j)) : [...jobs, job])
    say(
      job.link
        ? 'Saved. On ' +
            deviceLabel(peer) +
            ', open Pairs and choose its folder. Sync the sending side first.'
        : 'Saved ' + job.title + '.'
    )
  })
let saving = Promise.resolve()
function settingsControls(card, job) {
  const selector = document.createElement('select')
  selector.className = 'live'
  selector.setAttribute('aria-label', job.title + ' direction')
  const left = job.link ? deviceLabel(job.link.left) : localName()
  const right = job.link ? deviceLabel(job.link.right) : 'Google Drive'
  ;[left + ' → ' + right, left + ' ← ' + right].forEach((name, i) =>
    selector.add(new Option(name, String(i)))
  )
  selector.value = String(job.mode)
  if (job.mode === 2) {
    const prompt = new Option('Choose direction', '', true, true)
    prompt.disabled = true
    selector.add(prompt, 0)
  }
  card.append(selector)
  selector.onchange = () => {
    const flow = Number(selector.value)
    const previous = jobs.find((j) => j.id === job.id)
    if (!previous) return
    selector.disabled = true
    saving = saving
      .then(async () => {
        const next = { ...previous, mode: flow, deletes: false }
        if (job.link) {
          const changes = { flow: String(flow), erase: 'no', revision: crypto.randomUUID() }
          await request(api + '/' + job.id, { method: 'PATCH', ...json({ appProperties: changes }) })
          next.link = { ...previous.link, ...changes }
        }
        const updated = jobs.map((j) => (j.id === job.id ? next : j))
        await savedPairs(updated)
        jobs = updated
        $('route-' + job.id).textContent = describe(next)
        say('Settings saved for the next sync. Current transfers keep their original settings.')
      })
      .catch((e) => {
        selector.value = String(previous.mode)
        say('Could not save settings. ' + e.message)
      })
      .finally(() => {
        selector.disabled = false
      })
  }
}
function renderJobs() {
  dashboard()
  $('cards').replaceChildren()
  outputs.clear()
  $('jobs').hidden = !jobs.length
  $('all').textContent = 'Preview all connections'
  for (const job of jobs) {
    const card = document.createElement('article')
    function add(tag, text, fn) {
      const el = document.createElement(tag)
      el.textContent = text
      if (fn) el.onclick = fn
      card.append(el)
      return el
    }
    const heading = add('h2', '')
    const label = document.createElement('label')
    const check = document.createElement('input')
    check.type = 'checkbox'
    check.checked = true
    check.onchange = () => {
      const count = selectedJobs().length
      $('all').textContent =
        count === jobs.length ? 'Preview all connections' : 'Preview selected (' + count + ')'
    }
    label.append(check, job.title)
    heading.append(label)
    add('small', describe(job)).id = 'route-' + job.id
    settingsControls(card, job)
    if (job.link) add('small', 'Via My Drive · Sync each side in turn. Settings apply on the next run.')
    add('button', 'Preview', () => start([jobs.find((j) => j.id === job.id)]))
    if (!job.link) add('button', 'Edit', () => openPair(jobs.find((j) => j.id === job.id)))
    const timing = $('interval').cloneNode(true)
    timing.removeAttribute('id')
    timing.value = String(job.interval || 0)
    timing.setAttribute('aria-label', job.title + ' preview schedule')
    const scheduleLabel = add('label', 'Preview schedule on this device')
    scheduleLabel.append(timing)
    timing.onchange = () =>
      run(async () => {
        await saving
        const interval = Number(timing.value)
        const next = jobs.map((j) =>
          j.id === job.id ? { ...j, interval, next: interval ? Date.now() + interval * 60000 : 0 } : j
        )
        try {
          await savedPairs(next)
          jobs = next
          dashboard()
        } catch (e) {
          timing.value = String(jobs.find((j) => j.id === job.id)?.interval || 0)
          throw e
        }
        say(interval ? 'Scheduled previews run while Relay is open and visible.' : 'Scheduled previews off.')
      })
    add('button', 'Remove', () =>
      run(async () => {
        const p = document.createElement('p')
        p.textContent =
          'Disconnect ' +
          job.title +
          ' on this device? Files and history will be kept.' +
          (job.link ? ' The Drive folder and other endpoint will remain.' : '')
        if (await ask('Disconnect folder?', p, 'Disconnect'))
          await storeJobs(jobs.filter((j) => j.id !== job.id))
      })
    )
    outputs.set(job.id, add('output', ''))
    $('cards').append(card)
  }
}
function progress(job, message) {
  const out = outputs.get(job.id)
  if (out) out.textContent = message
  else say(message)
}
const signature = (s) =>
  JSON.stringify(
    [s.left, s.right].map((files) =>
      Object.keys(files)
        .sort()
        .map((k) => [k, files[k].hash, files[k].id])
    )
  )
async function prepare(job) {
  const { drive } = job
  const policy = job.link ? bridgeSettings(job.link, initDelivery.identity().id) : job
  const mode = policy.mode
  if (policy.waiting)
    throw Error('Run the sending device first for this direction. Its Drive folder is not ready yet.')
  const report = (message) => progress(job, message)
  let state = await scan(job, report)
  const actions = plan(state.left, state.right, mode)
  report(actions.length + ' changes')
  return {
    ...job,
    dirs: state.dirs,
    actions,
    async recheck() {
      const fresh = await scan(job, report)
      if (signature(state) !== signature(fresh)) throw Error('Folders changed. Preview again.')
      state = fresh
      this.dirs = fresh.dirs
    },
    async commit() {
      for (const a of actions) {
        report(a.op + ' | ' + a.path)
        await apply(a, state, job, report)
      }
      if (actions.length) state = await scan(job, report)
      if (plan(state.left, state.right, mode).length) throw Error('Folders changed during sync.')
      const shared = Object.keys(mode === 0 ? state.left : state.right).length
      if (job.link && mode === 0 && job.link.published !== job.link.revision) {
        await request(api + '/' + drive.id, {
          method: 'PATCH',
          ...json({ appProperties: { published: job.link.revision } })
        })
      }
      report('Synced · ' + shared + ' shared files · ' + new Date().toLocaleTimeString())
      runs.unshift({ at: Date.now(), title: job.title, count: actions.length })
      runs.length = Math.min(runs.length, 500)
      await storage(['runs', account.permissionId], runs)
      dashboard()
      return { ok: true }
    }
  }
}
async function phase(items, fn) {
  const results = await parallel(items, fn)
  const errors = []
  results.forEach((r, i) => {
    if (r?.error) {
      progress(items[i], r.error)
      errors.push(items[i].title + ' | ' + r.error)
    }
  })
  if (errors.length) throw Error(errors.join('\n'))
  return results
}
async function batch(selected) {
  const legacy = await localFolders.legacyRoot()
  for (const job of selected) {
    if (legacy && (await legacy.resolve(job.phone)) !== null)
      throw Error('Choose a device folder for ' + job.title + ' before running this pair.')
    const writes = job.link ? bridgeSettings(job.link, initDelivery.identity().id).mode === 1 : job.mode === 1
    if (
      job.phone.requestPermission &&
      (await job.phone.requestPermission({ mode: writes ? 'readwrite' : 'read' })) !== 'granted'
    )
      throw Error('Open Preview on ' + job.title + ' to grant folder access.')
    progress(job, 'Waiting...')
  }
  say('Checking ' + selected.length + (selected.length === 1 ? ' connection…' : ' connections…'))
  await separateInbox(selected, initDelivery.roots())
  const ready = await phase(selected, async (job) => {
    if (!job.link) return prepare(job)
    const row = await request(api + '/' + job.id + '?fields=' + linkFields)
    if (row.trashed || row.appProperties?.relayPair !== '1') throw Error('Connection folder unavailable.')
    return prepare(linked(row, job.phone))
  })
  await independent(ready)
  const actions = ready.flatMap((j) => j.actions)
  if (actions.length) {
    const pre = document.createElement('pre')
    const warning = 'No files will be deleted. Replacements overwrite existing contents.'
    pre.textContent = [
      $('account').textContent,
      warning,
      ...ready.map((j) =>
        [
          j.title,
          describe(j),
          ...(j.link ? ['This step syncs ' + localName() + ' with My Drive / ' + j.path + '.'] : []),
          ...j.actions.map((a) => a.op + ' | ' + a.path)
        ].join('\n')
      )
    ].join('\n\n')
    say(actions.length + ' changes found.')
    if (!(await ask('Review ' + actions.length + ' changes', pre, 'Apply changes'))) {
      say('No changes applied.')
      return
    }
    say('Rechecking folders...')
    await phase(ready, (j) => j.recheck())
    await independent(ready)
  }
  say('Syncing...')
  await phase(ready, (j) => j.commit())
  say(
    'Synced · ' +
      ready.length +
      (ready.length === 1 ? ' connection · ' : ' connections · ') +
      new Date().toLocaleTimeString()
  )
}
function start(selected, once = false) {
  return run(() =>
    navigator.locks.request('relay-sync', { ifAvailable: true }, async (lock) => {
      if (!lock) throw Error('Relay is syncing in another tab.')
      await saving
      return batch(once ? selected : selected.map((j) => jobs.find((current) => current.id === j.id)))
    })
  )
}
function selectedJobs() {
  const checks = $('cards').querySelectorAll('h2 input')
  return jobs.filter((job, i) => checks[i].checked)
}
$('all').onclick = () => {
  const selected = selectedJobs()
  if (selected.length) start(selected)
  else say('Select at least one connection.')
}
$('preview').onclick = () => {
  try {
    start([draft()], true)
  } catch (e) {
    say(e.message)
  }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js')

function resetDriveFiles() {
  driveFiles = []
  $('downloadFiles').hidden = true
  $('fileSelection').textContent = 'Choose files from one Drive folder. Existing local files stay untouched.'
}
const initDelivery = transfers({
  confirmShare: async (email, count) => {
    const text = document.createElement('p')
    text.textContent = 'Allow ' + email + ' to read ' + count + (count === 1 ? ' file' : ' files') +
      ' from the storage Drive? Your receiving device will use only this primary account.'
    return ask('Confirm file access', text, 'Allow & send', 'Cancel')
  },
  api,
  request,
  run,
  browseDrive,
  driveParent,
  onDevices,
  pickFolder: localFolders.pick,
  resetDriveFiles,
  offerDownload: (sender, items) => localFolders.downloads(items, sender),
  checkInbox: (root) => separateInbox(jobs, [root]),
  store: (id, value) => storage(['inbox', id, 'v1'], value),
  active: () => !!token && !busy && !$('workspace').hidden
})
const driveEvents = window.BroadcastChannel ? new window.BroadcastChannel('relay-drive-login') : null
$('checkIncoming').onclick = () => {
  page('activity')
  $('refreshActivity').click()
}
$('receiveBrowse').onclick = () => {
  page('send')
  $('source').value = 'drive'
  $('source').onchange()
  $('downloadTarget').value = 'local'
  $('downloadTarget').onchange()
  $('driveAccount').value = 'primary'
  $('selectDriveFiles').click()
}
let attached = null
$('checkAccess').onclick = () =>
  run(async () => {
    const results = $('accessResults')
    results.replaceChildren()
    const add = (text) => {
      const row = document.createElement('li')
      row.textContent = text
      results.append(row)
      return row
    }
    const probe = async (label, space, send) => {
      const row = add(label + ' — checking…')
      try {
        const data = await send(api + '?spaces=' + space + '&pageSize=1&fields=files(id)', {
          signal: AbortSignal.timeout(15000)
        })
        if (!Array.isArray(data.files)) throw Error('Unexpected Drive response.')
        row.textContent = label + ' — read access confirmed'
      } catch (error) {
        row.textContent = label + ' — ' + error.message + ' Check your connection and Google permissions.'
      }
    }
    add(
      navigator.locks?.request
        ? 'Browser locking available'
        : 'Use a browser with Web Locks to transfer files.'
    )
    add(localFolders.available() ? 'System folder picker available' : unsupported)
    add(
      initDelivery.identity()?.name ? 'Device name saved' : 'Save a device name above to connect this device.'
    )
    add('Choose a download folder when an incoming transfer appears.')
    await Promise.all([
      probe('Main Drive', 'drive', request),
      probe('Private device records', 'appDataFolder', request),
      attached && probe('Extra Drive', 'drive', attached.request)
    ])
  })
async function extraGrant() {
  const response = await fetch('/auth/drive-token', { method: 'POST', cache: 'no-store' })
  if (response.status === 401) return null
  if (!response.ok) throw Error('Could not connect the extra Drive. Try signing in again.')
  const grant = await response.json()
  const user = await googleUser(grant.token)
  return { user, access: grant.token, until: Date.now() + 1000 * (grant.seconds - 90) }
}
async function attachDrive(select) {
  $('accessResults').replaceChildren()
  const owner = account.permissionId
  try {
    let grant = await extraGrant()
    if (account?.permissionId !== owner) return
    if (!grant || grant.user.permissionId === owner) {
      attached = null
      initDelivery.attach(null, false)
      if (select)
        $('driveMessage').textContent = grant
          ? 'That is your main Drive. Choose a different Google account.'
          : 'Sign in to the extra Drive again.'
      return
    }
    const id = grant.user.permissionId
    let pending
    const client = {
      id,
      email: grant.user.emailAddress || grant.user.displayName,
      async request(url, options, binary) {
        if (attached?.id !== id || account?.permissionId !== owner)
          throw Error('Reconnect the original transfer Drive and retry.')
        if (Date.now() >= grant.until) {
          const fresh = await (pending ??= extraGrant().finally(() => {
            pending = null
          }))
          if (fresh?.user.permissionId !== id)
            throw Error('Transfer Drive changed. Reconnect the original account.')
          grant = fresh
        }
        return driveRequest(grant.access, url, options, binary, () => {
          grant.until = 0
        })
      }
    }
    attached = client
    initDelivery.attach(client, select)
    $('checkDrive').hidden = true
    $('driveMessage').textContent = 'Connected ' + client.email + '.'
  } catch (e) {
    $('driveMessage').textContent = e.message
  }
}
if (driveEvents)
  driveEvents.onmessage = (event) => {
    if (!account || !persistent || $('workspace').hidden) return
    if (event.data === 'connected') attachDrive(true)
    else if (event.data === 'failed')
      $('driveMessage').textContent = 'Drive sign-in did not finish. Check Google account access.'
  }
$('connectDrive').onsubmit = (event) => {
  if (initDelivery.extraInUse()) {
    event.preventDefault()
    $('driveMessage').textContent =
      'Finish or cancel the current extra Drive uploads before changing accounts.'
    return
  }
  $('checkDrive').hidden = false
  $('driveMessage').textContent = 'Choose a Google account in the new tab, then return here.'
}
$('checkDrive').onclick = () => run(() => attachDrive(true))
$('disconnectDrive').onclick = () =>
  run(async () => {
    if (initDelivery.extraInUse()) throw Error('Finish or cancel extra Drive uploads before disconnecting.')
    const r = await fetch('/auth/drive-logout', { method: 'POST' })
    if (!r.ok) throw Error('Drive sign-out failed.')
    attached = null
    $('accessResults').replaceChildren()
    initDelivery.attach(null, false)
    $('driveMessage').textContent = 'Extra Drive disconnected.'
  })
initialize().catch((error) => {
  const message = error.message || 'Unable to verify sign-in. Check your connection and reload.'
  if ($('welcome').hidden) say(message)
  else $('notice').textContent = message
})
