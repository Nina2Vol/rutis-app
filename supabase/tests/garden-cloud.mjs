import { randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { createGardenRepository } from '../../src/lib/garden-cloud.js'

const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
const markerField = 'rutis_test_cloud_probe'
const signal = AbortSignal.timeout(60000)

function check(condition, message) {
  if (!condition) throw new Error(message)
}

async function signIn(label) {
  const email = process.env[`RUTIS_RLS_EMAIL_${label}`]
  const password = process.env[`RUTIS_RLS_PASSWORD_${label}`]
  check(email && password, `Missing credentials for account ${label}`)
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  check(!error && data.session?.user?.email_confirmed_at, `Sign-in failed for account ${label}`)
  return { client, id: data.session.user.id }
}

function repository(account) {
  return createGardenRepository({ url, key, getSession: () => account.client.auth.getSession() })
}

async function verifyNoAccess(account, owner) {
  const { data, error } = await account.client.from('gardens').select('user_id').eq('user_id', owner)
  check(!error && Array.isArray(data) && data.length === 0, 'Account B could not verify isolation')
}

try {
  check(process.env.RUTIS_ALLOW_TEST_GARDEN_WRITE === '1',
    'Use explicit write opt-in with disposable accounts or prior approval')
  check(url === 'https://qyndjcfrrulovahjypvj.supabase.co' &&
    /^sb_publishable_[A-Za-z0-9_-]+$/.test(key ?? ''), 'Configure the RUTIS test project and publishable key')
  const [a, b] = await Promise.all([signIn('A'), signIn('B')])
  check(a.id !== b.id, 'Use separate test accounts')
  const store = repository(a)
  const before = await store.read(a.id, signal)
  check(before.status === 'ok' && before.revision && !Object.hasOwn(before.state, markerField),
    'Use a disposable test account A with an existing valid garden and no probe marker')
  const probeRevision = randomUUID()
  try {
    const saved = await store.write(a.id, before.revision, {
      revision: probeRevision,
      state: { ...before.state, [markerField]: probeRevision },
    }, signal)
    check(saved.status === 'ok', 'Cloud save was not confirmed')
    const after = await repository(a).read(a.id, signal)
    check(after.status === 'ok' && after.revision === probeRevision &&
      after.state[markerField] === probeRevision, 'A fresh adapter did not restore the saved revision')
    await verifyNoAccess(b, a.id)
  } finally {
    const cleanupSignal = AbortSignal.timeout(30000)
    const current = await store.read(a.id, cleanupSignal)
    check(current.status === 'ok', 'Check the probe marker in Dashboard after the failed cleanup read')
    if (current.revision === probeRevision) {
      const restored = await store.write(a.id, probeRevision, {
        revision: randomUUID(), state: before.state,
      }, cleanupSignal)
      check(restored.status === 'ok', 'Probe cleanup could not be confirmed')
    } else {
      check(current.state[markerField] !== probeRevision, 'Garden changed during the probe; marker left intact')
    }
  }
  console.log('Passed: cloud write, fresh adapter read, B cannot read A, and probe cleanup')
} catch (error) {
  // All expected diagnostics above are fixed strings. SDK/network errors are not printed.
  console.error(error instanceof Error && error.name === 'Error' &&
    /^(Missing credentials|Sign-in failed|Use |Configure |Cloud save|A fresh adapter|Account B|Check the probe|Probe cleanup|Garden changed)/.test(error.message)
    ? error.message
    : 'Integration test failed unexpectedly.')
  process.exitCode = 1
}
