import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { createClient } from '@supabase/supabase-js'
import { createElement, StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import { createServer } from 'vite'
import { createAuth, writeRecoveryPassword } from './auth.js'

const ROOT = 'https://nina2vol.github.io/rutis-app/'
const accountA = { id: 'a', email: 'a@example.test', email_confirmed_at: 'confirmed' }
const accountB = { id: 'b', email: 'b@example.test', email_confirmed_at: 'confirmed' }
function session(user, id = user.id) {
  const payload = Buffer.from(JSON.stringify({ session_id: id })).toString('base64url')
  return { user, access_token: `mock-access-token.${payload}.mock-signature`, refresh_token: 'mock-refresh-token' }
}
let server
let App

before(async () => {
  server = await createServer({
    configFile: false,
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  App = (await server.ssrLoadModule('/src/App.jsx')).default
})

after(async () => {
  await server?.close()
})

function mockBrowser(path = '#/garden', values = new Map()) {
  function authKey(key) {
    assert.equal(key, 'rutis:auth:recovery-session', 'Auth must not access the old garden storage')
    return key
  }
  const browser = Object.assign(new EventTarget(), {
    location: { href: new URL(path, ROOT).href },
    history: {
      replaceState(_state, _title, path) {
        browser.location.href = new URL(path, browser.location.href).href
      },
    },
    localStorage: {
      getItem: key => values.get(authKey(key)),
      setItem: (key, value) => values.set(authKey(key), value),
      removeItem: key => values.delete(authKey(key)),
    },
  })

  return browser
}

function mockSupabase(initial = null) {
  let current = initial
  let listener
  const sdk = {
    subscriptions: 0,
    onAuthStateChange(callback) {
      sdk.subscriptions++
      listener = callback
    },
    emit(event, nextSession) {
      current = nextSession
      listener?.(event, nextSession)
    },
    async initialize() {
      return { error: null }
    },
    async getSession() {
      return { data: { session: current }, error: null }
    },
    async signInWithPassword({ email }) {
      const user = email === accountA.email ? accountA : accountB
      const next = session(user)
      sdk.emit('SIGNED_IN', next)
      return { data: { session: next }, error: null }
    },
    async signOut(options) {
      assert.deepEqual(options, { scope: 'local' })
      sdk.emit('SIGNED_OUT', null)
      return { error: null }
    },
  }
  return sdk
}

function markup(auth) {
  return renderToString(createElement(StrictMode, null, createElement(App, { auth })))
}

test('restores a Supabase session on reload and subscribes to the SDK once', async () => {
  const sdk = mockSupabase(session(accountA))
  const browser = mockBrowser()
  const auth = createAuth(sdk, browser)

  assert.match(markup(auth), /Проверяем сеанс/)
  const unsubscribe = auth.subscribe(() => {})
  unsubscribe()
  const stop = auth.subscribe(() => {})
  await auth.ready
  stop()

  assert.equal(sdk.subscriptions, 1)
  assert.match(markup(auth), /a@example.test/)
  assert.doesNotMatch(markup(auth), /mock-access-token|mock-refresh-token/)
  assert.equal(browser.location.href, ROOT + '#/garden')
  assert.equal(auth.getSnapshot().phase, 'signed-in')
})

test('signs in, signs out and signs in as B without showing A or a local garden', async () => {
  const auth = createAuth(mockSupabase(), mockBrowser('#/plant/old-plant'))
  await auth.ready
  assert.match(markup(auth), /Вход в RUTIS/)
  await auth.signIn(accountA.email, 'mock-password')
  assert.match(markup(auth), /a@example.test/)
  await auth.signOut()
  assert.match(markup(auth), /Вход в RUTIS/)
  assert.doesNotMatch(markup(auth), /a@example.test/)
  await auth.signIn(accountB.email, 'mock-other-password')
  assert.match(markup(auth), /b@example.test/)
  assert.doesNotMatch(markup(auth), /a@example.test|Секретное растение A|old-plant/)
})

test('shows controlled errors for incorrect credentials and an unconfirmed email', async () => {
  const sdk = mockSupabase()
  const auth = createAuth(sdk, mockBrowser())
  await auth.ready
  for (const [code, message] of [
    ['invalid_credentials', 'Проверьте email и пароль.'],
    ['email_not_confirmed', 'Подтвердите email по ссылке из письма, затем войдите снова.'],
  ]) {
    sdk.signInWithPassword = async () => ({ error: { code, message: 'raw token mock-access-token' } })
    assert.deepEqual(await auth.signIn(accountA.email, 'mock-password'), { error: message })
    assert.equal(auth.getSnapshot().phase, 'signed-out')
  }
})

test('requests signup and reset emails using the GitHub Pages project root', async () => {
  const sdk = mockSupabase()
  sdk.signUp = async ({ email, password, options }) => {
    assert.equal(email, accountA.email)
    assert.equal(password, 'mock-password')
    assert.equal(options.emailRedirectTo, ROOT + '?auth=confirm')
    return { data: { session: null }, error: null }
  }
  sdk.resetPasswordForEmail = async (email, options) => {
    assert.equal(email, accountA.email)
    assert.equal(options.redirectTo, ROOT + '?auth=recovery')
    return { error: null }
  }
  const auth = createAuth(sdk, mockBrowser())
  await auth.ready
  assert.match((await auth.signUp(accountA.email, 'mock-password')).notice, /письмо/)
  assert.equal(auth.getSnapshot().phase, 'signed-out')
  assert.match((await auth.requestPasswordReset(accountA.email)).notice, /в этом же браузере/)
})

test('exchanges a confirmation code before showing the signed-in account', async () => {
  const sdk = mockSupabase(session(accountA))
  const browser = mockBrowser('?auth=confirm&code=mock-code&sb_flow_id=mock-flow#/garden')
  const gate = Promise.withResolvers()
  sdk.exchangeCodeForSession = async (code, options) => {
    assert.equal(code, 'mock-code')
    assert.deepEqual(options, { flowId: 'mock-flow' })
    assert.equal(browser.location.href, ROOT)
    await gate.promise
    sdk.emit('SIGNED_IN', session(accountB))
    return { data: { session: session(accountB) }, error: null }
  }
  const auth = createAuth(sdk, browser)
  assert.match(markup(auth), /Проверяем сеанс/)
  assert.doesNotMatch(markup(auth), /Ваш аккаунт|a@example.test|b@example.test|mock-code/)
  gate.resolve()
  await auth.ready
  assert.match(markup(auth), /b@example.test/)
  assert.doesNotMatch(markup(auth), /a@example.test/)
})

test('honors PASSWORD_RECOVERY, retains the form on reload, and leaves it after a password update', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const sdk = mockSupabase(session(accountA))
  const browser = mockBrowser('?auth=recovery&code=mock-recovery#/garden')
  sdk.exchangeCodeForSession = async code => {
    assert.equal(code, 'mock-recovery')
    sdk.emit('PASSWORD_RECOVERY', session(accountB))
    return { data: { session: session(accountB) }, error: null }
  }
  const auth = createAuth(sdk, browser)
  assert.match(markup(auth), /Проверяем сеанс/)
  await auth.ready
  assert.equal(browser.location.href, ROOT)
  assert.match(markup(auth), /Новый пароль/)
  assert.doesNotMatch(markup(auth), /Ваш аккаунт|a@example.test|mock-recovery|mock-access-token/)

  const reloaded = createAuth(mockSupabase(session(accountB)), browser, async (token, password) => {
    assert.equal(token, session(accountB).access_token)
    assert.equal(password, 'mock-new-password')
    return null
  })
  await reloaded.ready
  assert.equal(reloaded.getSnapshot().phase, 'recovery')
  assert.deepEqual(await reloaded.updatePassword('mock-new-password'), {})
  assert.match(markup(reloaded), /Пароль обновлён/)
  assert.doesNotMatch(markup(reloaded), /Новый пароль/)

  const afterSuccess = createAuth(mockSupabase(session(accountB)), browser)
  await afterSuccess.ready
  assert.equal(afterSuccess.getSnapshot().phase, 'signed-in')
  assert.doesNotMatch(markup(afterSuccess), /Пароль обновлён|Новый пароль/)

  t.mock.timers.tick(1000)
  assert.match(markup(reloaded), /Пароль обновлён/)
  t.mock.timers.tick(4000)
  assert.doesNotMatch(markup(reloaded), /Пароль обновлён/)
})

test('dismisses the password update notice on navigation to the garden or planting', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const path of ['#/garden', '#/add']) {
    const browser = mockBrowser('')
    const sdk = mockSupabase()
    const auth = createAuth(sdk, browser, async () => null)
    await auth.ready
    sdk.emit('PASSWORD_RECOVERY', session(accountA))
    await auth.updatePassword('mock-new-password')
    assert.match(markup(auth), /Пароль обновлён/)

    browser.location.href = ROOT + path
    browser.dispatchEvent(new Event('hashchange'))
    assert.doesNotMatch(markup(auth), /Пароль обновлён/)
    assert.equal(auth.getSnapshot().phase, 'signed-in')

    browser.location.href = ROOT
    browser.dispatchEvent(new Event('hashchange'))
    assert.doesNotMatch(markup(auth), /Пароль обновлён/)
  }
})

