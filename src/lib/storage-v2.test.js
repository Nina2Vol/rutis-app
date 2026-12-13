import assert from 'node:assert/strict'
import { test } from 'node:test'
import { migrateGardenV1ToV2 } from './migration.js'
import { gardenKey } from './storage.js'
import { loadGardenV2, saveGardenV2 } from './storage-v2.js'

const userName = '  ТеСтОвЫй пользователь  '
const key = 'rutis:v2:тестовый пользователь'

function makeGarden(...plants) {
  return { version: 2, userName, plants }
}

function makePlant() {
  return {
    id: 'test-plant',
    cropId: 'basil',
    name: 'Тестовый базилик',
    sowDate: '2026-01-04',
    doneTasks: { 'step:sow': '2026-01-05' },
    notes: [{ id: 'test-note', date: '2026-01-05', text: 'Тестовая заметка.' }],
    planting: { mode: 'legacy', confirmedOn: null, firstMoisture: 'unknown' },
    growth: { checks: [], skippedActions: {} },
    moisture: { checks: [], waterings: [] },
    health: { assessments: [], issues: [] },
    harvest: { readyConfirmedOn: null, collections: [] },
  }
}

function makeStorage(entries = []) {
  const values = new Map(entries)
  const calls = []
  return {
    values,
    calls,
    getItem(requestedKey) {
      calls.push(['getItem', requestedKey])
      return values.get(requestedKey) ?? null
    },
    setItem(requestedKey, value) {
      calls.push(['setItem', requestedKey, value])
      values.set(requestedKey, value)
    },
    removeItem(requestedKey) {
      calls.push(['removeItem', requestedKey])
      values.delete(requestedKey)
    },
  }
}

test('loads a valid v2 garden', () => {
  const garden = makeGarden(makePlant())
  const storage = makeStorage([[key, JSON.stringify(garden)]])

  assert.deepEqual(loadGardenV2(userName, storage), { status: 'ok', garden })
  assert.deepEqual(storage.calls, [['getItem', key]])
})

test('loads an existing empty v2 garden', () => {
  const garden = makeGarden()
  const storage = makeStorage([[key, JSON.stringify(garden)]])

  assert.deepEqual(loadGardenV2(userName, storage), { status: 'ok', garden })
})

test('reports a missing key without creating an empty garden', () => {
  const storage = makeStorage()

  assert.deepEqual(loadGardenV2(userName, storage), { status: 'missing' })
  assert.deepEqual(storage.calls, [['getItem', key]])
  assert.equal(storage.values.size, 0)
})

test('reports invalid JSON without changing or removing the stored entry', () => {
  for (const raw of ['{"version":2', '']) {
    const storage = makeStorage([[key, raw]])

    const result = loadGardenV2(userName, storage)
    assert.equal(result.status, 'invalid-json')
    assert.ok(result.error instanceof SyntaxError)
    assert.deepEqual(storage.calls, [['getItem', key]])
    assert.equal(storage.values.get(key), raw)
  }
})

test('reports unsupported versions as invalid gardens', () => {
  for (const version of [1, '2', 3]) {
    const raw = JSON.stringify({ ...makeGarden(), version })
    const storage = makeStorage([[key, raw]])

    assert.deepEqual(loadGardenV2(userName, storage), { status: 'invalid-garden' })
    assert.deepEqual(storage.calls, [['getItem', key]])
    assert.equal(storage.values.get(key), raw)
  }
})

test('reports invalid root, plant and group structures without writing or deleting', () => {
  const plant = makePlant()
  const invalidGardens = [
    null,
    [],
    { ...makeGarden(), plants: {} },
    makeGarden(null),
    makeGarden({ ...plant, id: 1 }),
    makeGarden({ ...plant, doneTasks: null }),
    makeGarden({ ...plant, notes: {} }),
    makeGarden({ ...plant, planting: { ...plant.planting, confirmedOn: undefined } }),
    makeGarden({ ...plant, growth: { checks: [], skippedActions: [] } }),
    makeGarden({ ...plant, moisture: { checks: [] } }),
    makeGarden({ ...plant, health: { assessments: {}, issues: [] } }),
    makeGarden({ ...plant, harvest: { readyConfirmedOn: false, collections: [] } }),
  ]

  for (const garden of invalidGardens) {
    const raw = JSON.stringify(garden)
    const storage = makeStorage([[key, raw]])

    assert.deepEqual(loadGardenV2(userName, storage), { status: 'invalid-garden' })
    assert.deepEqual(storage.calls, [['getItem', key]])
    assert.equal(storage.values.get(key), raw)
  }
})

