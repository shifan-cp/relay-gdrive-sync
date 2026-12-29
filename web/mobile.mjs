export async function folderFiles(root) {
  const files = []
  async function visit(dir, prefix) {
    for await (const entry of dir.values()) {
      const path = prefix + '/' + entry.name
      if (entry.kind === 'directory') await visit(entry, path)
      else files.push({ file: await entry.getFile(), path })
    }
  }
  await visit(root, root.name)
  return files
}

export function mobileFolders(ask, accountId) {
  const available = () => typeof window.showDirectoryPicker === 'function'
  function pick(mode = 'readwrite') {
    if (!available())
      throw Error('This browser cannot grant folder access. Use Send for individual downloads.')
    return window.showDirectoryPicker({ mode })
  }
  async function downloads(items, sender) {
    const temporary = items.some(item => item.appProperties?.temporary === 'yes')
    const box = document.createElement('div')
    box.className = 'drivePicker'
    const add = (tag, text, parent = box) => {
      const node = document.createElement(tag)
      node.textContent = text
      parent.append(node)
      return node
    }
    add(
      'p',
      (sender ? 'From ' + sender + ' · ' : '') +
        items.length +
        (items.length === 1 ? ' file' : ' files') +
        (temporary ? '. Save a copy before temporary storage expires.' : '. Copies stay in Google Drive.')
    )
    add(
      'small',
      items
        .slice(0, 3)
        .map((item) => item.name)
        .join(', ') + (items.length > 3 ? ' and ' + (items.length - 3) + ' more' : '')
    )
    if (sender && items[0]?.appProperties?.batch) {
      if (items[0].description) add('strong', items[0].description)
      add('code', 'ID ' + items[0].appProperties.batch).className = 'transferId'
    }
    let result
    const native = available()
    const choose = add('button', 'Choose download folder')
    choose.hidden = !native
    const message = add('small', '')
    const fallback = add('details', '')
    fallback.hidden = temporary
    if (temporary && !native) message.textContent = 'Open Relay in Chrome or Edge on PC to choose a download folder.'
    fallback.open = !native
    add('summary', 'Download through Google Drive', fallback)
    add(
      'p',
      (sender ? 'Open each file with your primary Relay account. ' : 'Open each file with the selected Drive account. ') +
        'Your browser or Drive app controls where it saves. In the Drive app, use Download or Save to Files.',
      fallback
    )
    const opened = new Set()
    for (const item of items) {
      if (temporary) break
      const link = add('a', item.name, fallback)
      link.href = item.webContentLink?.startsWith('https://')
        ? item.webContentLink
        : 'https://drive.google.com/file/d/' + encodeURIComponent(item.id) + '/view'
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      link.onclick = () => {
        opened.add(item.id)
        if (sender && opened.size === items.length) done.hidden = false
      }
    }
    if (sender)
      add('small', 'Confirm only after checking that every download finished on this device.', fallback)
    const done = add('button', 'I saved all files', fallback)
    done.hidden = true
    done.onclick = () => {
      result = 'manual'
      document.getElementById('modal').close()
    }
    choose.onclick = async () => {
      try {
        result = await pick()
        document.getElementById('modal').close()
      } catch (e) {
        if (e.name === 'AbortError') return
        message.textContent =
          'Folder access was unavailable. Try another folder or use the Drive links below.'
        fallback.open = true
      }
    }
    await ask(sender ? 'Incoming transfer' : 'Download files', box, null, sender ? 'Later' : 'Done')
    return result
  }
  // Read-only recovery for files stored by older Relay versions.
  async function legacyRoot() {
    if (!navigator.storage?.getDirectory) return null
    const root = await navigator.storage.getDirectory()
    try {
      return await root.getDirectoryHandle('relay-' + accountId())
    } catch (e) {
      if (e.name === 'NotFoundError') return null
      throw e
    }
  }
  async function manage() {
    const root = await legacyRoot()
    if (!root) return
    const box = document.createElement('div')
    for (const { file, path } of await folderFiles(root)) {
      const button = document.createElement('button')
      button.textContent = path.slice(root.name.length + 1)
      button.onclick = () => {
        const link = document.createElement('a')
        link.download = file.name
        link.href = URL.createObjectURL(file)
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 60000)
      }
      box.append(button)
    }
    if (!box.childElementCount) box.textContent = 'No earlier files found.'
    await ask('Export earlier browser copies', box, null, 'Done')
  }
  return { pick, downloads, legacyRoot, manage, available }
}
