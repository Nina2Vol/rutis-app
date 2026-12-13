import { getCrop } from '../data/crops.js'
import { addDays } from './dates.js'

const MOISTURE_ANSWERS = new Set(['dry', 'moist', 'soggy'])
const WATER_KEY_PREFIX = 'water:'

function isLocalDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date
}

function isEvent(event) {
  return typeof event?.id === 'string' && event.id.length > 0 && isLocalDate(event.date) &&
    Number.isSafeInteger(event.sequence) && event.sequence > 0
}

function latestEvent(events, on, accepts = isEvent) {
  let latest = null
  for (const event of events ?? []) {
    if (accepts(event) && event.date <= on &&
      (!latest || event.date > latest.date || (event.date === latest.date && event.sequence > latest.sequence))) {
      latest = event
    }
  }
  return latest
}

export function getLatestMoistureCheck(plant, on) {
  return latestEvent(plant.moisture?.checks, on,
    (event) => isEvent(event) && MOISTURE_ANSWERS.has(event.answer))
}

function wateringHistory(plant, on) {
  const event = latestEvent(plant.moisture?.waterings, on)
  let legacyDate = null
  for (const [key, date] of Object.entries(plant.doneTasks ?? {})) {
    // As in care.js, the value is the date of the completion mark.
    if (key.startsWith(WATER_KEY_PREFIX) && isLocalDate(key.slice(WATER_KEY_PREFIX.length)) &&
      isLocalDate(date) && date <= on && (!legacyDate || date > legacyDate)) {
      legacyDate = date
    }
  }

  const planting = plant.planting
  const guidedDate = planting?.mode === 'guided' && planting.firstMoisture === 'done'
    ? (planting.confirmedOn ?? plant.sowDate)
    : null
  let lastWatering = isLocalDate(guidedDate) && guidedDate <= on ? { date: guidedDate, source: 'guided' } : null
  if (legacyDate && (!lastWatering || legacyDate >= lastWatering.date)) {
    lastWatering = { date: legacyDate, source: 'legacy' }
  }
  if (event && (!lastWatering || event.date >= lastWatering.date)) {
    lastWatering = { date: event.date, source: 'recorded', event }
  }
  return { lastWatering, legacyDate }
}

export function getLastWatering(plant, on) {
  return wateringHistory(plant, on).lastWatering
}

function appendEvent(plant, target, entry) {
  const { id, date } = entry
  if (typeof id !== 'string' || !id || !isLocalDate(date)) return null

  const moisture = plant.moisture
  let sequence = 0
  for (const field of ['checks', 'waterings']) {
    for (const event of moisture[field]) {
      if (event?.id === id) {
        return field === target && event.date === date && event.answer === entry.answer ? plant : null
      }
      if (event?.date === date && isEvent(event)) sequence = Math.max(sequence, event.sequence)
    }
  }

  return {
    ...plant,
    moisture: {
      ...moisture,
      [target]: [...moisture[target], { ...entry, sequence: sequence + 1 }],
    },
  }
}

// The caller supplies a stable ID. Retries return the original plant.
export function appendMoistureCheck(plant, { id, date, answer }) {
  if (!MOISTURE_ANSWERS.has(answer)) return null
  return appendEvent(plant, 'checks', { id, date, answer })
}

export function appendWatering(plant, { id, date }) {
  return appendEvent(plant, 'waterings', { id, date })
}

// All dates are local YYYY-MM-DD. This calculation leaves both histories intact.
export function getMoistureCare(plant, on) {
  const lastCheck = getLatestMoistureCheck(plant, on)
  const { lastWatering, legacyDate } = wateringHistory(plant, on)
  const recordedAfterCheck = lastCheck && lastWatering?.event?.date === lastCheck.date &&
    lastWatering.event.sequence > lastCheck.sequence
  const chronologyAmbiguous = Boolean(lastCheck && lastCheck.date === legacyDate &&
    lastCheck.date === lastWatering?.date && !recordedAfterCheck)

  // A new assessment takes precedence over a same-day legacy mark without assigning it a time.
  const checkIsCurrent = lastCheck && (
    !lastWatering || lastCheck.date > lastWatering.date ||
    (lastCheck.date === lastWatering.date && !recordedAfterCheck)
  )
  const wateringRequired = Boolean(checkIsCurrent && lastCheck.answer === 'dry')
  const recommendation = checkIsCurrent && lastCheck.answer === 'soggy' ? 'check_drainage' : null
  let nextCheckOn = null
  if (checkIsCurrent) {
    if (!wateringRequired) nextCheckOn = addDays(lastCheck.date, 1)
  } else if (lastWatering) {
    nextCheckOn = addDays(lastWatering.date, getCrop(plant.cropId).waterEvery)
  } else {
    nextCheckOn = on
  }

  return {
    lastCheck, lastWatering, chronologyAmbiguous,
    checkDue: nextCheckOn !== null && nextCheckOn <= on,
    checkWaiting: nextCheckOn !== null && nextCheckOn > on,
    wateringRequired, nextCheckOn, recommendation,
  }
}
