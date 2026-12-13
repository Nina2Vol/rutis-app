// Логика плана, дел, настроения, статуса и этапов роста. Без UI — можно переиспользовать в мобильном приложении.
//
// Ключи выполненных дел в plant.doneTasks:
//   step:<id>        — шаг плана; значение — дата, когда отмечен
//   water:<YYYY-MM-DD> — полив в этот день; значение — та же дата

import { getCrop } from '../data/crops.js'
import { GROWTH_CHECKS } from '../data/growth-checks.js'
import { addDays, dayNumber, diffDays } from './dates.js'
import { getMoistureCare } from './moisture-care.js'
import { getTaskAvailability } from './task-availability.js'

export const stepKey = (step) => `step:${step.id}`
export const waterKey = (iso) => `water:${iso}`

// Плановая дата шага.
export function stepDate(plant, step) {
  return addDays(plant.sowDate, step.day - 1)
}

// Дата последнего полива. Шаг с waters считается поливом в свою плановую дату,
// даже если его отметили позже.
export function lastWateredDate(plant) {
  const crop = getCrop(plant.cropId)
  let last = null
  for (const [key, date] of Object.entries(plant.doneTasks)) {
    if (key.startsWith('water:') && (!last || date > last)) last = date
  }
  for (const step of crop.steps) {
    if (step.waters && plant.doneTasks[stepKey(step)]) {
      const date = stepDate(plant, step)
      if (!last || date > last) last = date
    }
  }
  return last
}

// Сколько дней прошло с последнего полива. Если поливов не было — считаем от дня до посева.
export function daysSinceWater(plant, today) {
  const last = lastWateredDate(plant) ?? addDays(plant.sowDate, -1)
  return diffDays(last, today)
}

// Настроение по графику полива:
//   happy — полив не просрочен;
//   sad   — просрочен не больше чем на один интервал;
//   sick  — просрочен больше чем на один интервал.
export function getMood(plant, today) {
  const crop = getCrop(plant.cropId)
  const overdue = daysSinceWater(plant, today) - crop.waterEvery
  if (overdue <= 0) return 'happy'
  if (overdue <= crop.waterEvery) return 'sad'
  return 'sick'
}

// Статус растения: настроение по поливу + «урожай готов».
// Просроченный полив важнее урожая.
export function getStatus(plant, today) {
  const mood = getMood(plant, today)
  if (mood !== 'happy') return mood
  const harvest = harvestDay(plant)
  if (harvest && dayNumber(plant.sowDate, today) >= harvest) return 'harvest'
  return 'happy'
}

export const STATUS_LABELS = {
  happy: 'Здоров',
  sad: 'Хочет пить',
  sick: 'Болеет',
  harvest: 'Урожай готов',
}

export const MOOD_PHRASES = {
  happy: 'Мне хорошо!',
  sad: 'Хочу пить…',
  sick: 'Мне плохо. Полей меня скорее!',
  harvest: 'Я готов! Можно собирать урожай.',
}

// День урожая по плану (шаг со stage: 'harvest').
export function harvestDay(plant) {
  const step = getCrop(plant.cropId).steps.find((s) => s.stage === 'harvest')
  return step ? step.day : null
}

const STAGE_LABELS = {
  sow: 'Посев',
  sprouts: 'Всходы',
  growth: 'Рост',
  flowering: 'Цветение',
  harvest: 'Урожай',
}

// Этапы роста по плану: [{ id, label, fromDay, status: done | current | future }].
export function getStages(plant, today) {
  const crop = getCrop(plant.cropId)
  const day = dayNumber(plant.sowDate, today)
  const stages = [{ id: 'sow', fromDay: 1 }]
  for (const step of crop.steps) {
    if (step.stage) stages.push({ id: step.stage, fromDay: step.day })
  }
  let currentIndex = 0
  stages.forEach((s, i) => {
    if (day >= s.fromDay) currentIndex = i
  })
  return stages.map((s, i) => ({
    ...s,
    label: STAGE_LABELS[s.id],
    status: i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'future',
  }))
}

