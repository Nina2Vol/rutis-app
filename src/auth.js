const RECOVERY_SESSION = 'rutis:auth:recovery-session'
const LINK_ERROR = 'Ссылка недействительна или устарела. Откройте свежее письмо в браузере, из которого отправили запрос.'
const PASSWORD_UPDATED = 'Пароль обновлён.'
const PASSWORD_NOTICE_MS = 5000

function authMessage(error, fallback) {
  switch (error?.code) {
    case 'email_not_confirmed':
      return 'Подтвердите email по ссылке из письма, затем войдите снова.'
    case 'invalid_credentials':
      return 'Проверьте email и пароль.'
    case 'weak_password':
      return 'Пароль не соответствует требованиям. Попробуйте более длинный пароль.'
    case 'same_password':
      return 'Новый пароль должен отличаться от предыдущего.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Слишком много попыток. Попробуйте немного позже.'
    case 'email_address_not_authorized':
      return 'Сервис отправки писем не поддерживает этот адрес. Обратитесь к администратору.'
    default:
      return fallback
  }
}

function takeCallback(browser) {
  const url = new URL(browser.location.href)
  const fragment = new URLSearchParams(url.hash.slice(1))
  const fields = ['code', 'sb_flow_id', 'error', 'error_code', 'error_description', 'access_token', 'refresh_token']
  const hasAuthFields = params => fields.some(field => params.has(field))
  const isRoute = url.hash.startsWith('#/')
  if (!url.searchParams.has('auth') && !hasAuthFields(url.searchParams) &&
      (isRoute || !hasAuthFields(fragment))) return null

  browser.history.replaceState(browser.history.state, '', url.pathname)
  const invalid = [url.searchParams, fragment].some(params =>
    ['error', 'error_code', 'error_description', 'access_token', 'refresh_token'].some(field => params.has(field)),
  )
  return {
    code: invalid ? null : url.searchParams.get('code'),
    flowId: url.searchParams.get('sb_flow_id'),
    mode: url.searchParams.get('auth'),
  }
}

// This identifier correlates SDK sessions across token refreshes and tabs.
// The SDK session remains the source of the authenticated user.
function sessionId(session) {
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(payload)).session_id ?? null
  } catch {
    return null
  }
}

export async function writeRecoveryPassword(url, key, accessToken, password, request = fetch) {
  // Pin the request to the session already checked by the recovery form.
  const response = await request(new URL('/auth/v1/user', url), {
    method: 'PUT',
    headers: {
      apikey: key,
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ password }),
    redirect: 'error',
  })
  if (response.ok) return null
  const error = await response.json().catch(() => null)
  return { code: error?.error_code ?? error?.code }
}

