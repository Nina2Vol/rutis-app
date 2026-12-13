import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getTodayTasks, lastWateredDate } from './care.js'
import { migrateGardenV1ToV2 } from './migration.js'
import { appendMoistureCheck, appendWatering, getLastWatering, getLatestMoistureCheck, getMoistureCare } from './moisture-care.js'
import { loadGardenV2, saveGardenV2 } from './storage-v2.js'

const TODAY = '2026-11-22'

function legacyPlant(cropId = 'basil', doneTasks = {}) {
  return migrateGardenV1ToV2({
    version: 1,
    plants: [{ id: 'plant', cropId, sowDate: '2026-11-18', doneTasks, notes: [] }],
  }).plants[0]
}

function check(plant, answer, date = TODAY, id = answer) {
  return appendMoistureCheck(plant, { id, answer, date })
}

function water(plant, date = TODAY, id = 'watered') {
  return appendWatering(plant, { id, date })
}

test('dry opens watering without recording it and remains current until further evidence', () => {
  const p = check(legacyPlant(), 'dry')
  for (const on of [TODAY, '2026-11-27']) {
    const state = getMoistureCare(p, on)
    assert.equal(state.wateringRequired, true)
    assert.equal(state.checkDue, false)
    assert.equal(state.checkWaiting, false)
    assert.equal(state.nextCheckOn, null)
    assert.equal(state.recommendation, null)
    assert.equal(state.lastWatering, null)
  }
  assert.deepEqual(p.moisture.waterings, [])
  assert.deepEqual(p.doneTasks, {})
})

test('moist and soggy schedule tomorrow and only soggy recommends checking drainage', () => {
  for (const [answer, recommendation] of [['moist', null], ['soggy', 'check_drainage']]) {
    const p = check(legacyPlant(), answer)
    const state = getMoistureCare(p, TODAY)
    assert.equal(state.wateringRequired, false)
    assert.equal(state.checkDue, false)
    assert.equal(state.checkWaiting, true)
    assert.equal(state.nextCheckOn, '2026-11-23')
    assert.equal(state.recommendation, recommendation)
    assert.equal(getMoistureCare(p, '2026-11-23').checkDue, true)
    assert.deepEqual(p.moisture.waterings, [])
    assert.deepEqual(p.health, { assessments: [], issues: [] })
  }
})

test('the four crop intervals apply after confirmed watering, even on the same day as a dry check', () => {
  for (const [cropId, expected] of [
    ['basil', '2026-11-24'], ['microgreens', '2026-11-23'], ['tomato', '2026-11-25'], ['radish', '2026-11-24'],
  ]) {
    const p = water(check(legacyPlant(cropId), 'dry'))
    const state = getMoistureCare(p, TODAY)
    assert.equal(state.wateringRequired, false)
    assert.equal(state.nextCheckOn, expected)
    assert.equal(state.lastWatering.source, 'recorded')
    assert.equal(state.lastWatering.event.id, 'watered')
    assert.equal(getMoistureCare(p, expected).checkDue, true)
    assert.deepEqual(p.doneTasks, {})
  }
})

test('independent same-day checks can supersede dry or re-open watering after a real watering', () => {
  let p = check(legacyPlant(), 'dry')
  p = check(p, 'moist')
  assert.equal(getMoistureCare(p, TODAY).wateringRequired, false)
  assert.equal(getMoistureCare(p, TODAY).nextCheckOn, '2026-11-23')
  p = water(p)
  assert.equal(getMoistureCare(p, TODAY).nextCheckOn, '2026-11-24')
  p = check(p, 'dry', TODAY, 'second-dry')
  assert.equal(getMoistureCare(p, TODAY).wateringRequired, true)
  assert.equal(getLatestMoistureCheck(p, TODAY).id, 'second-dry')
  assert.deepEqual(p.moisture.checks.map(({ sequence }) => sequence), [1, 2, 4])
  assert.deepEqual(p.moisture.waterings.map(({ sequence }) => sequence), [3])
})

test('retrying an event is idempotent and conflicting reuse of an event ID is rejected', () => {
  const p = water(check(legacyPlant(), 'dry'))
  assert.equal(check(p, 'dry'), p)
  assert.equal(water(p), p)
  assert.equal(check(p, 'moist', TODAY, 'dry'), null)
  assert.equal(water(p, TODAY, 'dry'), null)
  assert.equal(water(p, '2026-11-23'), null)
  assert.equal(check(p, 'wet'), null)
  assert.equal(water(p, '2026-02-29', 'invalid-date'), null)
})

test('legacy regular watering uses the completion date and the calculation selects the most recent source', () => {
  const originalMarks = { 'water:2026-11-19': '2026-11-21', 'step:sow': '2026-11-18' }
  const p = legacyPlant('tomato', originalMarks)
  assert.deepEqual(getLastWatering(p, TODAY), { date: '2026-11-21', source: 'legacy' })
  assert.equal(getMoistureCare(p, TODAY).nextCheckOn, '2026-11-24')
  const mixed = water(p)
  assert.equal(getLastWatering(mixed, TODAY).source, 'recorded')
  assert.equal(getLastWatering(mixed, '2026-11-21').source, 'legacy')
  assert.deepEqual(mixed.doneTasks, originalMarks)
  assert.deepEqual(p.moisture.waterings, [])
  assert.equal(mixed.moisture.waterings.length, 1)
})

