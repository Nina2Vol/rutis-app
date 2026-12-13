import { useRef, useState } from 'react'
import BottomNav from '../components/BottomNav'
import GrowthChecks from '../components/GrowthChecks'
import MoistureDialog, { MoistureSummary } from '../components/MoistureDialog'
import PlantCharacter from '../components/PlantCharacter'
import StageBar from '../components/StageBar'
import StatusChip from '../components/StatusChip'
import TaskList from '../components/TaskList'
import TaskGuide from '../components/TaskGuide'
import { getCrop } from '../data/crops'
import { MOOD_PHRASES, getPlan, getStatus, getTip, getTodayTasks, stepDate } from '../lib/care'
import { dayNumber, formatDate, todayISO } from '../lib/dates'
import { navigate } from '../router'
import { useStore } from '../store'
import { useGardenSave } from '../lib/use-garden-save'
import GardenSaveError from '../components/GardenSaveError'
import TaskCheckbox from '../components/TaskCheckbox'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

const TABS = [
  { id: 'today', label: 'Сегодня' },
  { id: 'plan', label: 'План' },
  { id: 'diary', label: 'Дневник' },
]

export default function Plant({ id }) {
  const { plants, toggleTask, addNote, removePlant, recordGrowthCheck } = useStore()
  const [tab, setTab] = useState('today')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const deletion = useGardenSave()
  const growthChecks = useRef(null)
  const plant = plants.find((p) => p.id === id)
  const today = todayISO()

  if (!plant) {
    return (
      <>
        <main className="screen screen--with-nav">
          <button className="back" onClick={() => navigate('/garden')}>
            ← Огород
          </button>
          <p className="text-2">Растение не найдено.</p>
        </main>
        <BottomNav active="garden" />
      </>
    )
  }

  const crop = getCrop(plant.cropId)
  const status = getStatus(plant, today)
  const day = dayNumber(plant.sowDate, today)

  function remove() {
    deletion.save(plant.id, () => removePlant(plant.id), () => navigate('/garden'))
  }

  return (
    <>
      <main className="screen screen--with-nav">
        <button className="back" onClick={() => navigate('/garden')}>
          ← Огород
        </button>

        <section className="hero">
          <PlantCharacter cropId={plant.cropId} status={status} size={110} />
          <div className="hero__body">
            <h1 tabIndex={-1}>{plant.name}</h1>
            <p className="text-2 small">
              {crop.name} · день {day}
            </p>
            <StatusChip status={status} />
            <p className="hero__phrase">«{MOOD_PHRASES[status]}»</p>
          </div>
        </section>

        <StageBar plant={plant} today={today} />

        <Tabs value={tab} onValueChange={setTab} className="gap-4">
          <TabsList>
            {TABS.map((t) => (
              <TabsTrigger key={t.id} value={t.id}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="today" className="flex flex-col gap-4">
            <TodayTab
              plant={plant}
              today={today}
              day={day}
              onToggle={toggleTask}
              onOpenCheck={(task, source) => growthChecks.current?.openQuestion(task.check, source)}
            />
            <GrowthChecks ref={growthChecks} plant={plant} today={today} onRecord={recordGrowthCheck} />
          </TabsContent>
          <TabsContent value="plan">
            <PlanTab plant={plant} today={today} onToggle={toggleTask} />
          </TabsContent>
          <TabsContent value="diary" className="flex flex-col gap-4">
            <DiaryTab plant={plant} onAdd={addNote} />
          </TabsContent>
        </Tabs>

        <AlertDialog open={deleteOpen} onOpenChange={open => { if (!deletion.pending) setDeleteOpen(open) }}>
          <AlertDialogTrigger asChild>
            <Button variant="link" className="self-center">
              Удалить растение
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Удалить «{plant.name}»?</AlertDialogTitle>
              <AlertDialogDescription>Записи дневника и отметки плана тоже удалятся.</AlertDialogDescription>
            </AlertDialogHeader>
            {deletion.failed && <GardenSaveError>Не удалось удалить растение. Попробуйте ещё раз.</GardenSaveError>}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletion.pending}>Отмена</AlertDialogCancel>
              <Button type="button" onClick={remove} disabled={deletion.pending}>
                {deletion.pending ? 'Удаляем…' : 'Удалить'}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </main>
      <BottomNav active="garden" />
    </>
  )
}

function TodayTab({ plant, today, day, onToggle, onOpenCheck }) {
  const [moistureDialog, setMoistureDialog] = useState(null)
  const tasks = getTodayTasks(plant, today)
  return (
    <>
      <h2>Дела на день {day}</h2>
      {tasks.length ? (
        <TaskList
          tasks={tasks}
          cropId={plant.cropId}
          plantName={plant.name || getCrop(plant.cropId).name}
          onToggle={(t, checked) => onToggle(plant.id, t.key, checked)}
          onOpenCheck={onOpenCheck}
          onOpenMoisture={(t, source) => setMoistureDialog({ mode: t.moistureAction, source })}
        />
      ) : (
        <p className="text-2">Сегодня дел нет.</p>
      )}
      <MoistureSummary plant={plant} today={today} onOpen={(source) => setMoistureDialog({ mode: 'check', source })} />
      {moistureDialog && (
        <MoistureDialog {...moistureDialog} plantId={plant.id} today={today} onClose={() => setMoistureDialog(null)} />
      )}
      <section className="tip-card tip-card--plain">
        <div>
          <p className="tip-card__from">Совет</p>
          <p className="tip-card__text">{getTip(plant, today)}</p>
        </div>
      </section>
    </>
  )
}

const STATUS_LABEL = {
  done: 'выполнено', today: 'сегодня', missed: 'пропущено', future: '',
  check_due: 'Проверить',
  check_waiting: 'Проверим позже',
  blocked: 'Ожидает предыдущего этапа',
  action_available: 'Ожидает выполнения',
  confirmed: 'Подтверждено',
  action_not_needed: 'Не требуется',
  completed: 'Выполнено',
}

function PlanTab({ plant, today, onToggle }) {
  const plan = getPlan(plant, today)
  return (
    <ol className="timeline">
      {plan.map((s) => {
        const done = s.status === 'done' || s.status === 'completed'
        const current = s.availability ? ['check_due', 'action_available'].includes(s.status) : s.isToday
        const appearance = done ? 'done' : s.status === 'check_waiting' ? 'future' : s.status
        const noCover = s.status === 'confirmed' && s.id === 'sprouts' && ['tomato', 'radish'].includes(plant.cropId)
        const label = noCover ? 'Всходы подтверждены' : STATUS_LABEL[s.status]
        const nextCheckOn = s.availability?.nextCheckOn
        return (
          <li
            key={s.id}
            className={`timeline__item timeline__item--${appearance}${current ? ' timeline__item--now' : ''}`}
          >
            <span className="timeline__dot" aria-hidden="true" />
            <div className="timeline__body cursor-default">
              <TaskGuide cropId={plant.cropId} taskKey={s.key} className="timeline__content min-h-11">
                <span className="timeline__day">
                  День {s.day} · {formatDate(stepDate(plant, s))}
                  {label && <em> · {label}</em>}
                </span>
                <span className="timeline__text">{noCover ? 'Проверить всходы' : s.text}</span>
                {nextCheckOn && (
                  <span className="timeline__day">Повтор — <time dateTime={nextCheckOn}>{formatDate(nextCheckOn)}</time></span>
                )}
              </TaskGuide>
              {(s.availability?.checkboxAvailable ?? true) && (
                <TaskCheckbox
                  aria-label={`Выполнение задания «${s.text}»`}
                  className="relative after:absolute after:-inset-2.5"
                  checked={done}
                  disabled={s.status === 'future'}
                  onSave={checked => onToggle(plant.id, s.key, checked)}
                />
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function DiaryTab({ plant, onAdd }) {
  const [text, setText] = useState('')
  const { save, pending, failed } = useGardenSave()

  function submit(e) {
    e.preventDefault()
    if (!text.trim()) return
    save(text, id => onAdd(plant.id, text, id), () => setText(''))
  }

  return (
    <>
      <form className="form" onSubmit={submit}>
        <div className="field">
          <Label htmlFor="note-text">Новая заметка</Label>
          <Textarea
            id="note-text"
            disabled={pending}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="Что заметил сегодня?"
          />
        </div>
        {failed && <p role="alert">Не удалось сохранить заметку. Текст сохранён в форме.</p>}
        <Button variant="secondary" className="w-full" type="submit" disabled={!text.trim() || pending}>
          {pending ? 'Сохраняем…' : 'Сохранить заметку'}
        </Button>
      </form>

      {plant.notes.length ? (
        <ul className="notes">
          {plant.notes.map((n) => (
            <li key={n.id} className="note">
              <span className="note__date">
                {formatDate(n.date)} · день {dayNumber(plant.sowDate, n.date)}
              </span>
              <p>{n.text}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-2">Пока нет записей.</p>
      )}
    </>
  )
}