export function createAuth(auth, browser, writePassword) {
  let snapshot = { phase: 'loading', user: null }
  let activeSessionId = null
  let recoverySessionId = null
  let stopPasswordNotice
  const listeners = new Set()

  function publish(next) {
    stopPasswordNotice?.()
    stopPasswordNotice = undefined
    snapshot = next
    if (next.notice === PASSWORD_UPDATED) {
      const dismiss = () => publish({ ...next, notice: undefined })
      const timer = setTimeout(dismiss, PASSWORD_NOTICE_MS)
      browser.addEventListener('hashchange', dismiss)
      stopPasswordNotice = () => {
        clearTimeout(timer)
        browser.removeEventListener('hashchange', dismiss)
      }
    }
    for (const listener of listeners) listener()
  }

  function isRecoverySession(id) {
    if (!id) return false
    try {
      return browser.localStorage.getItem(RECOVERY_SESSION) === id
    } catch {
      return recoverySessionId === id
    }
  }

  function markRecovery(id, recovering) {
    if (!id) return
    if (recovering) recoverySessionId = id
    else if (recoverySessionId === id) recoverySessionId = null
    try {
      if (recovering) browser.localStorage.setItem(RECOVERY_SESSION, id)
      else if (isRecoverySession(id)) browser.localStorage.removeItem(RECOVERY_SESSION)
    } catch {
      // The active tab can still use the in-memory marker.
    }
  }

  function applySession(session, recovery = false, notice) {
    const user = session?.user
    if (!user?.id || !user.email_confirmed_at || user.is_anonymous) {
      activeSessionId = null
      publish({ phase: 'signed-out', user: null, notice })
      return
    }

    const id = sessionId(session)
    if (recovery) markRecovery(id, true)
    const recovering = recovery || isRecoverySession(id)
    activeSessionId = id
    publish({
      phase: recovering ? 'recovery' : 'signed-in',
      user: { id: user.id, email: user.email },
      notice,
    })
  }

  function redirectTo(mode) {
    const url = new URL('./', browser.location.href)
    url.searchParams.set('auth', mode)
    return url.href
  }

  async function start() {
    let callback
    try {
      callback = takeCallback(browser)
      if (!auth) {
        publish({ phase: 'unavailable', user: null, error: 'Supabase не настроен. Обратитесь к администратору.' })
        return
      }

      // The SDK subscription lives for the lifetime of the app, outside React.
      auth.onAuthStateChange((event, session) => {
        if (event === 'INITIAL_SESSION') return
        if (snapshot.phase === 'loading' || snapshot.phase === 'link-error') {
          if (event === 'PASSWORD_RECOVERY') markRecovery(sessionId(session), true)
          return
        }
        applySession(session, event === 'PASSWORD_RECOVERY')
      })
      const initialization = await auth.initialize()
      if (initialization.error) throw initialization.error
      if (callback) {
        if (callback.code) {
          const { data, error } = await auth.exchangeCodeForSession(
            callback.code,
            callback.flowId ? { flowId: callback.flowId } : undefined,
          )
          const session = data?.session
          const recovery = data?.redirectType === 'recovery' ||
            isRecoverySession(sessionId(session))
          if (!error && session?.user?.id && (callback.mode !== 'recovery' || recovery)) {
            applySession(session, recovery, recovery ? undefined : 'Email подтверждён.')
            return
          }
        }
        publish({ phase: 'link-error', user: null, error: LINK_ERROR })
        return
      }

      const { data, error } = await auth.getSession()
      if (error) throw error
      applySession(data.session)
    } catch {
      publish(callback
        ? { phase: 'link-error', user: null, error: LINK_ERROR }
        : { phase: 'unavailable', user: null, error: 'Не удалось восстановить сеанс. Обновите страницу и попробуйте снова.' })
    }
  }

  async function signIn(email, password) {
    const { data, error } = await auth.signInWithPassword({ email, password })
    if (error) return { error: authMessage(error, 'Не удалось войти. Попробуйте снова.') }
    if (!data.session?.user?.email_confirmed_at) {
      return { error: authMessage({ code: 'email_not_confirmed' }) }
    }
    applySession(data.session)
    return {}
  }

  async function signUp(email, password) {
    const { data, error } = await auth.signUp({
      email,
      password,
      options: { emailRedirectTo: redirectTo('confirm') },
    })
    if (error) return { error: authMessage(error, 'Не удалось зарегистрироваться. Попробуйте снова.') }
    if (data.session?.user?.email_confirmed_at) applySession(data.session)
    return { notice: 'Если регистрация доступна для этого адреса, придёт письмо с подтверждением. Проверьте почту.' }
  }

  async function requestPasswordReset(email) {
    const { error } = await auth.resetPasswordForEmail(email, { redirectTo: redirectTo('recovery') })
    if (error) return { error: authMessage(error, 'Не удалось отправить письмо. Попробуйте снова.') }
    return { notice: 'Если аккаунт существует, придёт письмо. Откройте ссылку в этом же браузере.' }
  }

  async function updatePassword(password) {
    if (snapshot.phase !== 'recovery') return { error: LINK_ERROR }
    const userId = snapshot.user.id
    const id = activeSessionId
    const current = await auth.getSession()
    if (current.error || current.data.session?.user?.id !== userId ||
        sessionId(current.data.session) !== id || !isRecoverySession(id) ||
        snapshot.phase !== 'recovery' || activeSessionId !== id) return { error: LINK_ERROR }
    const error = await writePassword(current.data.session.access_token, password)
    if (error) return { error: authMessage(error, 'Не удалось изменить пароль. Попробуйте ещё раз или запросите новую ссылку.') }
    markRecovery(id, false)
    if (snapshot.phase === 'recovery' && activeSessionId === id) {
      publish({ phase: 'signed-in', user: snapshot.user, notice: PASSWORD_UPDATED })
    }
    return {}
  }

  async function signOut() {
    const id = activeSessionId
    const { error } = await auth.signOut({ scope: 'local' })
    if (error) return { error: authMessage(error, 'Не удалось выйти. Попробуйте снова.') }
    markRecovery(id, false)
    applySession(null)
    return {}
  }

  const ready = start()
  return {
    ready,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    signIn,
    signUp,
    requestPasswordReset,
    updatePassword,
    signOut,
  }
}