test('returns the original read error without writing or removing anything', () => {
  const error = new DOMException('Access denied', 'SecurityError')
  const storage = makeStorage()
  storage.getItem = (requestedKey) => {
    storage.calls.push(['getItem', requestedKey])
    throw error
  }

  const result = loadGardenV2(userName, storage)
  assert.equal(result.status, 'storage-error')
  assert.equal(result.error, error)
  assert.deepEqual(storage.calls, [['getItem', key]])
  assert.equal(storage.values.size, 0)
})

test('writes valid v2 JSON and leaves v1 and the session intact', () => {
  const v1Key = gardenKey(userName)
  const v1 = JSON.stringify({ version: 1, userName, plants: [] })
  const session = 'rutis:session'
  const storage = makeStorage([[v1Key, v1], [session, userName]])
  const garden = makeGarden(makePlant())
  const raw = JSON.stringify(garden)

  assert.deepEqual(saveGardenV2(userName, garden, storage), { status: 'ok' })
  assert.deepEqual(storage.calls, [['setItem', key, raw]])
  assert.deepEqual(storage.values, new Map([[v1Key, v1], [session, userName], [key, raw]]))
})

test('returns the original write error, including quota errors', () => {
  for (const error of [
    new DOMException('Storage is full', 'QuotaExceededError'),
    new DOMException('Access denied', 'SecurityError'),
  ]) {
    const oldRaw = JSON.stringify(makeGarden())
    const storage = makeStorage([[key, oldRaw]])
    storage.setItem = (requestedKey, raw) => {
      storage.calls.push(['setItem', requestedKey, raw])
      throw error
    }

    const garden = makeGarden(makePlant())
    const result = saveGardenV2(userName, garden, storage)
    assert.equal(result.status, 'storage-error')
    assert.equal(result.error, error)
    assert.deepEqual(storage.calls, [['setItem', key, JSON.stringify(garden)]])
    assert.equal(storage.values.get(key), oldRaw)
  }
})

test('rejects invalid or unserializable writes without touching storage', () => {
  const original = '{"broken":'
  const storage = makeStorage([[key, original]])
  const sparsePlants = new Array(1)

  for (const garden of [
    undefined,
    { ...makeGarden(), version: 1 },
    { ...makeGarden(), plants: sparsePlants },
    makeGarden({ ...makePlant(), harvest: undefined }),
  ]) {
    assert.deepEqual(saveGardenV2(userName, garden, storage), { status: 'invalid-garden' })
  }

  const circular = makeGarden()
  circular.extra = circular
  const result = saveGardenV2(userName, circular, storage)
  assert.equal(result.status, 'serialization-error')
  assert.ok(result.error instanceof TypeError)
  assert.deepEqual(storage.calls, [])
  assert.equal(storage.values.get(key), original)
})

test('uses the same name normalization as v1 for reads and writes', () => {
  const normalizedName = 'тестовый пользователь'
  const storage = makeStorage()
  const garden = makeGarden()

  assert.equal(gardenKey(userName), gardenKey(normalizedName))
  assert.deepEqual(saveGardenV2(userName, garden, storage), { status: 'ok' })
  assert.deepEqual(loadGardenV2(normalizedName, storage), { status: 'ok', garden })
  assert.deepEqual(
    storage.calls.map(([, requestedKey]) => requestedKey),
    [gardenKey(userName).replace('rutis:v1:', 'rutis:v2:'), key],
  )
})

test('round-trips migrated legacy values accepted by the v1 loader', () => {
  const legacyGarden = {
    version: 1,
    plants: [
      {
        id: '',
        cropId: 'unknown-crop',
        sowDate: 'invalid-date',
        doneTasks: [null, { legacy: true }],
        notes: [null, 'черновик'],
      },
      { ...makePlant(), name: null },
    ],
  }
  const garden = migrateGardenV1ToV2(legacyGarden)
  const storage = makeStorage()

  assert.deepEqual(saveGardenV2(userName, garden, storage), { status: 'ok' })
  assert.deepEqual(loadGardenV2(userName, storage), { status: 'ok', garden })
})
