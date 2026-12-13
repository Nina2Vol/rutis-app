import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import react from '@vitejs/plugin-react'
import { createServer } from 'vite'
import { migrateGardenV1ToV2 } from './lib/migration.js'
import { getMoistureCare } from './lib/moisture-care.js'
import { createGardenStore } from './lib/garden-store.js'
import { isCloudGarden } from './lib/garden-cloud.js'

let server
let storeModule

before(async () => {
  server = await createServer({
    configFile: false,
    plugins: [react()],
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  storeModule = await server.ssrLoadModule('/src/store.jsx')
})

after(async () => {
  await server?.close()
})

async function openStore(firstMarks = {}) {
  const { createGardenActions } = storeModule
  const user = 'Tester'
  const initial = migrateGardenV1ToV2({
    version: 1,
    userName: user,
    plants: ['first', 'second'].map((id) => ({
      id,
      cropId: 'basil',
      sowDate: '2026-11-01',
      doneTasks: { 'step:sprouts': '2026-11-11', ...(id === 'first' ? firstMarks : {}) },
      notes: [{ id: 'note-1', date: '2026-11-11', text: 'A note' }],
    })),
  })
  let row = { status: 'ok', state: initial, revision: crypto.randomUUID() }
  const storage = {
    failWrites: false,
    gardenWrites: 0,
    corrupt() {
      row = { status: 'ok', state: { version: 2, plants: [null] }, revision: crypto.randomUUID() }
    },
    async read() {
      if (!isCloudGarden(row.state)) return { status: 'invalid' }
      return row
    },
    async write(_userId, previous, next) {
      this.gardenWrites++
      if (this.failWrites) return { status: 'error' }
      if (previous !== row.revision) return { status: 'conflict' }
      row = { status: 'ok', ...next }
      return row
    },
  }

  const store = createGardenStore({ repository: storage, userId: user, isCurrent: () => true })
  await store.start().ready
  return { ...createGardenActions(store), initial, storage, refresh: store.refresh, load: () => row.state }
}

test('validates and appends through the cloud-backed actions, without rewriting a duplicate submission', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 12) })
  const { recordGrowthCheck, initial, storage, load } = await openStore()
  assert.equal(await recordGrowthCheck('missing', 'sprouts', 'emergence', 'ready'), false)
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'cover', 'ready'), false)
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'not_applicable'), false)
  assert.equal(storage.gardenWrites, 0)

  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'not_yet'), true)
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'not_yet'), true)
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'ready'), true)
  assert.equal(storage.gardenWrites, 2)

  const [first, second] = load().plants
  const [deferred, ready] = first.growth.checks
  assert.ok(deferred.id)
  assert.ok(ready.id)
  assert.notEqual(deferred.id, ready.id)
  assert.deepEqual(deferred, {
    id: deferred.id,
    stepId: 'sprouts',
    questionId: 'emergence',
    checkedOn: '2026-11-22',
    answer: 'not_yet',
  })
  assert.equal(ready.answer, 'ready')
  assert.deepEqual({ ...first, growth: initial.plants[0].growth }, initial.plants[0])
  assert.deepEqual(first.growth.skippedActions, initial.plants[0].growth.skippedActions)
  assert.deepEqual(second, initial.plants[1])
})

test('a failed cloud write is reported and a retry saves exactly one event', async () => {
  const { recordGrowthCheck, initial, storage, load } = await openStore()
  storage.failWrites = true
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'ready'), false)
  assert.deepEqual(load(), initial)
  assert.equal(storage.gardenWrites, 1)

  storage.failWrites = false
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'ready'), true)
  assert.equal(storage.gardenWrites, 2)
  assert.equal(load().plants[0].growth.checks.length, 1)
  assert.equal(load().plants[0].growth.checks[0].answer, 'ready')
})

test('event IDs distinguish intentional same-day checks from retried submissions', async () => {
  const { recordGrowthCheck, storage, load } = await openStore()
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'unsure', 'event-1'), true)
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'unsure', 'event-2'), true)
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'unsure', 'event-1'), true)
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'ready', 'event-1'), false)
  assert.equal(storage.gardenWrites, 2)
  assert.deepEqual(load().plants[0].growth.checks.map(({ id }) => id), ['event-1', 'event-2'])
})

