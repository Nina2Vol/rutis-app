import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGardenRepository } from './garden-cloud.js'
import { createGardenStore } from './garden-store.js'
import { migrateGardenV1ToV2 } from './migration.js'

const A = 'c0ba02c6-551d-48e7-9c2b-fe65f41a455c'
const B = 'ede4957e-7db3-4f2c-911a-a0eefc71084c'
const EMPTY = { version: 2, plants: [] }
const initial = migrateGardenV1ToV2({
  version: 1,
  plants: [{ id: 'a-plant', cropId: 'basil', name: 'Plant A', sowDate: '2026-12-13', doneTasks: {}, notes: [] }],
})
const fixture = owner => ({ user_id: owner, state: structuredClone(initial), revision: crypto.randomUUID() })

function setup() {
  let sessionOwner = A
  const rows = new Map()
  const transport = {
    requests: [],
    failReads: false,
    loseNextResponse: false,
    failNextWrite: false,
    async request(url, options) {
      this.requests.push({ url, options })
      const owner = options.headers.Authorization === 'Bearer token-a' ? A : B
      const filter = url.searchParams.get('user_id')
      assert.equal(url.pathname, '/rest/v1/gardens')
      const row = rows.get(owner)
      if (options.method === 'GET') {
        if (this.failReads) throw new Error('offline')
        return Response.json(row && filter === `eq.${owner}` ? [row] : [])
      }

      if (this.failNextWrite) {
        this.failNextWrite = false
        throw new Error('offline before dispatch')
      }
      assert.equal(options.headers.Prefer, 'return=representation')
      const next = JSON.parse(options.body)
      if (options.method === 'POST') {
        assert.equal(next.user_id, owner)
        if (row) return Response.json({ code: '23505' }, { status: 409 })
      } else {
        assert.equal(options.method, 'PATCH')
        assert.equal(filter, `eq.${owner}`)
        assert.equal('user_id' in next, false)
        if (!row || url.searchParams.get('revision') !== `eq.${row.revision}`) return Response.json([])
      }
      const saved = { ...next, user_id: owner }
      rows.set(owner, saved)
      if (this.loseNextResponse) {
        this.loseNextResponse = false
        throw new Error('response lost after write')
      }
      return Response.json([saved], { status: options.method === 'POST' ? 201 : 200 })
    },
  }
  const repository = createGardenRepository({
    url: 'https://garden.example.test',
    key: 'public-key-fixture',
    getSession: async () => ({ data: { session: {
      user: { id: sessionOwner }, access_token: sessionOwner === A ? 'token-a' : 'token-b',
    } } }),
    request: transport.request.bind(transport),
  })
  return {
    rows, repository, transport,
    useAccount(owner) { sessionOwner = owner },
    store(owner = A) {
      return createGardenStore({ repository, userId: owner, isCurrent: () => sessionOwner === owner })
    },
  }
}

function addNote(store, id, text) {
  return store.change(id, plants => {
    const [plant] = plants
    if (plant.notes.some(note => note.id === id)) return { plants, result: true }
    const note = { id, text, date: '2026-12-13' }
    return { plants: [{ ...plant, notes: [note, ...plant.notes] }], result: true }
  })
}

test('loads a new account without creating a row or inspecting old local keys', async (t) => {
  const { store, transport, rows } = setup()
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const attemptedReads = []
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem(key) { attemptedReads.push(key); return JSON.stringify(initial) } },
  })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  const garden = store()
  assert.equal(await garden.start().ready, true)
  assert.deepEqual(garden.getSnapshot().garden, EMPTY)
  assert.equal(rows.size, 0)
  assert.deepEqual(attemptedReads, [])
  assert.equal(transport.requests.length, 1)
})

