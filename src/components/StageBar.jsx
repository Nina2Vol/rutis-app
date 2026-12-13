import { daysToHarvest, getStages } from '../lib/care'
import { dayNumber } from '../lib/dates'

// Полоса этапов роста: «День N · до урожая ~X дней» и сегменты этапов.
export default function StageBar({ plant, today }) {
  const stages = getStages(plant, today)
  const left = daysToHarvest(plant, today)
  return (
    <section className="card stages">
      <div className="stages__head">
        <span className="stages__day">День {dayNumber(plant.sowDate, today)}</span>
        <span className="stages__left">
          {left > 0 ? `до урожая ~${left} ${plural(left, 'день', 'дня', 'дней')}` : 'урожай можно собирать'}
        </span>
      </div>
      <ol className="stages__list">
        {stages.map((s) => (
          <li key={s.id} className={`stage stage--${s.status}`}>
            <span className="stage__bar" />
            <span className="stage__label">{s.label}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function plural(n, one, few, many) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return one
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few
  return many
}