test('growth actions can only be marked when available and old marks can still be removed', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 12) })
  const { recordGrowthCheck, toggleTask, initial, storage, load } = await openStore()
  assert.equal(await toggleTask('first', 'step:lid'), false)
  assert.deepEqual(load(), initial)
  assert.equal(storage.gardenWrites, 0)

  assert.equal(await toggleTask('first', 'step:sprouts'), true)
  assert.equal(await toggleTask('first', 'step:sprouts'), false)
  assert.equal(await recordGrowthCheck('first', 'sprouts', 'emergence', 'ready'), true)
  assert.equal(await toggleTask('first', 'step:sprouts'), false)
  assert.equal(await recordGrowthCheck('first', 'lid', 'cover', 'not_applicable'), true)
  const open = load()
  assert.equal(open.plants[0].doneTasks['step:lid'], undefined)

  storage.failWrites = true
  assert.equal(await toggleTask('first', 'step:lid'), false)
  assert.deepEqual(load(), open)
  storage.failWrites = false
  assert.equal(await toggleTask('first', 'step:lid'), true)
  const [first, second] = load().plants
  assert.deepEqual(first.doneTasks, { 'step:lid': '2026-11-22' })
  assert.deepEqual(first.growth, open.plants[0].growth)
  assert.deepEqual(second, initial.plants[1])
  assert.equal(await toggleTask('first', 'step:lid'), true)
  assert.equal(load().plants[0].doneTasks['step:lid'], undefined)
})

test('records all moisture answers independently of watering and uses the browser calendar date', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 23, 55) })
  const { recordMoistureCheck, storage, initial, load } = await openStore()
  assert.equal(await recordMoistureCheck('missing', 'dry', 'a'), false)
  assert.equal(await recordMoistureCheck('first', 'wet', 'a'), false)
  assert.equal(await recordMoistureCheck('first', 'dry'), false)
  assert.equal(storage.gardenWrites, 0)

  assert.equal(await recordMoistureCheck('first', 'dry', 'dry-1'), true)
  assert.equal(await recordMoistureCheck('first', 'dry', 'dry-1'), true)
  assert.equal(await recordMoistureCheck('first', 'moist', 'dry-1'), false)
  assert.equal(await recordMoistureCheck('first', 'dry', 'dry-2'), true)
  assert.equal(await recordMoistureCheck('first', 'moist', 'moist-1'), true)
  assert.equal(await recordMoistureCheck('first', 'soggy', 'soggy-1'), true)
  assert.equal(storage.gardenWrites, 4)

  t.mock.timers.setTime(new Date(2026, 10, 23, 0, 5).getTime())
  assert.equal(await recordMoistureCheck('first', 'dry', 'dry-1'), true)
  assert.equal(storage.gardenWrites, 4)
  const [first, second] = load().plants
  assert.deepEqual(first.moisture, {
    checks: [
      { id: 'dry-1', date: '2026-11-22', answer: 'dry', sequence: 1 },
      { id: 'dry-2', date: '2026-11-22', answer: 'dry', sequence: 2 },
      { id: 'moist-1', date: '2026-11-22', answer: 'moist', sequence: 3 },
      { id: 'soggy-1', date: '2026-11-22', answer: 'soggy', sequence: 4 },
    ],
    waterings: [],
  })
  assert.deepEqual({ ...first, moisture: initial.plants[0].moisture }, initial.plants[0])
  assert.deepEqual(second, initial.plants[1])
  assert.equal(await recordMoistureCheck('second', 'moist', 'other-plant'), true)
  const [unchangedFirst, updatedSecond] = load().plants
  assert.deepEqual(unchangedFirst, first)
  assert.deepEqual(updatedSecond.moisture.checks, [
    { id: 'other-plant', date: '2026-11-23', answer: 'moist', sequence: 1 },
  ])
})

test('only current dry permits a new watering and event sequence is shared across histories', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 12) })
  const { recordMoistureCheck, recordWatering, initial, storage, load } = await openStore()
  assert.equal(await recordWatering('first', 'w1'), false)
  assert.equal(await recordMoistureCheck('first', 'dry', 'c1'), true)
  assert.equal(await recordWatering('second', 'w1'), false)
  assert.equal(await recordWatering('first', 'c1'), false)
  assert.equal(await recordMoistureCheck('first', 'moist', 'c2'), true)
  assert.equal(await recordWatering('first', 'w1'), false)
  assert.equal(await recordMoistureCheck('first', 'dry', 'c3'), true)
  assert.equal(await recordMoistureCheck('first', 'soggy', 'c4'), true)
  assert.equal(await recordWatering('first', 'w1'), false)
  assert.equal(await recordMoistureCheck('first', 'dry', 'c5'), true)
  assert.equal(await recordWatering('first', 'w1'), true)
  assert.equal(await recordWatering('first', 'w1'), true)
  assert.equal(await recordWatering('first', 'w2'), false)
  assert.equal(await recordMoistureCheck('first', 'dry', 'c6'), true)
  assert.equal(await recordWatering('first', 'w2'), true)
  assert.equal(storage.gardenWrites, 8)

  t.mock.timers.setTime(new Date(2026, 10, 23, 12).getTime())
  assert.equal(await recordWatering('first', 'w2'), true)
  assert.equal(storage.gardenWrites, 8)
  const [first, second] = load().plants
  assert.deepEqual(first.moisture.waterings, [
    { id: 'w1', date: '2026-11-22', sequence: 6 },
    { id: 'w2', date: '2026-11-22', sequence: 8 },
  ])
  assert.deepEqual(first.moisture.checks.map(({ sequence }) => sequence), [1, 2, 3, 4, 5, 7])
  assert.deepEqual(first.doneTasks, initial.plants[0].doneTasks)
  assert.deepEqual(second, initial.plants[1])
})