test('blocks a stale session on expired fragment links and failed code exchanges', async () => {
  for (const path of [
    '?auth=recovery#error=access_denied&error_code=otp_expired&error_description=private',
    '?auth=recovery&code=expired',
    '?auth=recovery',
    '#access_token=mock-access-token&refresh_token=mock-refresh-token&type=recovery',
  ]) {
    const browser = mockBrowser(path)
    const sdk = mockSupabase(session(accountA))
    sdk.exchangeCodeForSession = async () => ({ error: { code: 'otp_expired' } })
    const auth = createAuth(sdk, browser)
    await auth.ready
    assert.equal(browser.location.href, ROOT)
    assert.equal(auth.getSnapshot().phase, 'link-error')
    assert.match(markup(auth), /Ссылка недействительна или устарела/)
    assert.doesNotMatch(markup(auth), /Ваш аккаунт|a@example.test|private|mock-access-token/)
  }
})

test('a session change from A to B closes the old recovery form', async () => {
  const sdk = mockSupabase(session(accountA))
  const auth = createAuth(sdk, mockBrowser())
  await auth.ready
  sdk.emit('PASSWORD_RECOVERY', session(accountA))
  assert.match(markup(auth), /Новый пароль/)
  sdk.emit('SIGNED_IN', session(accountB))
  assert.match(markup(auth), /b@example.test/)
  assert.doesNotMatch(markup(auth), /Новый пароль|a@example.test/)
  assert.ok((await auth.updatePassword('mock-new-password')).error)
})

