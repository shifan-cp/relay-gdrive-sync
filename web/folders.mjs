export function driveQuery(id, foldersOnly, starred = false) {
  const location = starred
    ? 'starred = true'
    : id === null
      ? 'sharedWithMe = true'
      : "'" + id + "' in parents"
  return (
    location +
    ' and trashed=false' +
    (foldersOnly ? " and mimeType='application/vnd.google-apps.folder'" : '')
  )
}

export function canCreateIn(dir) {
  return !!dir.id && (dir.id === 'root' || dir.capabilities?.canAddChildren === true)
}

export function newDriveFolder(dir, value, entries) {
  if (!canCreateIn(dir)) throw Error('Choose a folder where you have Editor access.')
  const name = value.trim()
  if (!name || name === '.' || name === '..' || /[\\/\x00-\x1f]/.test(name))
    throw Error('Enter one folder name without slashes.')
  if (entries.some((f) => f.name.normalize().toLowerCase() === name.normalize().toLowerCase()))
    throw Error('That name already exists here. Choose it or enter a different name.')
  return { name, mimeType: 'application/vnd.google-apps.folder', parents: [dir.id] }
}
