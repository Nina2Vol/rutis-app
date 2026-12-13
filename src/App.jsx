import { useState, useRef, useSyncExternalStore } from 'react'
import AddPlant from './screens/AddPlant'
import Garden from './screens/Garden'
import Plant from './screens/Plant'
import Today from './screens/Today'
import { StoreProvider, useStore } from './store'
import { useRoute } from './router'
import Login from './screens/Login'
import { Button } from './components/ui/button'

function GardenRoutes({ notice }) {
  const { garden, loading, error, problem, refresh, user, logout } = useStore()
  const route = useRoute()
  const signingOut = useRef(false)
  const [pending, setPending] = useState(false)
  const [logoutError, setLogoutError] = useState(null)

  async function signOut() {
    if (signingOut.current) return
    signingOut.current = true
    setPending(true)
    setLogoutError(null)
    try {
      const result = await logout()
      setLogoutError(result.error)
    } catch {
      setLogoutError('Не удалось выйти. Проверьте подключение и попробуйте снова.')
    } finally {
      signingOut.current = false
      setPending(false)
    }
  }

  if (!garden) {
    return (
      <main className="screen">
        <p className="text-2 break-all">{user}</p>
        {notice && <p role="status">{notice}</p>}
        {loading && <p role="status">Загружаем огород…</p>}
        {error && <p role="alert">{error}</p>}
        {error && <Button type="button" onClick={refresh}>Повторить загрузку</Button>}
        {logoutError && <p role="alert">{logoutError}</p>}
        <Button type="button" disabled={pending} onClick={signOut}>Выйти</Button>
      </main>
    )
  }

  let screen = <Today onLogout={signOut} logoutPending={pending} />
  if (route.name === 'garden') screen = <Garden />
  if (route.name === 'add') screen = <AddPlant />
  if (route.name === 'plant') screen = <Plant key={route.id} id={route.id} />

  return (
    <>
      {(problem || error || logoutError) && (
        <div className="sticky top-0 z-40 mx-auto max-w-[480px] bg-background px-4 py-3" role="alert">
          <p>{error || problem || logoutError}</p>
          {(error || problem) && (
            <Button type="button" variant="link" disabled={loading} onClick={refresh}>
              Загрузить свежую версию
            </Button>
          )}
        </div>
      )}
      {notice && <p className="mx-auto max-w-[480px] px-4" role="status">{notice}</p>}
      {screen}
    </>
  )
}

export default function App({ auth, repository }) {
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
  if (state.phase === 'signed-in') {
    return (
      <StoreProvider key={state.user.id} auth={auth} user={state.user} repository={repository}>
        <GardenRoutes notice={state.notice} />
      </StoreProvider>
    )
  }

  const recovery = state.phase === 'recovery'
  return <Login key={recovery ? state.user.id : state.phase} auth={auth} recovery={recovery} linkError={state.error} />
}
