import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openGardenV2 } from './garden-bootstrap.js'
import { migrateGardenV1ToV2 } from './migration.js'
import { gardenKey } from './storage.js'

const userName = '  ТеСтОвЫй Огород  '
const v1Key = 'rutis:v1:тестовый огород'
const v2Key = 'rutis:v2:тестовый огород'
const sessionKey = 'rutis:session'

function makeGardenV1(...plants) {
  return { version: 1, userName, plants }
}

function makePlant(overrides = {}) {
  return {
    id: 'test-plant',
    cropId: 'basil',
    name: 'Тестовый базилик',
    sowDate: '2026-01-05',
    doneTasks: {
      'step:sow': '2026-01-09',
      'water:2026-01-05': '2026-01-05',
      'step:harvest': '2026-02-19',
    },
    notes: [
      { id: 'note-b', date: '2026-01-08', text: '  Земля влажная.  ' },
      { id: 'note-a', date: '2026-01-12', text: 'Появились всходы.' },
    ],
    ...overrides,
  }
}

function makeStorage(entries = [], { failReadKey, writeError } = {}) {
  const values = new Map(entries)
  const calls = []
  return {
    values,
    calls,
    getItem(key) {
      calls.push(['getItem', key])
      if (key === failReadKey) throw new DOMException('Access denied', 'SecurityError')
      return values.get(key) ?? null
    },
    setItem(key, value) {
      calls.push(['setItem', key, value])
      if (writeError) throw writeError
      values.set(key, value)
    },
    removeItem(key) {
      calls.push(['removeItem', key])
      values.delete(key)
    },
  }
}

test('opens an existing v2 without reading v1 or rewriting v2', () => {
  const garden = migrateGardenV1ToV2(makeGardenV1(makePlant()))
  const rawV2 = JSON.stringify(garden)
  const storage = makeStorage([[v2Key, rawV2]], { failReadKey: v1Key })

  assert.deepEqual(openGardenV2({ userName, storage }), {
    status: 'ok', garden, source: 'existing-v2',
  })
  assert.deepEqual(storage.calls, [['getItem', v2Key]])
  assert.equal(storage.values.get(v2Key), rawV2)
})

test('treats an empty v2 as existing even when v1 contains plants', () => {
  const garden = { version: 2, userName, plants: [] }
  const entries = [
    [v1Key, JSON.stringify(makeGardenV1(makePlant()))],
    [v2Key, JSON.stringify(garden)],
  ]
  const storage = makeStorage(entries)

  assert.deepEqual(openGardenV2({ userName, storage }), {
    status: 'ok', garden, source: 'existing-v2',
  })
  assert.deepEqual(storage.calls, [['getItem', v2Key]])
  assert.deepEqual(storage.values, new Map(entries))
})

test('migrates v1 once and preserves its original contents, plant order and history', () => {
  const legacy = makeGardenV1(
    makePlant({ id: 'plant-b' }),
    makePlant({ id: 'plant-a', cropId: 'radish', doneTasks: {}, notes: [] }),
  )
  const rawV1 = JSON.stringify(legacy, null, 2)
  const storage = makeStorage([[v1Key, rawV1], [sessionKey, userName]])

  const result = openGardenV2({ userName, storage })
  assert.equal(result.status, 'ok')
  assert.equal(result.source, 'migrated-v1')
  const { garden } = result
  assert.equal(garden.version, 2)
  assert.equal(garden.userName, legacy.userName)
  assert.deepEqual(garden.plants.map(({ id }) => id), ['plant-b', 'plant-a'])
  for (const [index, plant] of garden.plants.entries()) {
    assert.deepEqual(plant.doneTasks, legacy.plants[index].doneTasks)
    assert.deepEqual(plant.notes, legacy.plants[index].notes)
    assert.deepEqual(plant.planting, {
      mode: 'legacy', confirmedOn: null, firstMoisture: 'unknown',
    })
    assert.deepEqual(plant.growth.checks, [])
    assert.deepEqual(plant.moisture.waterings, [])
    assert.deepEqual(plant.health, { assessments: [], issues: [] })
    assert.deepEqual(plant.harvest, { readyConfirmedOn: null, collections: [] })
  }
  const rawV2 = JSON.stringify(garden)
  assert.deepEqual(storage.calls, [
    ['getItem', v2Key], ['getItem', v1Key], ['setItem', v2Key, rawV2],
  ])
  assert.deepEqual(storage.values, new Map([[v1Key, rawV1], [sessionKey, userName], [v2Key, rawV2]]))

  storage.calls.length = 0
  assert.deepEqual(openGardenV2({ userName, storage }), {
    status: 'ok', garden, source: 'existing-v2',
  })
  assert.deepEqual(storage.calls, [['getItem', v2Key]])
})

test('migrates an empty v1 as a legacy garden', () => {
  const legacy = { ...makeGardenV1(), userName: 'Прежнее имя' }
  const rawV1 = JSON.stringify(legacy)
  const storage = makeStorage([[v1Key, rawV1]])
  const garden = { ...legacy, version: 2 }

  assert.deepEqual(openGardenV2({ userName, storage }), {
    status: 'ok', garden, source: 'migrated-v1',
  })
  assert.deepEqual(storage.values, new Map([[v1Key, rawV1], [v2Key, JSON.stringify(garden)]]))
})