test('only the exact recovery session is held in recovery when opening a new tab', async () => {
  const markers = new Map()
  const sdk = mockSupabase()
  const first = createAuth(sdk, mockBrowser('#/', markers))
  await first.ready
  sdk.emit('PASSWORD_RECOVERY', session(accountA, 'a-recovery'))
  const recoveryTab = createAuth(mockSupabase(session(accountA, 'a-recovery')), mockBrowser('#/', markers))
  await recoveryTab.ready
  assert.equal(recoveryTab.getSnapshot().phase, 'recovery')
  const normalTab = createAuth(mockSupabase(session(accountA, 'a-login')), mockBrowser('#/', markers))
  await normalTab.ready
  assert.equal(normalTab.getSnapshot().phase, 'signed-in')
  assert.deepEqual([...markers.values()], ['a-recovery'])
})

test('a session switch during the password request cannot change its bearer token', async () => {
  const sdk = mockSupabase()
  const auth = createAuth(sdk, mockBrowser(), (token, password) =>
    writeRecoveryPassword('https://auth.example.test', 'mock-key', token, password, async (url, options) => {
      assert.equal(url.href, 'https://auth.example.test/auth/v1/user')
      assert.equal(options.method, 'PUT')
      assert.equal(options.headers.Authorization, `Bearer ${session(accountA).access_token}`)
      assert.deepEqual(JSON.parse(options.body), { password: 'mock-new-password' })
      sdk.emit('SIGNED_IN', session(accountB))
      return Response.json({})
    }),
  )
  await auth.ready
  sdk.emit('PASSWORD_RECOVERY', session(accountA))
  assert.deepEqual(await auth.updatePassword('mock-new-password'), {})
  assert.equal(auth.getSnapshot().user.id, accountB.id)
  assert.equal(auth.getSnapshot().notice, undefined)
})

test('the installed SDK exchanges a recovery verifier and rejects a replay', async () => {
  const sdkStorage = new Map()
  let challenge
  let exchanges = 0
  const endpoint = 'https://auth.example.test'
  const client = createClient(endpoint, 'mock-publishable-key', {
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      skipAutoInitialize: true,
      autoRefreshToken: false,
      storage: {
        getItem: key => sdkStorage.get(key) ?? null,
        setItem: (key, value) => sdkStorage.set(key, value),
        removeItem: key => sdkStorage.delete(key),
      },
    },
    global: {
      async fetch(rawUrl, options) {
        const url = new URL(rawUrl)
        const body = JSON.parse(options.body)
        assert.equal(url.origin, endpoint)
        if (url.pathname === '/auth/v1/recover') {
          assert.equal(url.searchParams.get('redirect_to'), 'http://localhost:5173/?auth=recovery')
          assert.equal(body.code_challenge_method, 's256')
          challenge = body.code_challenge
          return Response.json({})
        }
        assert.equal(url.pathname, '/auth/v1/token')
        assert.equal(url.searchParams.get('grant_type'), 'pkce')
        assert.equal(body.auth_code, 'mock-code')
        assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'), challenge)
        exchanges++
        return Response.json({ ...session(accountA, 'server-recovery'), token_type: 'bearer', expires_in: 3600 })
      },
    },
  })

  const beforeEmail = createAuth(client.auth, mockBrowser('http://localhost:5173/#/garden'))
  await beforeEmail.ready
  assert.ok((await beforeEmail.requestPasswordReset(accountA.email)).notice)
  let recoveryEvent = false
  const { data: { subscription } } = client.auth.onAuthStateChange(event => {
    if (event === 'PASSWORD_RECOVERY') recoveryEvent = true
  })
  const callback = 'http://localhost:5173/?auth=recovery&code=mock-code'
  const browser = mockBrowser(callback)
  const recovered = createAuth(client.auth, browser)
  assert.equal(recovered.getSnapshot().phase, 'loading')
  await recovered.ready
  assert.equal(recoveryEvent, true)
  assert.equal(recovered.getSnapshot().phase, 'recovery')
  assert.equal(browser.location.href, 'http://localhost:5173/')

  const replay = createAuth(client.auth, mockBrowser(callback))
  await replay.ready
  assert.equal(replay.getSnapshot().phase, 'link-error')
  assert.equal(exchanges, 1)
  subscription.unsubscribe()
})
