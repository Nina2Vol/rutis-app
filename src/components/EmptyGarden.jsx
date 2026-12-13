import PlantCharacter from './PlantCharacter'
import { Button } from '@/components/ui/button'
import { navigate } from '@/router'

// Пустое состояние: растений ещё нет.
export default function EmptyGarden() {
  return (
    <section className="empty">
      <PlantCharacter cropId="tomato" status="happy" size={140} />
      <h2>Здесь пока пусто</h2>
      <p className="text-2">Добавь первое растение из набора RUTIS — я подскажу, что делать каждый день.</p>
      <Button className="mt-3 w-full" onClick={() => navigate('/add')}>
        Добавить растение
      </Button>
    </section>
  )
}
