import PlantCharacter from './PlantCharacter'
import StatusChip from './StatusChip'
import { getCrop } from '../data/crops'
import { getStatus } from '../lib/care'
import { dayNumber } from '../lib/dates'
import { navigate } from '../router'

export default function PlantCard({ plant, today }) {
  const status = getStatus(plant, today)
  const crop = getCrop(plant.cropId)
  return (
    <button className="plant-card" onClick={() => navigate(`/plant/${plant.id}`)}>
      <span className="plant-card__name">{plant.name}</span>
      <span className="plant-card__meta">
        {crop.name} · день {dayNumber(plant.sowDate, today)}
      </span>
      <span className="plant-card__art">
        <PlantCharacter cropId={plant.cropId} status={status} size={88} />
      </span>
      <StatusChip status={status} />
    </button>
  )
}