test('keeps unusual historical values accepted by the v1 loader', () => {
  const legacy = {
    version: 1,
    plants: [{
      id: '',
      cropId: 'unknown-crop',
      sowDate: 'invalid-date',
      doneTasks: [null, { old: true }],
      notes: [null, 'черновик'],
    }],
  }
  const rawV1 = JSON.stringify(legacy)
  const storage = makeStorage([[v1Key, rawV1]])
  const garden = migrateGardenV1ToV2(legacy)

  assert.deepEqual(openGardenV2({ userName, storage }), {
    status: 'ok', garden, source: 'migrated-v1',
  })
  assert.deepEqual(storage.values, new Map([[v1Key, rawV1], [v2Key, JSON.stringify(garden)]]))
})

test('creates and saves an empty garden only when both keys are absent', () => {
  const storage = makeStorage()
  const garden = { version: 2, userName, plants: [] }
  const rawV2 = JSON.stringify(garden)

  assert.deepEqual(openGardenV2({ userName, storage }), { status: 'ok', garden, source: 'new' })
  assert.deepEqual(storage.calls, [
    ['getItem', v2Key], ['getItem', v1Key], ['setItem', v2Key, rawV2],
  ])
  assert.deepEqual(storage.values, new Map([[v2Key, rawV2]]))
})

test('reports damaged v2 and never reads valid v1 in its place', () => {
  for (const [rawV2, reason] of [
    ['', 'v2-read-invalid-json'],
    ['{"version":2', 'v2-read-invalid-json'],
    ['{"version":2,"plants":[{}]}', 'v2-read-invalid-garden'],
    ['{"version":3,"plants":[]}', 'v2-read-invalid-garden'],
  ]) {
    const entries = [[v1Key, JSON.stringify(makeGardenV1(makePlant()))], [v2Key, rawV2]]
    const storage = makeStorage(entries)

    assert.deepEqual(openGardenV2({ userName, storage }), { status: 'error', reason })
    assert.deepEqual(storage.calls, [['getItem', v2Key]])
    assert.deepEqual(storage.values, new Map(entries))
  }
})

test('reports damaged v1 without saving an empty replacement', () => {
  for (const [rawV1, reason] of [
    ['', 'v1-read-invalid-json'],
    ['{"version":1', 'v1-read-invalid-json'],
    ['null', 'v1-read-invalid-garden'],
    ['{"version":1,"plants":[{"id":1}]}', 'v1-read-invalid-garden'],
    ['{"version":2,"plants":[]}', 'v1-read-invalid-garden'],
  ]) {
    const entries = [[v1Key, rawV1]]
    const storage = makeStorage(entries)

    assert.deepEqual(openGardenV2({ userName, storage }), { status: 'error', reason })
    assert.deepEqual(storage.calls, [['getItem', v2Key], ['getItem', v1Key]])
    assert.deepEqual(storage.values, new Map(entries))
  }
})

test('reports a read failure for either key without writing or deleting', () => {
  const entries = [[v1Key, JSON.stringify(makeGardenV1(makePlant()))]]
  for (const [failReadKey, reason, expectedCalls] of [
    [v2Key, 'v2-read-storage-error', [['getItem', v2Key]]],
    [v1Key, 'v1-read-storage-error', [['getItem', v2Key], ['getItem', v1Key]]],
  ]) {
    const storage = makeStorage(entries, { failReadKey })

    assert.deepEqual(openGardenV2({ userName, storage }), { status: 'error', reason })
    assert.deepEqual(storage.calls, expectedCalls)
    assert.deepEqual(storage.values, new Map(entries))
  }
})

test('reports a migration exception without saving an empty replacement', (t) => {
  const entries = [[v1Key, JSON.stringify(makeGardenV1(makePlant()))]]
  const storage = makeStorage(entries)
  t.mock.method(globalThis, 'structuredClone', () => {
    throw new Error('Test migration failure')
  })

  assert.deepEqual(openGardenV2({ userName, storage }), {
    status: 'error', reason: 'migration-failed',
  })
  assert.deepEqual(storage.calls, [['getItem', v2Key], ['getItem', v1Key]])
  assert.deepEqual(storage.values, new Map(entries))
})

test('reports failed writes for both migration and creation without retrying with an empty garden', () => {
  const legacy = makeGardenV1(makePlant())
  const rawV1 = JSON.stringify(legacy)
  const writeError = new DOMException('Storage is full', 'QuotaExceededError')
  for (const [entries, candidate] of [
    [[[v1Key, rawV1]], migrateGardenV1ToV2(legacy)],
    [[], { version: 2, userName, plants: [] }],
  ]) {
    const storage = makeStorage(entries, { writeError })

    assert.deepEqual(openGardenV2({ userName, storage }), {
      status: 'error', reason: 'v2-write-storage-error',
    })
    assert.deepEqual(storage.calls, [
      ['getItem', v2Key], ['getItem', v1Key], ['setItem', v2Key, JSON.stringify(candidate)],
    ])
    assert.deepEqual(storage.values, new Map(entries))
  }
})

test('uses normalized keys for migration and re-opening under a differently cased name', () => {
  assert.equal(gardenKey(userName), v1Key)
  const legacy = makeGardenV1(makePlant())
  const storage = makeStorage([[v1Key, JSON.stringify(legacy)]])
  const first = openGardenV2({ userName, storage })

  assert.equal(first.source, 'migrated-v1')
  assert.deepEqual(openGardenV2({ userName: 'тестовый огород', storage }), {
    status: 'ok', garden: first.garden, source: 'existing-v2',
  })
  assert.deepEqual(storage.calls.map(([, key]) => key), [v2Key, v1Key, v2Key, v2Key])
})