test('a same-day check guides care without assuming when legacy watering happened', () => {
  let p = check(legacyPlant('basil', { [`water:${TODAY}`]: TODAY }), 'dry')
  const ambiguous = getMoistureCare(p, TODAY)
  assert.equal(ambiguous.chronologyAmbiguous, true)
  assert.equal(ambiguous.lastWatering.source, 'legacy')
  assert.equal(ambiguous.wateringRequired, true)
  assert.equal(ambiguous.nextCheckOn, null)
  for (const [answer, recommendation] of [['moist', null], ['soggy', 'check_drainage']]) {
    const state = getMoistureCare(check(p, answer), TODAY)
    assert.equal(state.chronologyAmbiguous, true)
    assert.equal(state.wateringRequired, false)
    assert.equal(state.nextCheckOn, '2026-11-23')
    assert.equal(state.recommendation, recommendation)
  }
  p = water(p)
  assert.equal(getMoistureCare(p, TODAY).chronologyAmbiguous, false)
  assert.equal(getMoistureCare(p, TODAY).nextCheckOn, '2026-11-24')
  assert.deepEqual(p.doneTasks, { [`water:${TODAY}`]: TODAY })
  assert.equal(p.moisture.waterings.length, 1)
})

test('guided sowing is one starting point and never writes a second watering', () => {
  const p = legacyPlant('basil', { 'step:sow': '2026-11-18' })
  p.planting = { mode: 'guided', confirmedOn: '2026-11-18', firstMoisture: 'done' }
  assert.deepEqual(getLastWatering(p, '2026-11-18'), { date: '2026-11-18', source: 'guided' })
  assert.equal(getMoistureCare(p, '2026-11-19').checkWaiting, true)
  assert.equal(getMoistureCare(p, '2026-11-20').checkDue, true)
  assert.equal(getMoistureCare(check(p, 'dry', '2026-11-18'), '2026-11-18').wateringRequired, true)
  assert.deepEqual(p.moisture, { checks: [], waterings: [] })
})

test('unknown first moisture and legacy sow marks alone do not invent earlier checks or watering', () => {
  for (const mode of ['already_planted', 'legacy']) {
    const p = legacyPlant('basil', { 'step:sow': '2026-11-18' })
    p.planting = { mode, confirmedOn: null, firstMoisture: 'unknown' }
    const state = getMoistureCare(p, TODAY)
    assert.equal(state.checkDue, true)
    assert.equal(state.nextCheckOn, TODAY)
    assert.equal(state.lastCheck, null)
    assert.equal(state.lastWatering, null)
    assert.equal(state.wateringRequired, false)
    assert.deepEqual(p.moisture, { checks: [], waterings: [] })
  }
})

test('local calendar arithmetic crosses leap days, months, years and daylight saving changes', () => {
  for (const [date, tomorrow] of [
    ['2028-02-28', '2028-02-29'], ['2028-02-29', '2028-03-01'],
    ['2026-12-31', '2027-01-01'], ['2026-03-08', '2026-03-09'],
  ]) {
    const p = check(legacyPlant(), 'soggy', date)
    assert.equal(getMoistureCare(p, date).nextCheckOn, tomorrow)
  }
  const p = water(legacyPlant('tomato'), '2026-12-30')
  assert.equal(getMoistureCare(p, '2026-12-30').nextCheckOn, '2027-01-02')
})

test('latest events use the occurrence date and ignore entries after the requested date', () => {
  let p = check(legacyPlant(), 'dry', '2026-11-23')
  p = check(p, 'moist', '2026-11-21')
  p = water(p, '2026-11-24')
  p = water(p, '2026-11-20', 'early')
  assert.equal(getLatestMoistureCheck(p, TODAY).answer, 'moist')
  assert.equal(getLastWatering(p, TODAY).date, '2026-11-20')
  assert.equal(getMoistureCare(p, TODAY).nextCheckOn, TODAY)
  assert.equal(getMoistureCare(p, '2026-11-23').wateringRequired, true)
})

test('pure appends and reads leave the source plant and its earlier histories intact', () => {
  const p = check(legacyPlant(), 'dry')
  const before = structuredClone(p)
  Object.freeze(p.doneTasks)
  Object.freeze(p.moisture.checks[0])
  Object.freeze(p.moisture.checks)
  Object.freeze(p.moisture.waterings)
  Object.freeze(p.moisture)
  Object.freeze(p)
  const updated = water(p)
  getMoistureCare(updated, TODAY)
  assert.deepEqual(p, before)
  assert.equal(updated.moisture.checks, p.moisture.checks)
  assert.equal(updated.doneTasks, p.doneTasks)
})

test('existing v2 storage round-trips both histories and keeps legacy character calculations', () => {
  const p = legacyPlant('basil', { 'water:2026-11-20': '2026-11-20' })
  const tasks = getTodayTasks(p, TODAY)
  assert.deepEqual(tasks.find(({ moistureAction }) => moistureAction), {
    key: 'moisture:check', label: 'Проверить влажность грунта', moistureAction: 'check', done: false, overdue: false,
  })
  const updated = water(check(p, 'dry'))
  const data = new Map()
  const storage = { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }
  assert.equal(saveGardenV2('tester', { version: 2, plants: [updated] }, storage).status, 'ok')
  const saved = loadGardenV2('tester', storage)
  assert.equal(saved.status, 'ok')
  assert.deepEqual(saved.garden.plants[0], updated)
  assert.deepEqual(getTodayTasks(saved.garden.plants[0], TODAY), tasks.filter(({ moistureAction }) => !moistureAction))
  assert.deepEqual(saved.garden.plants[0].doneTasks, p.doneTasks)
  assert.equal(lastWateredDate(saved.garden.plants[0]), '2026-11-20')
})
