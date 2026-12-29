export const limitGiB = 100
export const limit = limitGiB * 1024 ** 3
export const chunk = 8 * 1024 ** 2
export const limitLabel = limitGiB + ' GiB'

export function batchBytes(items) {
  const bytes = items.reduce((sum, item) => sum + item.file.size, 0)
  if (bytes > limit)
    throw Error('Send up to ' + limitLabel + ' at a time. Split these files into smaller batches.')
  return bytes
}

// Drive may omit the limit for accounts without a fixed quota.
export async function checkDriveSpace(request, bytes) {
  if (bytes <= chunk) return
  let quota
  try {
    const result = await request(
      'https://www.googleapis.com/drive/v3/about?fields=storageQuota(limit,usage)',
      { signal: AbortSignal.timeout(5000) }
    )
    quota = result.storageQuota
  } catch (error) {
    if (error.name === 'AbortError') throw error
    return // The upload itself still enforces Drive's quota.
  }
  if (!/^\d+$/.test(quota?.limit) || !/^\d+$/.test(quota?.usage)) return
  const remaining = BigInt(quota.limit) - BigInt(quota.usage)
  if (BigInt(bytes) > remaining)
    throw Error('Not enough space in the selected Drive. Free up space or choose another account.')
}
