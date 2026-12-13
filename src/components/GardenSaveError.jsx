import { Button } from '@/components/ui/button'
import { useStore } from '../store'

export default function GardenSaveError({ children }) {
  const { problem, error, refresh, loading } = useStore()
  return (
    <div role="alert">
      <p>{error || problem || children}</p>
      {(error || problem) && (
        <Button type="button" variant="link" disabled={loading} onClick={refresh}>
          Загрузить свежую версию
        </Button>
      )}
    </div>
  )
}
