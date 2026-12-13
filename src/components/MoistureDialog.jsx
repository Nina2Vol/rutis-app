import GardenSaveError from './GardenSaveError'
import { useEffect, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { getCrop } from '../data/crops.js'
import { formatDate } from '../lib/dates.js'
import { getMoistureCare } from '../lib/moisture-care.js'
import { useGardenSave } from '../lib/use-garden-save'
import { useStore } from '../store'

const ANSWERS = {
  dry: 'Сухой',
  moist: 'Достаточно влажный',
  soggy: 'Слишком мокрый',
}
const DRAINAGE_ADVICE = 'Проверь, что дренажные отверстия свободны, а в поддоне и ёмкости нет стоячей воды.'

function NextCheck({ date, today }) {
  return date && (
    <p className="text-sm text-muted-foreground">
      Следующая проверка — <time dateTime={date}>{date <= today ? 'сегодня' : formatDate(date)}</time>.
    </p>
  )
}

export function MoistureSummary({ plant, today, onOpen }) {
  const { lastCheck, lastWatering, nextCheckOn, recommendation, checkDue } = getMoistureCare(plant, today)
  const medium = plant.cropId === 'microgreens' ? 'субстрата' : 'грунта'
  return (
    <section className="space-y-2 rounded-[var(--r-card)] bg-secondary p-4">
      <h2>Влажность {medium}</h2>
      {lastCheck && <p className="text-sm">Последняя проверка · {formatDate(lastCheck.date)} — {ANSWERS[lastCheck.answer].toLowerCase()}.</p>}
      {lastWatering && (
        <p className="text-sm">
          {lastWatering.source === 'guided' ? 'Первое увлажнение' : 'Полив отмечен'} · {formatDate(lastWatering.date)}.
        </p>
      )}
      {recommendation && <p className="text-sm">{DRAINAGE_ADVICE}</p>}
      <NextCheck date={nextCheckOn} today={today} />
      {!checkDue && (
        <Button type="button" variant="outline" className="h-11 px-4 text-sm" onClick={(event) => onOpen(event.currentTarget)}>
          Проверить влажность
        </Button>
      )}
    </section>
  )
}

export default function MoistureDialog({ plantId, mode, today, source, onClose }) {
  const { plants, recordMoistureCheck, recordWatering } = useStore()
  const plant = plants.find(({ id }) => id === plantId)
  const [answer, setAnswer] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const { save, pending, failed } = useGardenSave()
  const resultMessage = useRef(null)
  const dialogTitle = useRef(null)

  useEffect(() => {
    if (feedback === 'saved') resultMessage.current?.focus()
  }, [feedback])

  if (!plant) return null

  const state = getMoistureCare(plant, today)
  const isCheck = mode === 'check'
  const isSubstrate = plant.cropId === 'microgreens'
  const medium = isSubstrate ? 'Субстрат' : 'Грунт'
  const plantName = plant.name || getCrop(plant.cropId).name
  const repeatWatering = state.lastWatering?.date === today && state.lastWatering.source !== 'guided'
  const result = !isCheck ? 'Полив отмечен' : {
    dry: `${medium} сухой. Полив доступен в списке дел`,
    moist: `${medium} достаточно влажный. Поливать сейчас не нужно`,
    soggy: `${medium} слишком мокрый. Сейчас не поливай`,
  }[answer]

  function submit(event) {
    event.preventDefault()
    if (feedback === 'saved' || (isCheck ? !answer : !state.wateringRequired && !failed)) return
    save(isCheck ? answer : 'watering', id => isCheck
      ? recordMoistureCheck(plantId, answer, id)
      : recordWatering(plantId, id), () => setFeedback('saved'))
  }

  function restoreFocus(event) {
    event.preventDefault()
    if (source?.isConnected) source.focus()
    else document.querySelector('main h1')?.focus()
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open && !pending) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content
          className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-2rem)] max-w-lg -translate-y-1/2 flex-col overflow-hidden rounded-[var(--r-hero)] bg-card shadow-lg"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            dialogTitle.current?.focus()
          }}
          onCloseAutoFocus={restoreFocus}
        >
          <div className="flex shrink-0 justify-end px-4 pt-3 pb-2">
            <Dialog.Close asChild>
              <Button type="button" variant="secondary" className="h-11 px-4" disabled={pending}>Закрыть</Button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4">
            <Dialog.Title ref={dialogTitle} tabIndex={-1} className="text-xl">
              {isCheck ? `Какой сейчас ${medium.toLowerCase()}?` : 'Подтвердить полив'}
            </Dialog.Title>
            <p className="text-sm text-muted-foreground">{plantName}</p>
            {feedback === 'saved' ? (
              <>
                <Dialog.Description ref={resultMessage} tabIndex={-1} role="status" className="font-semibold">
                  {result}.
                </Dialog.Description>
                {isCheck && state.recommendation && <p className="text-sm">{DRAINAGE_ADVICE}</p>}
                <NextCheck date={state.nextCheckOn} today={today} />
              </>
            ) : (
              <>
                <Dialog.Description>
                  {isCheck
                    ? `Потрогай ${medium.toLowerCase()}: проверь, сухой ли он, слегка влажный или мокрый.`
                    : repeatWatering
                      ? 'Сегодня уже отмечен полив этого растения. Ты действительно полила его ещё раз?'
                      : 'Подтверди, что ты уже полила это растение.'}
                </Dialog.Description>
                <form className="space-y-3" onSubmit={submit}>
                  {isCheck && (
                    <fieldset className="grid gap-2" disabled={pending}>
                      <legend className="sr-only">Выбери состояние влажности</legend>
                      {Object.entries(ANSWERS).map(([value, label]) => (
                        <Label key={value} className="min-h-11 cursor-pointer rounded-[var(--r-field)] bg-secondary px-3 py-2 has-checked:bg-(--light) has-checked:text-(--on-light)">
                          <input
                            type="radio"
                            name="moisture-answer"
                            value={value}
                            checked={answer === value}
                            className="size-4 shrink-0 accent-(--coral)"
                            onChange={() => {
                              setAnswer(value)
                              setFeedback(null)
                            }}
                          />
                          {label}
                        </Label>
                      ))}
                    </fieldset>
                  )}
                  {failed && (
                    <GardenSaveError>Не удалось сохранить {isCheck ? 'проверку' : 'полив'}. Попробуй ещё раз.</GardenSaveError>
                  )}
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={pending || (isCheck ? !answer : !state.wateringRequired && !failed)}
                    onClick={(event) => { if (event.detail > 1) event.preventDefault() }}
                  >
                    {pending ? 'Сохраняем…' : isCheck ? 'Сохранить проверку' : repeatWatering ? 'Да, полила ещё раз' : 'Отметить полив'}
                  </Button>
                </form>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
