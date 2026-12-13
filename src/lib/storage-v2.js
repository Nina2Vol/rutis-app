import { normalizeName } from './storage.js'

function gardenKeyV2(userName) {
  return `rutis:v2:${normalizeName(userName)}`
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNullableString(value) {
  return value === null || typeof value === 'string'
}

function isValidPlant(plant) {
  if (!isRecord(plant)) return false

  const { planting, growth, moisture, health, harvest } = plant
  // Keep the v1 loader's tolerance for historical fields returned by migration.
  return (
    typeof plant.id === 'string' &&
    typeof plant.cropId === 'string' &&
    typeof plant.sowDate === 'string' &&
    plant.doneTasks !== null &&
    typeof plant.doneTasks === 'object' &&
    Array.isArray(plant.notes) &&
    isRecord(planting) &&
    typeof planting.mode === 'string' &&
    isNullableString(planting.confirmedOn) &&
    typeof planting.firstMoisture === 'string' &&
    isRecord(growth) &&
    Array.isArray(growth.checks) &&
    isRecord(growth.skippedActions) &&
    isRecord(moisture) &&
    Array.isArray(moisture.checks) &&
    Array.isArray(moisture.waterings) &&
    isRecord(health) &&
    Array.isArray(health.assessments) &&
    Array.isArray(health.issues) &&
    isRecord(harvest) &&
    isNullableString(harvest.readyConfirmedOn) &&
    Array.isArray(harvest.collections)
  )
}

export function isValidGarden(garden) {
  return (
    isRecord(garden) &&
    garden.version === 2 &&
    Array.isArray(garden.plants) &&
    garden.plants.every(isValidPlant)
  )
}

export function loadGardenV2(userName, storage) {
  const key = gardenKeyV2(userName)
  let raw
  try {
    raw = (storage ?? globalThis.localStorage).getItem(key)
  } catch (error) {
    return { status: 'storage-error', error }
  }

  if (raw === null) return { status: 'missing' }

  let garden
  try {
    garden = JSON.parse(raw)
  } catch (error) {
    return { status: 'invalid-json', error }
  }

  return isValidGarden(garden) ? { status: 'ok', garden } : { status: 'invalid-garden' }
}

export function saveGardenV2(userName, garden, storage) {
  const key = gardenKeyV2(userName)
  let raw
  let storedGarden
  try {
    raw = JSON.stringify(garden)
    if (raw === undefined) return { status: 'invalid-garden' }
    // Validate the exact structure that the reader will see after serialization.
    storedGarden = JSON.parse(raw)
  } catch (error) {
    return { status: 'serialization-error', error }
  }

  if (!isValidGarden(storedGarden)) return { status: 'invalid-garden' }

  try {
    const target = storage ?? globalThis.localStorage
    target.setItem(key, raw)
    return { status: 'ok' }
  } catch (error) {
    return { status: 'storage-error', error }
  }
}
