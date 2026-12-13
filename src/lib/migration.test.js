import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migrateGardenV1ToV2 } from './migration.js'

function makePlant(overrides = {}) {
  return {
    id: 'test-plant-1',
    cropId: 'basil',
    name: 'Тестовый базилик',
    sowDate: '2026-01-05',
    doneTasks: {},
    notes: [],
    ...overrides,
  }
}

function makeGarden(...plants) {
  return { version: 1, userName: ' Тестовый пользователь ', plants }
}

test('converts a v1 garden to the full v2 structure', () => {
  const plant = makePlant()
  const garden = makeGarden(plant)

  assert.deepEqual(migrateGardenV1ToV2(garden), {
    version: 2,
    userName: garden.userName,
    plants: [{
      ...plant,
      planting: { mode: 'legacy', confirmedOn: null, firstMoisture: 'unknown' },
      growth: { checks: [], skippedActions: {} },
      moisture: { checks: [], waterings: [] },
      health: { assessments: [], issues: [] },
      harvest: { readyConfirmedOn: null, collections: [] },
    }],
  })
})

test('preserves plant order and crop identifiers', () => {
  const garden = makeGarden(
    makePlant({ id: 'test-plant-3', cropId: 'tomato' }),
    makePlant({ id: 'test-plant-1', cropId: 'basil' }),
    makePlant({ id: 'test-plant-2', cropId: 'radish' }),
  )

  const identifiers = ({ id, cropId }) => [id, cropId]
  assert.deepEqual(
    migrateGardenV1ToV2(garden).plants.map(identifiers),
    garden.plants.map(identifiers),
  )
})

test('preserves task keys, task dates and notes in their original order', () => {
  const plant = makePlant({
    doneTasks: {
      'step:sprouts': '2026-01-11',
      'water:2026-01-10': '2026-01-10',
      'step:unknown-legacy-id': '2026-01-12',
    },
    notes: [
      { id: 'test-note-2', date: '2026-01-08', text: '  Земля влажная.  ' },
      { id: 'test-note-1', date: '2026-01-12', text: 'Появились всходы.' },
    ],
  })

  const [migrated] = migrateGardenV1ToV2(makeGarden(plant)).plants
  assert.deepEqual(migrated.doneTasks, plant.doneTasks)
  assert.deepEqual(migrated.notes, plant.notes)
  assert.deepEqual(migrated.growth, { checks: [], skippedActions: {} })
  assert.deepEqual(migrated.health, { assessments: [], issues: [] })
})

test('preserves a sow task marked after the sow date', () => {
  const plant = makePlant({ doneTasks: { 'step:sow': '2026-01-09' } })

  const [migrated] = migrateGardenV1ToV2(makeGarden(plant)).plants
  assert.equal(migrated.sowDate, '2026-01-05')
  assert.equal(migrated.doneTasks['step:sow'], '2026-01-09')
  assert.equal(migrated.planting.confirmedOn, null)
  assert.deepEqual(migrated.moisture.waterings, [])
})

test('preserves both sow and sow-day water marks without creating waterings', () => {
  const plant = makePlant({
    doneTasks: { 'step:sow': '2026-01-05', 'water:2026-01-05': '2026-01-05' },
  })

  const [migrated] = migrateGardenV1ToV2(makeGarden(plant)).plants
  assert.deepEqual(migrated.doneTasks, plant.doneTasks)
  assert.equal(migrated.planting.firstMoisture, 'unknown')
  assert.deepEqual(migrated.moisture, { checks: [], waterings: [] })
})

test('preserves a harvest mark without confirming readiness or adding a collection', () => {
  const plant = makePlant({ doneTasks: { 'step:harvest': '2026-02-19' } })

  const [migrated] = migrateGardenV1ToV2(makeGarden(plant)).plants
  assert.equal(migrated.doneTasks['step:harvest'], '2026-02-19')
  assert.deepEqual(migrated.harvest, { readyConfirmedOn: null, collections: [] })
})

test('converts an empty garden', () => {
  const garden = makeGarden()
  assert.deepEqual(migrateGardenV1ToV2(garden), { ...garden, version: 2 })
})

test('allocates independent objects and arrays for every new group', () => {
  const garden = makeGarden(makePlant(), makePlant({ id: 'test-plant-2' }))
  const [first, second] = migrateGardenV1ToV2(garden).plants

  for (const group of ['planting', 'growth', 'moisture', 'health', 'harvest']) {
    assert.notStrictEqual(first[group], second[group])
    for (const [key, value] of Object.entries(first[group])) {
      if (value !== null && typeof value === 'object') {
        assert.notStrictEqual(value, second[group][key])
      }
    }
  }
})

test('leaves the v1 input unchanged and copies its historical data', () => {
  const plant = makePlant({
    doneTasks: Object.freeze({ 'step:sow': '2026-01-05' }),
    notes: Object.freeze([
      Object.freeze({ id: 'test-note-1', date: '2026-01-06', text: 'Заметка.' }),
    ]),
  })
  const garden = Object.freeze({
    ...makeGarden(),
    plants: Object.freeze([Object.freeze(plant)]),
  })
  const original = structuredClone(garden)

  const migrated = migrateGardenV1ToV2(garden)
  migrated.plants[0].doneTasks['step:sow'] = '2026-01-07'
  migrated.plants[0].notes[0].text = 'Другой текст.'
  assert.deepEqual(garden, original)
})

test('throws an explicit error for unsupported versions and invalid shapes', () => {
  for (const garden of [
    null,
    {},
    { version: '1', plants: [] },
    { version: 2, plants: [] },
    { version: 1, plants: {} },
  ]) {
    assert.throws(() => migrateGardenV1ToV2(garden), {
      name: 'TypeError',
      message: /Cannot migrate garden: expected version 1 with a plants array/,
    })
  }

  for (const plant of [
    null,
    makePlant({ id: 17 }),
    makePlant({ cropId: null }),
    makePlant({ sowDate: null }),
    makePlant({ doneTasks: null }),
    makePlant({ notes: {} }),
  ]) {
    assert.throws(() => migrateGardenV1ToV2(makeGarden(makePlant(), plant)), {
      name: 'TypeError',
      message: /Cannot migrate garden: invalid v1 plant at index 1/,
    })
  }
})

test('preserves unusual values that the v1 loader accepts', () => {
  const garden = {
    version: 1,
    userName: { label: 'Тест' },
    plants: [
      {
        id: '',
        cropId: 'unknown-crop',
        sowDate: 'invalid-date',
        doneTasks: [null, { legacy: true }],
        notes: [null, 'черновик', { extra: ['старые данные'] }],
      },
      makePlant({ name: null, doneTasks: { 'step:sow': false } }),
    ],
  }

  const migrated = migrateGardenV1ToV2(garden)
  assert.deepEqual(migrated.userName, garden.userName)
  const legacyPlants = migrated.plants.map(
    ({ planting, growth, moisture, health, harvest, ...plant }) => plant,
  )
  assert.deepEqual(legacyPlants, garden.plants)
  assert.deepEqual(migrateGardenV1ToV2({ version: 1, plants: [] }), { version: 2, plants: [] })
})
