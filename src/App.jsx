import { useState, useRef, useSyncExternalStore } from 'react'
import Login from './screens/Login'
import { Button } from './components/ui/button'

function Account({ auth, user, notice }) {
  const running = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(null)

  async function logout() {
    if (running.current) return
    running.current = true
    setPending(true)
    setError(null)
    try {
      const result = await auth.signOut()
      setError(result.error)
    } catch {
      setError('Не удалось выйти. Проверьте подключение и попробуйте снова.')
    } finally {
      running.current = false
      setPending(false)
    }
  }

  return (
    <main className="screen">
      <h1>Ваш аккаунт</h1>
      <p className="text-2 break-all">{user.email}</p>
      {notice && <p role="status">{notice}</p>}
      <p className="text-2">Огород станет доступен после подключения облачного хранения.</p>
      {error && <p role="alert">{error}</p>}
      <Button type="button" disabled={pending} onClick={logout}>
        {pending ? 'Выходим…' : 'Выйти'}
      </Button>
    </main>
  )
}

export default function App({ auth }) {
  const state = useSyncExternalStore(auth.subscribe, auth.getSnapshot, auth.getSnapshot)

  if (state.phase === 'loading') {
    return <main className="screen"><p role="status">Проверяем сеанс…</p></main>
  }
  if (state.phase === 'unavailable') {
    return (
      <main className="screen">
        <h1>Вход недоступен</h1>
        <p role="alert">{state.error}</p>
        <Button type="button" onClick={() => window.location.reload()}>Обновить страницу</Button>
      </main>
    )
  }
  // The garden routes remain disconnected until they have an account-scoped data source.
  if (state.phase === 'signed-in') {
    return <Account key={state.user.id} auth={auth} user={state.user} notice={state.notice} />
  }

  const recovery = state.phase === 'recovery'
  return <Login key={recovery ? state.user.id : state.phase} auth={auth} recovery={recovery} linkError={state.error} />
}
