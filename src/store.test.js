import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { createServer } from 'vite'
import { migrateGardenV1ToV2 } from './lib/migration.js'
import { getMoistureCare } from './lib/moisture-care.js'
import { loadGardenV2 } from './lib/storage-v2.js'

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

function openStore(firstMarks = {}) {
  const { StoreProvider, useStore } = storeModule
  const user = 'Tester'
  const gardenKey = 'rutis:v2:tester'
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
  const data = new Map([[gardenKey, JSON.stringify(initial)]])
  const storage = {
    failWrites: false,
    gardenWrites: 0,
    getItem(key) {
      return data.get(key) ?? null
    },
    setItem(key, raw) {
      if (key === gardenKey) {
        this.gardenWrites += 1
        if (this.failWrites) throw new Error('Quota exceeded')
      }
      data.set(key, raw)
    },
  }

  let context
  function Probe() {
    context = useStore()
    return null
  }
  renderToString(createElement(StoreProvider, { storage }, createElement(Probe)))
  assert.equal(context.login(user), true)
  return { ...context, initial, storage, load: () => loadGardenV2(user, storage).garden }
}

test('validates and appends through Context, without rewriting a duplicate submission', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 12) })
  const { recordGrowthCheck, initial, storage, load } = openStore()
  assert.equal(recordGrowthCheck('missing', 'sprouts', 'emergence', 'ready'), false)
  assert.equal(recordGrowthCheck('first', 'sprouts', 'cover', 'ready'), false)
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'not_applicable'), false)
  assert.equal(storage.gardenWrites, 0)

  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'not_yet'), true)
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'not_yet'), true)
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'ready'), true)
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

test('a failed v2 write is reported and a retry saves exactly one event', () => {
  const { recordGrowthCheck, initial, storage, load } = openStore()
  storage.failWrites = true
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'ready'), false)
  assert.deepEqual(load(), initial)
  assert.equal(storage.gardenWrites, 1)

  storage.failWrites = false
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'ready'), true)
  assert.equal(storage.gardenWrites, 2)
  assert.equal(load().plants[0].growth.checks.length, 1)
  assert.equal(load().plants[0].growth.checks[0].answer, 'ready')
})

test('event IDs distinguish intentional same-day checks from retried submissions', () => {
  const { recordGrowthCheck, storage, load } = openStore()
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'unsure', 'event-1'), true)
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'unsure', 'event-2'), true)
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'unsure', 'event-1'), true)
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'ready', 'event-1'), false)
  assert.equal(storage.gardenWrites, 2)
  assert.deepEqual(load().plants[0].growth.checks.map(({ id }) => id), ['event-1', 'event-2'])
})

test('growth actions can only be marked when available and old marks can still be removed', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 12) })
  const { recordGrowthCheck, toggleTask, initial, storage, load } = openStore()
  assert.equal(toggleTask('first', 'step:lid'), false)
  assert.deepEqual(load(), initial)
  assert.equal(storage.gardenWrites, 0)

  assert.equal(toggleTask('first', 'step:sprouts'), true)
  assert.equal(toggleTask('first', 'step:sprouts'), false)
  assert.equal(recordGrowthCheck('first', 'sprouts', 'emergence', 'ready'), true)
  assert.equal(toggleTask('first', 'step:sprouts'), false)
  assert.equal(recordGrowthCheck('first', 'lid', 'cover', 'not_applicable'), true)
  const open = load()
  assert.equal(open.plants[0].doneTasks['step:lid'], undefined)

  storage.failWrites = true
  assert.equal(toggleTask('first', 'step:lid'), false)
  assert.deepEqual(load(), open)
  storage.failWrites = false
  assert.equal(toggleTask('first', 'step:lid'), true)
  const [first, second] = load().plants
  assert.deepEqual(first.doneTasks, { 'step:lid': '2026-11-22' })
  assert.deepEqual(first.growth, open.plants[0].growth)
  assert.deepEqual(second, initial.plants[1])
  assert.equal(toggleTask('first', 'step:lid'), true)
  assert.equal(load().plants[0].doneTasks['step:lid'], undefined)
})

test('records all moisture answers independently of watering and uses the browser calendar date', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 23, 55) })
  const { recordMoistureCheck, storage, initial, load } = openStore()
  assert.equal(recordMoistureCheck('missing', 'dry', 'a'), false)
  assert.equal(recordMoistureCheck('first', 'wet', 'a'), false)
  assert.equal(recordMoistureCheck('first', 'dry'), false)
  assert.equal(storage.gardenWrites, 0)

  assert.equal(recordMoistureCheck('first', 'dry', 'dry-1'), true)
  assert.equal(recordMoistureCheck('first', 'dry', 'dry-1'), true)
  assert.equal(recordMoistureCheck('first', 'moist', 'dry-1'), false)
  assert.equal(recordMoistureCheck('first', 'dry', 'dry-2'), true)
  assert.equal(recordMoistureCheck('first', 'moist', 'moist-1'), true)
  assert.equal(recordMoistureCheck('first', 'soggy', 'soggy-1'), true)
  assert.equal(storage.gardenWrites, 4)

  t.mock.timers.setTime(new Date(2026, 10, 23, 0, 5).getTime())
  assert.equal(recordMoistureCheck('first', 'dry', 'dry-1'), true)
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
  assert.equal(recordMoistureCheck('second', 'moist', 'other-plant'), true)
  const [unchangedFirst, updatedSecond] = load().plants
  assert.deepEqual(unchangedFirst, first)
  assert.deepEqual(updatedSecond.moisture.checks, [
    { id: 'other-plant', date: '2026-11-23', answer: 'moist', sequence: 1 },
  ])
})