test('failed moisture and watering writes keep the saved snapshot and retry with the same ID', async () => {
  const { recordMoistureCheck, recordWatering, initial, storage, load } = await openStore()
  storage.failWrites = true
  assert.equal(await recordMoistureCheck('first', 'dry', 'check'), false)
  assert.deepEqual(load(), initial)
  assert.equal(await recordWatering('first', 'watering'), false)

  storage.failWrites = false
  assert.equal(await recordMoistureCheck('first', 'dry', 'check'), true)
  const checked = load()
  storage.failWrites = true
  assert.equal(await recordWatering('first', 'watering'), false)
  assert.deepEqual(load(), checked)

  storage.failWrites = false
  assert.equal(await recordWatering('first', 'watering'), true)
  const [first] = load().plants
  assert.deepEqual(first.moisture.checks.map(({ id, sequence }) => [id, sequence]), [['check', 1]])
  assert.deepEqual(first.moisture.waterings.map(({ id, sequence }) => [id, sequence]), [['watering', 2]])
})

test('new writes preserve legacy same-day marks and guided first moisture without copying them', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 12) })
  const today = '2026-11-22'
  const legacyKey = `water:${today}`
  const { addPlant, toggleTask, recordMoistureCheck, recordWatering, load } = await openStore({ [legacyKey]: today })
  assert.equal(await toggleTask('first', legacyKey), false)
  assert.equal(await toggleTask('second', legacyKey), false)
  assert.equal(await toggleTask('second', 'moisture:water'), false)
  assert.equal(await recordMoistureCheck('first', 'dry', 'check'), true)
  const [checked] = load().plants
  assert.equal(getMoistureCare(checked, today).chronologyAmbiguous, true)
  assert.equal(getMoistureCare(checked, today).lastWatering.source, 'legacy')
  assert.deepEqual(checked.moisture.waterings, [])
  assert.equal(await recordWatering('first', 'watering'), true)
  const [first] = load().plants
  assert.deepEqual(first.doneTasks, { 'step:sprouts': '2026-11-11', [legacyKey]: today })
  assert.deepEqual(load().plants[1].doneTasks, { 'step:sprouts': '2026-11-11' })
  assert.equal(first.moisture.waterings.length, 1)
  assert.equal(await recordWatering('first', 'extra'), false)

  const guidedId = await addPlant({ cropId: 'basil', name: 'Guided', guided: true })
  assert.equal(await recordWatering(guidedId, 'initial'), false)
  const guided = load().plants.find(({ id }) => id === guidedId)
  assert.equal(getMoistureCare(guided, today).lastWatering.source, 'guided')
  assert.deepEqual(guided.moisture, { checks: [], waterings: [] })
  assert.deepEqual(guided.doneTasks, { 'step:sow': today })
})

test('a failed refresh blocks writes and preserves damaged cloud data', async () => {
  const { recordMoistureCheck, recordWatering, storage, refresh, load } = await openStore()
  assert.equal(await recordMoistureCheck('first', 'dry', 'check'), true)
  storage.corrupt()
  assert.equal(await refresh(), false)
  assert.equal(await recordMoistureCheck('first', 'moist', 'later'), false)
  assert.equal(await recordWatering('first', 'watering'), false)
  assert.deepEqual(load(), { version: 2, plants: [null] })
  assert.equal(storage.gardenWrites, 1)
})

test('persists planting, notes, harvest tasks and removal without dropping v2 fields', async () => {
  const { addPlant, addNote, toggleTask, recordGrowthCheck, removePlant, load } = await openStore()
  const plantId = await addPlant({
    cropId: 'radish', name: 'Cloud radish', sowDate: '2026-10-01',
  }, 'manual-plant')
  assert.equal(plantId, 'manual-plant')
  assert.equal(await addNote(plantId, '  Kept in the diary  ', 'note'), true)
  assert.equal(await recordGrowthCheck(plantId, 'harvest', 'readiness', 'ready', 'harvest-check'), true)
  assert.equal(await toggleTask(plantId, 'step:harvest', true), true)
  const plant = load().plants.find(item => item.id === plantId)
  assert.equal(plant.planting.mode, 'already_planted')
  assert.equal(plant.notes[0].text, 'Kept in the diary')
  assert.ok(plant.doneTasks['step:harvest'])
  assert.equal(plant.growth.checks[0].id, 'harvest-check')
  assert.deepEqual(plant.growth.skippedActions, {})
  assert.deepEqual(plant.moisture, { checks: [], waterings: [] })
  assert.deepEqual(plant.health, { assessments: [], issues: [] })
  assert.deepEqual(plant.harvest, { readyConfirmedOn: null, collections: [] })
  assert.equal(await removePlant(plantId), true)
  assert.equal(load().plants.some(item => item.id === plantId), false)
})
