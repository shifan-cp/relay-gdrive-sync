export async function parallel(items, work) {
  const results = []
  let cursor = 0
  async function next() {
    while (cursor < items.length) {
      const i = cursor++
      try {
        results[i] = await work(items[i])
      } catch (e) {
        results[i] = { error: e.message || 'Job failed' }
      }
    }
  }
  await Promise.all([next(), next()])
  return results
}

async function overlaps(a, b) {
  return (await a.resolve(b)) !== null || (await b.resolve(a)) !== null
}

export async function separateInbox(jobs, roots) {
  for (const job of jobs)
    for (const root of roots) {
      if (await overlaps(job.phone, root.handle))
        throw Error(
          job.title + ' overlaps the receiving folder ' + root.label + '. Choose a separate folder.'
        )
    }
}

export async function independent(jobs) {
  for (const [i, a] of jobs.entries()) {
    for (const b of jobs.slice(i + 1)) {
      const clash = a.dirs.has(b.drive.id) || b.dirs.has(a.drive.id) || (await overlaps(a.phone, b.phone))
      if (clash) throw Error(a.title + ' and ' + b.title + ' use overlapping folders. Run them separately.')
    }
  }
}
