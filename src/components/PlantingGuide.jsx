import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PLANTING_GUIDES } from '../data/planting-guides'
import { useGardenSave } from '../lib/use-garden-save'
import { formatDate, todayISO } from '../lib/dates'

export default function PlantingGuide({ crop, onExit, onConfirm, onSaved }) {
  const steps = PLANTING_GUIDES[crop.id]
  const [position, setPosition] = useState(0)
  const [name, setName] = useState('')
  const heading = useRef(null)
  const { save, pending, failed } = useGardenSave()
  const step = steps[position]
  const today = todayISO()

  useEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [position])

  function confirm(e) {
    e.preventDefault()
    if (step) return
    save(name, id => onConfirm(name, id), onSaved)
  }

  return (
    <main className="screen screen--form">
      <Button type="button" variant="link" className="self-start px-0" onClick={onExit} disabled={pending}>
        Выйти из инструкции
      </Button>
      <p className="text-2 small">
        {crop.name}{step && ` · Шаг ${position + 1} из ${steps.length}`}
      </p>
      <h1 ref={heading} tabIndex={-1}>{step ? step.title : 'Инструкция завершена'}</h1>

      {step ? (
        <>
          <div className="grid gap-3 rounded-[var(--r-card)] bg-card p-4">
            <p className="text-2">{step.purpose}</p>
            <p>{step.instruction}</p>
          </div>
          {step.warning && <p className="text-2">{step.warning}</p>}
          <div className="mt-auto grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={position === 0}
              onClick={() => setPosition(position - 1)}
            >
              Назад
            </Button>
            <Button type="button" onClick={() => setPosition(position + 1)}>Далее</Button>
          </div>
        </>
      ) : (
        <form className="form form--grow" onSubmit={confirm}>
          <p className="text-2">
            Дата посева — <time dateTime={today}>сегодня, {formatDate(today)}</time>
          </p>
          <div className="field">
            <Label htmlFor="guided-plant-name">Имя (необязательно)</Label>
            <Input
              id="guided-plant-name"
              disabled={pending}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={crop.name}
              maxLength={40}
            />
          </div>
          <p id="planting-save-info" className="text-2">
            Нажимая «Я посадила!», ты подтверждаешь, что посев и первое увлажнение уже выполнены.
          </p>
          <div className="form__submit">
            {failed && <p role="alert">Не удалось сохранить растение. Попробуйте ещё раз.</p>}
            <Button type="submit" disabled={pending} aria-describedby="planting-save-info">
              {pending ? 'Сохраняем…' : 'Я посадила!'}
            </Button>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setPosition(steps.length - 1)}>
              Назад
            </Button>
          </div>
        </form>
      )}
    </main>
  )
}
