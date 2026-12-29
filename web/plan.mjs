export function plan(left, right, mode) {
  if (mode !== 0 && mode !== 1) throw Error('Choose a one-way direction before previewing this pair.')
  const toDrive = mode === 0
  const [source, target] = toDrive ? [left, right] : [right, left]
  const actions = []
  for (const path of Object.keys(source).sort()) {
    const dst = Object.hasOwn(target, path) ? target[path] : null
    if (source[path].hash === dst?.hash) continue
    actions.push({ path, toDrive, op: (dst ? 'Replace' : 'Create') + (toDrive ? ' on Drive' : ' on device') })
  }
  return actions
}

export function bridgeSettings(props, device) {
  const { left, right, flow, erase, revision, published } = props
  if (
    !left ||
    !right ||
    left === right ||
    ![left, right].includes(device) ||
    !['0', '1', '2'].includes(flow) ||
    !['yes', 'no'].includes(erase) ||
    !revision
  )
    throw Error('Connection unavailable. Refresh connections.')
  const direction = Number(flow)
  const mode = direction === 2 || device === left ? direction : 1 - direction
  return { mode, direction, deletes: false, waiting: mode === 1 && published !== revision }
}
