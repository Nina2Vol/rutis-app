import { getCrop } from '@/data/crops'

// Персонажи растений — готовые SVG из src/assets/characters/ (имя: <культура>-<состояние>.svg).
const FILES = import.meta.glob('../assets/characters/*.svg', { eager: true, import: 'default' })

const IMAGES = {}
for (const [path, url] of Object.entries(FILES)) {
  const name = path.split('/').pop().replace(/\.svg$/, '') // tomato-healthy
  IMAGES[name] = url
}

// Статус в приложении → состояние в имени файла.
const STATE_FILES = {
  happy: 'healthy',
  sad: 'thirsty',
  sick: 'sick',
  harvest: 'harvest',
}

const STATE_ALT = {
  happy: 'здоров',
  sad: 'хочет пить',
  sick: 'болеет',
  harvest: 'урожай готов',
}

// Картинка нужной культуры и состояния; если её нет — healthy этой культуры,
// если нет и её — tomato-healthy.
function pickImage(cropId, status) {
  const state = STATE_FILES[status] ?? 'healthy'
  return IMAGES[`${cropId}-${state}`] ?? IMAGES[`${cropId}-healthy`] ?? IMAGES['tomato-healthy']
}

export default function PlantCharacter({ cropId = 'tomato', status = 'happy', size = 96, className = '' }) {
  const cropName = getCrop(cropId)?.name ?? 'Растение'
  return (
    <img
      src={pickImage(cropId, status)}
      alt={`${cropName}, ${STATE_ALT[status] ?? STATE_ALT.happy}`}
      width={size}
      height={size}
      className={`character object-contain ${className}`.trim()}
      draggable="false"
    />
  )
}
