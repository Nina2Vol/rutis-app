import PlantCharacter from './PlantCharacter'
import TaskGuide from './TaskGuide'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'

// Список дел карточками.
// Дело: { key, label, done, overdue, check?, growthStatus?, moistureAction?, guideKey?, plantId?, plant?, status?, sub? }
// Если передан plant — слева аватар персонажа (экран «Сегодня»).

const TASK_CONTENT = 'flex min-h-11 min-w-0 flex-1 items-center gap-3'

export default function TaskList({ tasks, cropId, plantName, onToggle, onOpenCheck, onOpenMoisture }) {
  return (
    <ul className="tasks">
      {tasks.map((t) => {
        const content = (
          <>
            {t.plant && (
              <span className="avatar" aria-hidden="true">
                <PlantCharacter cropId={t.plant.cropId} status={t.status} size={34} />
              </span>
            )}
            <span className="task__body">
              <span className="task__title">
                {t.label}
                {t.overdue && !t.done && <Badge>{t.key.startsWith('step:') ? 'вчера' : 'просрочено'}</Badge>}
              </span>
              {(t.sub || (t.moistureAction === 'check' && plantName)) && (
                <span className="task__sub">{t.sub || plantName}</span>
              )}
              {t.check && <span className="task__sub">Проверка развития</span>}
              {t.growthStatus === 'action_available' && <span className="task__sub">Ожидает выполнения</span>}
              {t.moistureAction === 'check' && (
                <span className="task__sub">Пора проверить перед поливом</span>
              )}
              {t.moistureAction === 'water' && <span className="task__sub">Открыть инструкцию</span>}
            </span>
          </>
        )
        return (
          <li key={`${t.plantId ?? ''}:${t.key}`}>
            <div className={`task cursor-default${t.done ? ' task--done' : ''}${t.plant ? '' : ' task--compact'}${t.moistureAction === 'water' ? ' flex-col items-stretch gap-2' : ''}`}>
              {t.check || t.moistureAction === 'check' ? (
                <button
                  type="button"
                  className={`${TASK_CONTENT} cursor-pointer rounded-sm text-left`}
                  onClick={(event) => {
                    const open = t.check ? onOpenCheck : onOpenMoisture
                    open(t, event.currentTarget)
                  }}
                >
                  {content}
                </button>
              ) : (
                <>
                  <TaskGuide cropId={t.plant?.cropId ?? cropId} taskKey={t.guideKey ?? t.key} className={TASK_CONTENT}>
                    {content}
                  </TaskGuide>
                  {t.moistureAction === 'water' ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="min-h-11 self-end"
                      onClick={(event) => onOpenMoisture(t, event.currentTarget)}
                    >
                      Отметить полив
                    </Button>
                  ) : (
                    <Checkbox
                      aria-label={`Выполнение задания «${t.label}»${t.sub ? ` · ${t.sub}` : ''}`}
                      className="relative after:absolute after:-inset-2.5"
                      checked={t.done}
                      onCheckedChange={() => onToggle(t)}
                    />
                  )}
                </>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
