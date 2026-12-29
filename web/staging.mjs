const folder = 'application/vnd.google-apps.folder'
const protocol = 'relay-transfer-1'

export function staging(api, request) {
  async function begin(job) {
    if (job.stage) return job.stage
    if (!job.parent) throw Error('Choose a transfer Drive folder before sending.')
    const metadata = {
      name: 'Relay transfer ' + job.id,
      mimeType: folder,
      parents: [job.parent],
      appProperties: { protocol, kind: 'stage', sender: job.sender, batch: job.id, total: String(job.total) }
    }
    if (job.client) metadata.appProperties.relayOwner = job.account
    if (job.opened) {
      const params = new URLSearchParams({
        spaces: 'drive',
        q:
          "trashed=false and appProperties has { key='batch' and value='" +
          job.id +
          "' } and appProperties has { key='kind' and value='stage' }",
        fields: 'files(id,name,ownedByMe,appProperties,mimeType)'
      })
      const previous = (await request(api + '?' + params)).files?.find(
        (r) =>
          r.name === metadata.name &&
          r.ownedByMe &&
          r.appProperties?.sender === job.sender &&
          r.mimeType === folder
      )
      if (previous) return (job.stage = previous.id)
    }
    job.opened = true
    const result = await request(api + '?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(metadata)
    })
    if (!result?.id) throw Error('Could not create a transfer folder.')
    return (job.stage = result.id)
  }
  return { begin }
}
