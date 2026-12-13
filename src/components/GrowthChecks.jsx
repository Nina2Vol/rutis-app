import { useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { GROWTH_CHECKS } from '../data/growth-checks.js'
import { getPlan } from '../lib/care.js'
import { formatDate } from '../lib/dates.js'
import { newId } from '../lib/storage.js'
import { navigate } from '../router'

let nextPlantCheck = null

const checkKey = ({ stepId, questionId }) => `${stepId}:${questionId}`

export function navigateToGrowthCheck(plantId, question) {
  nextPlantCheck = { plantId, key: checkKey(question) }
  navigate(`/plant/${encodeURIComponent(plantId)}`)
}

const ANSWER_LABELS = {
  ready: 'Да',
  not_yet: 'Пока рано',
  not_needed_now: 'Пока не нужно',
  not_applicable: 'Не требуется',
  unsure: 'Не могу определить',
}

function answerLabel(question, value) {
  return value === 'unsure' ? ANSWER_LABELS.unsure : (question.answerLabels?.[value] ?? ANSWER_LABELS[value])
}

function CheckStatus({ check: { question, state, plannedOn }, today }) {
  const retryToday = state.latest?.answer === 'unsure' && state.nextCheckOn === today
  let status = 'Ожидает ответа'
  if (state.waitingForPrerequisite) status = question.waitingLabel ?? 'После появления всходов'
  else if (state.confirmed) {
    status = question.confirmedLabel ?? (question.kind === 'action_needed' ? 'Действие требуется' : 'Подтверждено')
  } else if (state.notApplicable) status = 'Не требуется'
  else if (retryToday) status = 'Можно проверить сегодня'
  else if ((state.nextCheckOn ?? plannedOn) > today) status = 'Проверим позже'
  else status = answerLabel(question, state.latest?.answer) ?? status

  return (
    <span className="flex flex-wrap gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
      <span>{status}</span>
      {state.nextCheckOn && !retryToday && (
        <span>Повтор — <time dateTime={state.nextCheckOn}>{formatDate(state.nextCheckOn)}</time></span>
      )}
    </span>
  )
}

export default function GrowthChecks({ plant, today, onRecord, ref }) {
  const [activeKey, setActiveKey] = useState(null)
  const headingId = useId()
  const heading = useRef(null)
  const trigger = useRef(null)

  useEffect(() => {
    if (nextPlantCheck?.plantId !== plant.id) return
    const { key } = nextPlantCheck
    nextPlantCheck = null
    heading.current?.scrollIntoView({ block: 'start' })
    setActiveKey(key)
  }, [plant.id])

  useImperativeHandle(ref, () => ({
    openQuestion(question, source) {
      trigger.current = source
      setActiveKey(checkKey(question))
    },
  }), [])

  const catalog = GROWTH_CHECKS[plant.cropId]
  if (!catalog) return null

  const checks = getPlan(plant, today).flatMap(({ id, availability }) => {
    if (!availability) return []
    const { pendingQuestion, plannedOn, questions, status } = availability
    return questions.filter(({ stepId }) => stepId === id).map((entry) => ({
      key: checkKey(entry),
      stepId: id,
      question: catalog[id].questions.find(({ id }) => id === entry.questionId),
      state: entry.state,
      plannedOn,
      isDue: status === 'check_due' && entry === pendingQuestion,
    }))
  })
  const active = checks.find(({ key }) => key === activeKey)
  const due = checks.filter(({ isDue }) => isDue)
  const other = checks.filter(({ isDue }) => !isDue)

  function openCheck(key, event) {
    trigger.current = event.currentTarget
    setActiveKey(key)
  }

  function restoreFocus(event) {
    event.preventDefault()
    if (trigger.current?.isConnected) trigger.current.focus()
    else heading.current?.focus()
  }

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} ref={heading} tabIndex={-1}>Проверки развития</h2>
      {due.length > 0 && <CheckList checks={due} today={today} onOpen={openCheck} />}
      {other.length > 0 && (
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-[var(--r-task)] bg-secondary px-3 py-2 font-semibold [&::-webkit-details-marker]:hidden">
            {due.length > 0 ? 'Другие проверки' : 'Все проверки'}
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
          </summary>
          <div className="mt-2">
            <CheckList checks={other} today={today} onOpen={openCheck} />
          </div>
        </details>
      )}
      {active && (
        <CheckDialog
          check={active}
          today={today}
          onRecord={(answer, id) => onRecord(plant.id, active.stepId, active.question.id, answer, id)}
          onClose={() => setActiveKey(null)}
          onCloseAutoFocus={restoreFocus}
        />
      )}
    </section>
  )
}

