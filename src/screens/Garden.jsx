import BottomNav from '../components/BottomNav'
import EmptyGarden from '../components/EmptyGarden'
import PlantCard from '../components/PlantCard'
import { Badge } from '@/components/ui/badge'
import { todayISO } from '../lib/dates'
import { useStore } from '../store'

export default function Garden() {
  const { plants } = useStore()
  const today = todayISO()

  return (
    <>
      <main className="screen screen--with-nav">
        <header className="page-head page-head--title">
          <h1>Огород</h1>
          {plants.length > 0 && <Badge variant="light">{plants.length}</Badge>}
        </header>

        {plants.length === 0 ? (
          <EmptyGarden />
        ) : (
          <div className="plant-grid">
            {plants.map((p) => (
              <PlantCard key={p.id} plant={p} today={today} />
            ))}
          </div>
        )}
      </main>
      <BottomNav active="garden" />
    </>
  )
}