// Сколько дней до урожая (0 или меньше — урожай уже можно собирать).
export function daysToHarvest(plant, today) {
  const harvest = harvestDay(plant)
  return harvest ? harvest - dayNumber(plant.sowDate, today) : null
}

// Задания развития и полив зависят от ответов. Посев сохраняет прежнее расписание.
export function getTodayTasks(plant, today) {
  const crop = getCrop(plant.cropId)
  const day = dayNumber(plant.sowDate, today)
  const tasks = []

  for (const step of getPlan(plant, today)) {
    const { key, text, availability } = step
    const done = Boolean(plant.doneTasks[key])
    if (availability) {
      const { status, pendingQuestion, overdue } = availability
      if (status === 'check_due') {
        const { stepId, questionId } = pendingQuestion
        const { question } = GROWTH_CHECKS[plant.cropId][stepId].questions.find(({ id }) => id === questionId)
        tasks.push({ key, label: question, done: false, overdue, growthStatus: status, check: { stepId, questionId } })
      } else if (status === 'action_available' ||
        (status === 'completed' && (step.isToday || plant.doneTasks[key] === today))) {
        tasks.push({ key, label: text, done, overdue, growthStatus: status })
      }
    } else if (step.day === day) {
      tasks.push({ key, label: text, done, overdue: false })
    } else if (step.day === day - 1 && !done) {
      tasks.push({ key, label: text, done, overdue: true })
    }
  }

  const moisture = getMoistureCare(plant, today)
  if (moisture.wateringRequired) {
    tasks.push({
      key: 'moisture:water',
      label: `Полить ${plant.name || crop.name}`,
      guideKey: waterKey(today),
      moistureAction: 'water',
      done: false,
      overdue: false,
    })
  } else if (moisture.checkDue) {
    tasks.push({
      key: 'moisture:check',
      label: plant.cropId === 'microgreens' ? 'Проверить влажность субстрата' : 'Проверить влажность грунта',
      moistureAction: 'check',
      done: false,
      overdue: false,
    })
  }

  // Сначала просроченные, выполненные — в конце.
  return tasks.sort((a, b) => Number(a.done) - Number(b.done) || Number(b.overdue) - Number(a.overdue))
}

function planTaskText(cropId, step, availability) {
  const basilLight = cropId === 'basil' && step.id === 'lid'
  const microgreensLight = cropId === 'microgreens' && step.id === 'sprouts'
  if (!basilLight && !microgreensLight) return step.text

  const { actionParts, status, questions } = availability
  const cover = questions.find(({ questionId }) => questionId === 'cover').state
  if (!actionParts.includes('provide_light') && !(status === 'completed' && (cover.confirmed || cover.notApplicable))) {
    return step.text
  }
  if (cover.notApplicable) return basilLight ? 'Обеспечить свет базилику' : 'Поставить микрозелень на свет'
  return basilLight ? 'Убрать укрытие и обеспечить свет' : 'Убрать укрытие и поставить на свет'
}

// Посев сохраняет статусы календарного плана. Остальные шаги используют проверки развития.
export function getPlan(plant, today) {
  const crop = getCrop(plant.cropId)
  const day = dayNumber(plant.sowDate, today)
  return crop.steps.map((step) => {
    const isToday = step.day === day
    const availability = getTaskAvailability(plant, step, today)
    if (availability) {
      return {
        ...step,
        text: planTaskText(plant.cropId, step, availability),
        key: availability.key,
        status: availability.status,
        isToday,
        availability,
      }
    }
    const key = stepKey(step)
    const done = Boolean(plant.doneTasks[key])
    let status = 'future'
    if (done) status = 'done'
    else if (step.day === day) status = 'today'
    else if (step.day < day) status = 'missed'
    return { ...step, key, status, isToday }
  })
}

// Совет на текущий день.
export function getTip(plant, today) {
  const crop = getCrop(plant.cropId)
  const day = dayNumber(plant.sowDate, today)
  const tips = crop.tips.filter((t) => t.fromDay <= day)
  return tips.length ? tips[tips.length - 1].text : crop.tips[0].text
}