function CheckList({ checks, today, onOpen }) {
  return (
    <ul className="space-y-2">
      {checks.map((check) => (
        <li key={check.key}>
          <Button
            type="button"
            variant="ghost"
            aria-haspopup="dialog"
            disabled={Boolean(check.question.requires && check.state.waitingForPrerequisite)}
            className="h-auto min-h-11 w-full justify-between gap-2 rounded-[var(--r-task)] bg-card py-1.5 text-left whitespace-normal"
            onClick={(event) => onOpen(check.key, event)}
          >
            <span className="min-w-0">
              <span className="block text-[15px] leading-tight">{check.question.question}</span>
              <CheckStatus check={check} today={today} />
            </span>
            <ChevronRight aria-hidden="true" />
          </Button>
        </li>
      ))}
    </ul>
  )
}

function CheckDialog({ check, today, onRecord, onClose, onCloseAutoFocus }) {
  const { question, state } = check
  const [answer, setAnswer] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const submission = useRef(null)
  const savedMessage = useRef(null)
  const blockedAnswer = state.waitingForPrerequisite ? question.readyRequires?.answer : null

  useEffect(() => {
    if (feedback === 'saved') savedMessage.current?.focus()
  }, [feedback])

  function selectAnswer(value) {
    setAnswer(value)
    setFeedback(null)
    submission.current = null
  }

  function submit(event) {
    event.preventDefault()
    if (!answer || answer === blockedAnswer || submission.current?.saved) return

    submission.current ??= { id: newId(), saved: false }
    submission.current.saved = onRecord(answer, submission.current.id)
    setFeedback(submission.current.saved ? 'saved' : 'error')
  }

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose() }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content
          className="fixed inset-x-4 top-1/2 z-50 mx-auto flex max-h-[calc(100dvh-2rem)] max-w-lg -translate-y-1/2 flex-col overflow-hidden rounded-[var(--r-hero)] bg-card shadow-lg"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          <div className="flex shrink-0 justify-end px-3 pt-1">
            <Dialog.Close asChild>
              <Button type="button" variant="link" className="h-11 px-2">Закрыть</Button>
            </Dialog.Close>
          </div>
          <div className="min-h-0 space-y-3 overflow-y-auto overscroll-contain px-4 pb-4">
            <Dialog.Title className="text-xl">{question.question}</Dialog.Title>
            <Dialog.Description>{question.explanation}</Dialog.Description>
            <CheckStatus check={check} today={today} />
            {blockedAnswer && (
              <p className="text-sm">Чтобы выбрать «{ANSWER_LABELS[blockedAnswer]}», сначала подтверди появление всходов.</p>
            )}
            {feedback === 'saved' && (
              <p ref={savedMessage} tabIndex={-1} role="status" className="font-semibold text-(--green)">Ответ сохранён.</p>
            )}
            {feedback !== 'saved' && (state.available || state.canRecheck) && (
              <form className="space-y-3" onSubmit={submit}>
                <fieldset className="grid gap-2">
                  <legend className="sr-only">Выбери ответ</legend>
                  {question.answers.map((value) => (
                    <Label key={value} className="min-h-11 cursor-pointer rounded-[var(--r-field)] bg-secondary px-3 py-2 has-checked:bg-(--light) has-checked:text-(--on-light) has-disabled:cursor-not-allowed has-disabled:opacity-60">
                      <input
                        type="radio"
                        name="growth-check-answer"
                        value={value}
                        checked={answer === value}
                        disabled={value === blockedAnswer}
                        onChange={() => selectAnswer(value)}
                        className="size-4 shrink-0 accent-(--coral)"
                      />
                      {answerLabel(question, value)}
                    </Label>
                  ))}
                </fieldset>
                {feedback === 'error' && (
                  <p role="alert">Не удалось сохранить ответ. Попробуй ещё раз.</p>
                )}
                <Button
                  type="submit"
                  className="w-full"
                  disabled={!answer || answer === blockedAnswer}
                  onClick={(event) => { if (event.detail > 1) event.preventDefault() }}
                >
                  {feedback === 'error' ? 'Повторить попытку' : 'Сохранить ответ'}
                </Button>
              </form>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
