import { useState } from 'react'
import BottomNav from '../components/BottomNav'
import PlantCharacter from '../components/PlantCharacter'
import EmptyGarden from '../components/EmptyGarden'
import { navigateToGrowthCheck } from '../components/GrowthChecks'
import MoistureDialog from '../components/MoistureDialog'
import TaskList from '../components/TaskList'
import { Button } from '@/components/ui/button'
import { getCrop } from '../data/crops'
import { getStatus, getTip, getTodayTasks } from '../lib/care'
import { todayISO } from '../lib/dates'
import { useStore } from '../store'

function greeting(hour) {
  if (hour < 5) return 'Доброй ночи!'
  if (hour < 12) return 'Доброе утро!'
  if (hour < 18) return 'Добрый день!'
  return 'Добрый вечер!'
}

function longDate(date) {
  const s = date.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// «Имя · культура»; если имя совпадает с культурой — только культура.
function plantSub(plant) {
  const crop = getCrop(plant.cropId).name
  return plant.name === crop ? crop : `${plant.name} · ${crop.toLowerCase()}`
}

export default function Today({ onLogout, logoutPending }) {
  const { user, plants, toggleTask } = useStore()
  const [moistureDialog, setMoistureDialog] = useState(null)
  const now = new Date()
  const today = todayISO()

  const tasks = plants.flatMap((p) => {
    const status = getStatus(p, today)
    return getTodayTasks(p, today).map((t) => ({ ...t, plantId: p.id, plant: p, status, sub: plantSub(p) }))
  })
  // Невыполненные выше (просроченные — первыми), выполненные в конце.
  tasks.sort((a, b) => Number(a.done) - Number(b.done) || Number(b.overdue) - Number(a.overdue))

  const open = tasks.filter((t) => !t.done)
  const tipPlant = open[0]?.plant

  return (
    <>
      <main className="screen screen--with-nav">
        <header className="page-head">
          <div>
            <h1 tabIndex={-1}>{greeting(now.getHours())}</h1>
            <p className="text-2">{longDate(now)}</p>
          </div>
          <div className="user">
            <span className="user__name">{user}</span>
            <Button variant="link" size="sm" className="h-auto p-0" onClick={onLogout} disabled={logoutPending}>
              Выйти
            </Button>
          </div>
        </header>

        {plants.length === 0 ? (
          <EmptyGarden />
        ) : (
          <>
            {tipPlant && (
              <section className="tip-card">
                <span className="avatar avatar--big" aria-hidden="true">
                  <PlantCharacter cropId={tipPlant.cropId} status={getStatus(tipPlant, today)} size={42} />
                </span>
                <div>
                  <p className="tip-card__from">Совет от {tipPlant.name}</p>
                  <p className="tip-card__text">{getTip(tipPlant, today)}</p>
                </div>
              </section>
            )}

            {open.length === 0 ? (
              <section className="done-state">
                <PlantCharacter cropId={plants[0].cropId} status="happy" size={140} />
                <h2>На сегодня всё!</h2>
                <p className="text-2">Все растения довольны. Загляни завтра.</p>
              </section>
            ) : (
              <h2>Сегодня {open.length} {plural(open.length)}</h2>
            )}

            {tasks.length > 0 && (
              <TaskList
                tasks={tasks}
                onToggle={(t, checked) => toggleTask(t.plantId, t.key, checked)}
                onOpenCheck={(t) => navigateToGrowthCheck(t.plantId, t.check)}
                onOpenMoisture={(t, source) => setMoistureDialog({ plantId: t.plantId, mode: t.moistureAction, source })}
              />
            )}
          </>
        )}
      </main>
      {moistureDialog && <MoistureDialog {...moistureDialog} today={today} onClose={() => setMoistureDialog(null)} />}
      <BottomNav active="today" />
    </>
  )
}

function plural(n) {
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return 'дело'
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'дела'
  return 'дел'
}