test('loads existing nested state and restores it in a new store after a fresh login', async () => {
  const { store, rows, useAccount } = setup()
  const date = '2026-12-13'
  const row = fixture(A)
  Object.assign(row.state.plants[0], {
    doneTasks: { 'step:sow': date },
    notes: [{ id: 'existing', text: 'Previous note', date }],
    planting: { mode: 'guided', confirmedOn: date, firstMoisture: 'done' },
    growth: {
      checks: [{ id: 'growth', stepId: 'sprouts', questionId: 'emergence', answer: 'ready', checkedOn: date }],
      skippedActions: {},
    },
    moisture: {
      checks: [{ id: 'check', date, sequence: 1, answer: 'dry' }],
      waterings: [{ id: 'watering', date, sequence: 2 }],
    },
    health: { assessments: [{ id: 'assessment', date }], issues: [{ id: 'issue', date }] },
    harvest: { readyConfirmedOn: date, collections: [{ id: 'collection', date }] },
  })
  rows.set(A, row)
  const first = store()
  const { ready, stop } = first.start()
  assert.equal(await ready, true)
  assert.deepEqual(first.getSnapshot().garden, row.state)
  assert.equal(await addNote(first, 'saved', 'Persistent note'), true)
  stop()
  useAccount(B)
  const other = store(B)
  assert.equal(await other.start().ready, true)
  assert.deepEqual(other.getSnapshot().garden, EMPTY)
  useAccount(A)
  const reloaded = store()
  assert.equal(await reloaded.start().ready, true)
  const expected = structuredClone(row.state)
  expected.plants[0].notes.unshift({ id: 'saved', text: 'Persistent note', date })
  assert.deepEqual(reloaded.getSnapshot().garden, expected)
})

test('read failures and invalid JSONB both block a write until a valid load', async () => {
  const { store, rows, transport } = setup()
  rows.set(A, fixture(A))
  const garden = store()
  transport.failReads = true
  assert.equal(await garden.start().ready, false)
  assert.equal(garden.getSnapshot().garden, null)
  assert.equal(await addNote(garden, 'n1', 'Draft'), false)
  transport.failReads = false
  rows.get(A).state = { version: 2, plants: [{ id: 'invalid' }] }
  assert.equal(await garden.refresh(), false)
  assert.match(garden.getSnapshot().error, /повреждены/)
  assert.equal(await addNote(garden, 'n1', 'Draft'), false)
  assert.deepEqual(rows.get(A).state, { version: 2, plants: [{ id: 'invalid' }] })
  assert.ok(transport.requests.every(({ options }) => options.method === 'GET'))
  rows.set(A, fixture(A))
  assert.equal(await garden.refresh(), true)
})

test('serializes quick actions against the latest confirmed revision', async () => {
  const { store, rows, transport } = setup()
  rows.set(A, fixture(A))
  const firstRevision = rows.get(A).revision
  const garden = store()
  await garden.start().ready
  assert.deepEqual(await Promise.all([addNote(garden, 'n1', 'One'), addNote(garden, 'n2', 'Two')]), [true, true])
  const [, one, two] = transport.requests
  assert.equal(one.url.searchParams.get('revision'), `eq.${firstRevision}`)
  assert.equal(two.url.searchParams.get('revision'), `eq.${JSON.parse(one.options.body).revision}`)
  assert.deepEqual(rows.get(A).state.plants[0].notes.map(note => note.id), ['n2', 'n1'])
})

test('uses INSERT only for an absent garden and never replaces an existing row', async () => {
  const { store, rows, transport } = setup()
  const first = store()
  const other = store()
  await Promise.all([first.start().ready, other.start().ready])
  const insert = (target, key) => target.change(key, () => ({ plants: structuredClone(initial.plants), result: true }))
  assert.equal(await insert(first, 'first'), true)
  const saved = rows.get(A)
  assert.equal(await insert(other, 'second'), false)
  assert.equal(rows.get(A), saved)
  assert.match(other.getSnapshot().problem, /другой вкладке/)
  assert.deepEqual(transport.requests.map(({ options }) => options.method), ['GET', 'GET', 'POST', 'POST'])
})

test('late responses and queued writes for A cannot affect B', async () => {
  const { repository, store, rows, transport, useAccount } = setup()
  rows.set(A, fixture(A))
  const release = Promise.withResolvers()
  const began = Promise.withResolvers()
  const old = createGardenStore({
    repository: {
      read: async () => {
        began.resolve()
        return release.promise
      },
      write: repository.write,
    },
    userId: A,
    isCurrent: () => true,
  })
  const { ready, stop } = old.start()
  await began.promise
  const queued = addNote(old, 'late', 'Never dispatch')
  stop()
  useAccount(B)
  const fresh = store(B)
  assert.equal(await fresh.start().ready, true)
  release.resolve({ status: 'ok', ...rows.get(A) })
  assert.equal(await ready, false)
  assert.equal(await queued, false)
  assert.equal(old.getSnapshot().garden, null)
  assert.deepEqual(fresh.getSnapshot().garden, EMPTY)
  assert.equal(transport.requests.length, 1)
})