test('only current dry permits a new watering and event sequence is shared across histories', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 12) })
  const { recordMoistureCheck, recordWatering, initial, storage, load } = openStore()
  assert.equal(recordWatering('first', 'w1'), false)
  assert.equal(recordMoistureCheck('first', 'dry', 'c1'), true)
  assert.equal(recordWatering('second', 'w1'), false)
  assert.equal(recordWatering('first', 'c1'), false)
  assert.equal(recordMoistureCheck('first', 'moist', 'c2'), true)
  assert.equal(recordWatering('first', 'w1'), false)
  assert.equal(recordMoistureCheck('first', 'dry', 'c3'), true)
  assert.equal(recordMoistureCheck('first', 'soggy', 'c4'), true)
  assert.equal(recordWatering('first', 'w1'), false)
  assert.equal(recordMoistureCheck('first', 'dry', 'c5'), true)
  assert.equal(recordWatering('first', 'w1'), true)
  assert.equal(recordWatering('first', 'w1'), true)
  assert.equal(recordWatering('first', 'w2'), false)
  assert.equal(recordMoistureCheck('first', 'dry', 'c6'), true)
  assert.equal(recordWatering('first', 'w2'), true)
  assert.equal(storage.gardenWrites, 8)

  t.mock.timers.setTime(new Date(2026, 10, 23, 12).getTime())
  assert.equal(recordWatering('first', 'w2'), true)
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

test('failed moisture and watering writes keep the saved snapshot and retry with the same ID', () => {
  const { recordMoistureCheck, recordWatering, initial, storage, load } = openStore()
  storage.failWrites = true
  assert.equal(recordMoistureCheck('first', 'dry', 'check'), false)
  assert.deepEqual(load(), initial)
  assert.equal(recordWatering('first', 'watering'), false)

  storage.failWrites = false
  assert.equal(recordMoistureCheck('first', 'dry', 'check'), true)
  const checked = load()
  storage.failWrites = true
  assert.equal(recordWatering('first', 'watering'), false)
  assert.deepEqual(load(), checked)

  storage.failWrites = false
  assert.equal(recordWatering('first', 'watering'), true)
  const [first] = load().plants
  assert.deepEqual(first.moisture.checks.map(({ id, sequence }) => [id, sequence]), [['check', 1]])
  assert.deepEqual(first.moisture.waterings.map(({ id, sequence }) => [id, sequence]), [['watering', 2]])
})

test('new writes preserve legacy same-day marks and guided first moisture without copying them', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 22, 12) })
  const today = '2026-11-22'
  const legacyKey = `water:${today}`
  const { addPlant, toggleTask, recordMoistureCheck, recordWatering, load } = openStore({ [legacyKey]: today })
  assert.equal(toggleTask('first', legacyKey), false)
  assert.equal(toggleTask('second', legacyKey), false)
  assert.equal(toggleTask('second', 'moisture:water'), false)
  assert.equal(recordMoistureCheck('first', 'dry', 'check'), true)
  const [checked] = load().plants
  assert.equal(getMoistureCare(checked, today).chronologyAmbiguous, true)
  assert.equal(getMoistureCare(checked, today).lastWatering.source, 'legacy')
  assert.deepEqual(checked.moisture.waterings, [])
  assert.equal(recordWatering('first', 'watering'), true)
  const [first] = load().plants
  assert.deepEqual(first.doneTasks, { 'step:sprouts': '2026-11-11', [legacyKey]: today })
  assert.deepEqual(load().plants[1].doneTasks, { 'step:sprouts': '2026-11-11' })
  assert.equal(first.moisture.waterings.length, 1)
  assert.equal(recordWatering('first', 'extra'), false)

  const guidedId = addPlant({ cropId: 'basil', name: 'Guided', guided: true })
  assert.equal(recordWatering(guidedId, 'initial'), false)
  const guided = load().plants.find(({ id }) => id === guidedId)
  assert.equal(getMoistureCare(guided, today).lastWatering.source, 'guided')
  assert.deepEqual(guided.moisture, { checks: [], waterings: [] })
  assert.deepEqual(guided.doneTasks, { 'step:sow': today })
})

test('moisture operations leave corrupted storage untouched even if the session was open', () => {
  const { recordMoistureCheck, recordWatering, storage } = openStore()
  const key = 'rutis:v2:tester'
  assert.equal(recordMoistureCheck('first', 'dry', 'check'), true)
  storage.setItem(key, '{invalid-json')
  assert.equal(recordMoistureCheck('first', 'moist', 'later'), false)
  assert.equal(recordWatering('first', 'watering'), false)
  assert.equal(storage.getItem(key), '{invalid-json')
  assert.equal(storage.gardenWrites, 2)
})
