import AddPlant from './screens/AddPlant'
import Garden from './screens/Garden'
import Login from './screens/Login'
import Plant from './screens/Plant'
import Today from './screens/Today'
import { Button } from './components/ui/button'
import { useRoute } from './router'
import { useStore } from './store'

export default function App() {
  const { user, restoring, restoreError, restoreSession, saveError } = useStore()
  const route = useRoute()

  if (restoring) return null
  if (restoreError) {
    return (
      <main className="screen">
        <h1>Не удалось восстановить огород</h1>
        <p className="text-2" role="alert">{restoreError}</p>
        <Button type="button" onClick={restoreSession}>Повторить попытку</Button>
      </main>
    )
  }
  if (!user) return <Login />

  let screen = <Today />
  if (route.name === 'add') screen = <AddPlant />
  if (route.name === 'garden') screen = <Garden />
  if (route.name === 'plant') screen = <Plant key={route.id} id={route.id} />

  return (
    <>
      {saveError && (
        <div className="sticky top-0 z-40 mx-auto max-w-[480px] bg-background px-4 py-3" role="alert">
          {saveError}
        </div>
      )}
      {screen}
    </>
  )
}
