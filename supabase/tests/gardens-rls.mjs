import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

function env(name) {
  const value = process.env[name]
  assert.ok(value, `Set ${name} to run this test`)
  return value
}

const projectUrl = new URL(env('VITE_SUPABASE_URL'))
const publishableKey = env('VITE_SUPABASE_PUBLISHABLE_KEY')
assert.equal(projectUrl.protocol, 'https:', 'Use the HTTPS URL of the Supabase test project')
assert.ok(publishableKey.startsWith('sb_publishable_'), 'Use a Supabase publishable key')

async function request(path, { method = 'GET', token, body, prefer } = {}) {
  const headers = { apikey: publishableKey }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (prefer) headers.Prefer = prefer

  const response = await fetch(new URL(path, projectUrl), {
    method,
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  const data = response.headers.get('content-type')?.includes('application/json')
    ? await response.json()
    : null
  return { status: response.status, data }
}

async function signIn(account) {
  const { status, data } = await request('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: {
      email: env(`RUTIS_RLS_EMAIL_${account}`),
      password: env(`RUTIS_RLS_PASSWORD_${account}`),
    },
  })
  if (status !== 200) {
    const knownCodes = [
      'invalid_credentials',
      'email_not_confirmed',
      'email_provider_disabled',
      'provider_disabled',
      'user_banned',
      'over_request_rate_limit',
      'captcha_failed',
    ]
    const errorCode = [data?.error_code, data?.code].find(code => knownCodes.includes(code))
    throw new Error(`Sign-in failed for test account ${account} (HTTP ${status}, ${errorCode ?? 'unknown_auth_error'})`)
  }
  assert.ok(data?.user?.id && data.access_token, `No user session for test account ${account}`)
  assert.ok(data.user.email_confirmed_at, `Email is not confirmed for test account ${account}`)
  return { id: data.user.id, token: data.access_token }
}

function gardens({ account, owner, revision, method = 'GET', body } = {}) {
  const query = new URLSearchParams({ select: 'user_id,state,revision' })
  if (owner) query.set('user_id', `eq.${owner}`)
  if (revision) query.set('revision', `eq.${revision}`)
  return request(`/rest/v1/gardens?${query}`, {
    method,
    body,
    token: account?.token,
    prefer: method === 'GET' ? undefined : 'return=representation',
  })
}

function expectRows(response, status, count, label) {
  assert.equal(response.status, status, label)
  assert.ok(Array.isArray(response.data), `${label}: expected an array of rows`)
  assert.equal(response.data.length, count, label)
  return response.data
}

function expectForbidden(response, label) {
  assert.equal(response.status, 403, label)
  assert.equal(response.data?.code, '42501', label)
}

const a = await signIn('A')
const b = await signIn('B')
assert.notEqual(a.id, b.id, 'Use two different test accounts')

for (const account of [a, b]) {
  expectRows(await gardens({ account, owner: account.id }), 200, 0,
    'Use fresh test accounts with no existing gardens')
}

const emptyGarden = { version: 2, plants: [] }
const gardenA = { user_id: a.id, state: emptyGarden, revision: randomUUID() }
const gardenB = { user_id: b.id, state: emptyGarden, revision: randomUUID() }

// Test before B has a row, so a primary-key conflict cannot explain the denial.
expectForbidden(await gardens({ account: a, method: 'POST', body: gardenB }),
  'A cannot insert a garden for B')
expectRows(await gardens({ account: b, owner: b.id }), 200, 0,
  'B still has no garden after A’s insert attempt')

const invalidStates = [
  [],
  {},
  { ...emptyGarden, version: '2' },
  { ...emptyGarden, version: 1 },
  { version: 2 },
  { version: 2, plants: {} },
]
for (const invalidState of invalidStates) {
  const response = await gardens({ account: a, method: 'POST', body: { ...gardenA, state: invalidState } })
  assert.equal(response.status, 400, 'Invalid garden must be rejected')
  assert.equal(response.data?.code, '23514', 'Expected the v2 CHECK constraint to reject the state')
}

const [insertedA] = expectRows(await gardens({ account: a, method: 'POST', body: gardenA }),
  201, 1, 'A can create their own garden')
assert.deepEqual(insertedA, gardenA)

const [readA] = expectRows(await gardens({ account: a, owner: a.id }),
  200, 1, 'A can read their own garden')
assert.deepEqual(readA, gardenA)

expectForbidden(await gardens({ account: a, owner: a.id, method: 'PATCH', body: { user_id: b.id } }),
  'A cannot transfer their garden to B')
const [afterTransfer] = expectRows(await gardens({ account: a, owner: a.id }),
  200, 1, 'A retains their garden after the transfer attempt')
assert.deepEqual(afterTransfer, gardenA)

const update = { state: { ...emptyGarden, rls_test_marker: 'updated' }, revision: randomUUID() }
for (const [label, attempt] of [
  ['read', {}],
  ['insert', { method: 'POST', body: gardenB }],
  ['update', { owner: a.id, method: 'PATCH', body: update }],
]) {
  const { status } = await gardens(attempt)
  assert.ok(status === 401 || status === 403, `Anonymous ${label} must be denied (HTTP ${status})`)
}
const [afterAnonymousUpdate] = expectRows(await gardens({ account: a, owner: a.id }),
  200, 1, 'A retains their garden after the anonymous requests')
assert.deepEqual(afterAnonymousUpdate, gardenA)
expectRows(await gardens({ account: b, owner: b.id }), 200, 0,
  'B still has no garden after the anonymous insert attempt')

const [insertedB] = expectRows(await gardens({ account: b, method: 'POST', body: gardenB }),
  201, 1, 'B can create their own garden')
assert.deepEqual(insertedB, gardenB)

expectRows(await gardens({ account: b, owner: a.id }), 200, 0, 'B cannot read A’s garden')
const [readB] = expectRows(await gardens({ account: b }), 200, 1, 'B sees only their own row without filters')
assert.deepEqual(readB, gardenB)

expectRows(await gardens({ account: b, owner: a.id, method: 'PATCH', body: update }),
  200, 0, 'B cannot update A’s garden')
const [afterForeignUpdate] = expectRows(await gardens({ account: a, owner: a.id }),
  200, 1, 'A’s row is still readable after B’s attempt')
assert.deepEqual(afterForeignUpdate, gardenA)

const saved = await gardens({
  account: a, owner: a.id, revision: gardenA.revision, method: 'PATCH', body: update,
})
const [updatedA] = expectRows(saved, 200, 1, 'A can update their own garden with its current revision')
assert.deepEqual(updatedA, { ...gardenA, ...update })
const stale = await gardens({
  account: a, owner: a.id, revision: gardenA.revision, method: 'PATCH',
  body: { state: emptyGarden, revision: randomUUID() },
})
expectRows(stale, 200, 0, 'A stale revision updates zero rows')
const [finalA] = expectRows(await gardens({ account: a, owner: a.id }), 200, 1, 'A can read the final revision')
assert.deepEqual(finalA, updatedA)

console.log('Passed: garden ownership, anonymous access, JSONB validation and revision checks')
