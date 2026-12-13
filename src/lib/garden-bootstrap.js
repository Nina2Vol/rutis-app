import { migrateGardenV1ToV2 } from './migration.js'
import { gardenKey, isValidGarden } from './storage.js'
import { loadGardenV2, saveGardenV2 } from './storage-v2.js'

export function openGardenV2({ userName, storage }) {
  const existing = loadGardenV2(userName, storage)
  if (existing.status === 'ok') {
    return { status: 'ok', garden: existing.garden, source: 'existing-v2' }
  }
  if (existing.status !== 'missing') {
    return { status: 'error', reason: `v2-read-${existing.status}` }
  }

  let rawV1
  try {
    rawV1 = (storage ?? globalThis.localStorage).getItem(gardenKey(userName))
  } catch {
    return { status: 'error', reason: 'v1-read-storage-error' }
  }

  let garden
  let source
  if (rawV1 === null) {
    garden = { version: 2, userName, plants: [] }
    source = 'new'
  } else {
    let gardenV1
    try {
      gardenV1 = JSON.parse(rawV1)
    } catch {
      return { status: 'error', reason: 'v1-read-invalid-json' }
    }

    if (!isValidGarden(gardenV1)) {
      return { status: 'error', reason: 'v1-read-invalid-garden' }
    }
    try {
      garden = migrateGardenV1ToV2(gardenV1)
    } catch {
      return { status: 'error', reason: 'migration-failed' }
    }
    source = 'migrated-v1'
  }

  const saved = saveGardenV2(userName, garden, storage)
  if (saved.status !== 'ok') {
    return { status: 'error', reason: `v2-write-${saved.status}` }
  }

  return { status: 'ok', garden, source }
}