test('detects an outdated revision and does not silently replay after a conflict', async () => {
  const { store, rows } = setup()
  rows.set(A, fixture(A))
  const first = store()
  const second = store()
  await Promise.all([first.start().ready, second.start().ready])
  assert.equal(await addNote(first, 'n1', 'First tab'), true)
  assert.equal(await addNote(second, 'n2', 'Draft'), false)
  assert.match(second.getSnapshot().problem, /другой вкладке/)
  assert.equal(second.getSnapshot().garden.plants[0].notes.length, 0)
  assert.deepEqual(rows.get(A).state.plants[0].notes.map(note => note.id), ['n1'])
  assert.equal(await second.refresh(), true)
  assert.equal(await addNote(second, 'n2', 'Draft'), true)
  assert.deepEqual(rows.get(A).state.plants[0].notes.map(note => note.id), ['n2', 'n1'])
})

test('reconciles a lost response and preserves a draft until retry can confirm it', async () => {
  const { store, rows, transport } = setup()
  rows.set(A, fixture(A))
  const garden = store()
  await garden.start().ready
  transport.loseNextResponse = true
  transport.failReads = true
  const draft = 'Text still in the form'
  assert.equal(await addNote(garden, 'draft', draft), false)
  assert.match(garden.getSnapshot().problem, /подтвердить/)
  assert.equal(garden.getSnapshot().garden.plants[0].notes.length, 0)
  transport.failReads = false
  assert.equal(await addNote(garden, 'draft', draft), true)
  assert.equal(await addNote(garden, 'draft', draft), true)
  assert.deepEqual(rows.get(A).state.plants[0].notes.map(note => note.text), [draft])
  assert.equal(transport.requests.filter(({ options }) => options.method === 'PATCH').length, 1)
})

test('does not send an A write with B credentials after the SDK changes user', async () => {
  const { repository, transport, useAccount } = setup()
  useAccount(B)
  const next = { state: EMPTY, revision: crypto.randomUUID() }
  assert.deepEqual(await repository.write(A, null, next, new AbortController().signal), { status: 'error' })
  assert.equal(transport.requests.length, 0)
})

test('a later confirmed action releases a retry whose original write did not commit', async () => {
  const { store, rows, transport } = setup()
  rows.set(A, fixture(A))
  const garden = store()
  await garden.start().ready
  transport.failNextWrite = true
  assert.equal(await addNote(garden, 'n1', 'Keep and retry'), false)
  assert.equal(await addNote(garden, 'n2', 'Saved meanwhile'), true)
  assert.equal(await addNote(garden, 'n1', 'Keep and retry'), true)
  assert.deepEqual(rows.get(A).state.plants[0].notes.map(note => note.id), ['n1', 'n2'])
})

test('ignores a write response delivered after the account changes', async () => {
  const { repository, store, rows, useAccount } = setup()
  rows.set(A, fixture(A))
  const began = Promise.withResolvers()
  const response = Promise.withResolvers()
  let signal
  const old = createGardenStore({
    repository: {
      read: repository.read,
      write: async (_owner, _revision, _next, requestSignal) => {
        signal = requestSignal
        began.resolve()
        return response.promise
      },
    },
    userId: A,
    isCurrent: () => true,
  })
  const { ready, stop } = old.start()
  await ready
  const write = addNote(old, 'late-write', 'Late result')
  await began.promise
  stop()
  useAccount(B)
  const fresh = store(B)
  await fresh.start().ready
  response.resolve({ status: 'ok', state: EMPTY, revision: crypto.randomUUID() })
  assert.equal(signal.aborted, true)
  assert.equal(await write, false)
  assert.deepEqual(old.getSnapshot().garden, initial)
  assert.deepEqual(fresh.getSnapshot().garden, EMPTY)
})
