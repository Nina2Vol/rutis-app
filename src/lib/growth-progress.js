import { GROWTH_CHECKS, getNextGrowthCheckDate } from '../data/growth-checks.js'
import { addDays } from './dates.js'

// These observations record the appearance of a milestone. Readiness and
// the current need for an action can change, so they use the latest answer.
const MILESTONE_QUESTIONS = new Set(['emergence', 'true_leaves', 'flowering'])

function isMilestone(question) {
  return question.kind === 'observation' && MILESTONE_QUESTIONS.has(question.id)
}

function getStep(cropId, stepId) {
  if (!Object.hasOwn(GROWTH_CHECKS, cropId)) return null
  const steps = GROWTH_CHECKS[cropId]
  return Object.hasOwn(steps, stepId) ? steps[stepId] : null
}

function getQuestion(plant, stepId, questionId) {
  return getStep(plant.cropId, stepId)?.questions.find(({ id }) => id === questionId)
}

function isLocalDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date
}

function findLatestCheck(plant, stepId, question, on, answer) {
  let latest = null
  for (const check of plant.growth.checks) {
    if (
      check?.stepId === stepId &&
      check.questionId === question.id &&
      question.answers.includes(check.answer) &&
      (answer === undefined || check.answer === answer) &&
      isLocalDate(check.checkedOn) &&
      (on === undefined || check.checkedOn <= on) &&
      (!latest || check.checkedOn >= latest.checkedOn)
    ) {
      latest = check
    }
  }
  return latest
}

export function getLatestGrowthCheck(plant, stepId, questionId, on) {
  const question = getQuestion(plant, stepId, questionId)
  if (on !== undefined && !isLocalDate(on)) return null
  return question ? findLatestCheck(plant, stepId, question, on) : null
}

function getConditionCheck(plant, stepId, question, on, latest = findLatestCheck(plant, stepId, question, on)) {
  if (isMilestone(question)) {
    return findLatestCheck(plant, stepId, question, on, 'ready') ?? latest
  }
  return latest
}

function meetsPrerequisite(plant, prerequisite, on) {
  if (!prerequisite) return true

  const question = getQuestion(plant, prerequisite.stepId, prerequisite.questionId)
  const condition = question && getConditionCheck(plant, prerequisite.stepId, question, on)
  return condition?.answer === prerequisite.answer
}

export function getGrowthCheckState(plant, stepId, questionId, on) {
  const step = getStep(plant.cropId, stepId)
  const question = step?.questions.find(({ id }) => id === questionId)
  if (!question || !isLocalDate(on)) return null

  const latest = findLatestCheck(plant, stepId, question, on)
  const condition = getConditionCheck(plant, stepId, question, on, latest)
  const confirmed = condition?.answer === 'ready'
  const notApplicable = condition?.answer === 'not_applicable'
  const nextCheckOn = condition
    ? getNextGrowthCheckDate(plant.cropId, condition.answer, condition.checkedOn)
    : null

  const waitingForPrerequisite = !meetsPrerequisite(plant, question.requires, on) ||
    (!notApplicable && !meetsPrerequisite(plant, question.readyRequires, on))
  const blocked = question.requires && waitingForPrerequisite

  const stepDone = Boolean(plant.doneTasks?.[`step:${stepId}`])
  return {
    latest,
    confirmed,
    notApplicable,
    needsRepeat: nextCheckOn !== null,
    nextCheckOn,
    // A retry date is a suggestion. The PRD allows another check earlier.
    available: !blocked && !confirmed && !notApplicable,
    canRecheck: !blocked && ((confirmed && !isMilestone(question)) ||
      (notApplicable && question.canRecheckAfterSkip === true)),
    waitingForPrerequisite,
    stepDone,
    actionDone: step.kind === 'action' && stepDone,
  }
}

// Invalid submissions return null. Retrying an event returns the original plant.
export function appendGrowthCheck(plant, { id, stepId, questionId, checkedOn, answer }) {
  const question = getQuestion(plant, stepId, questionId)
  if (!question?.answers.includes(answer) || !isLocalDate(checkedOn) || typeof id !== 'string' || !id) {
    return null
  }

  const previous = plant.growth.checks.find((check) => check?.id === id)
  if (previous) {
    return previous.stepId === stepId && previous.questionId === questionId && previous.answer === answer
      ? plant
      : null
  }
  if (!meetsPrerequisite(plant, question.requires, checkedOn)) return null

  return {
    ...plant,
    growth: {
      ...plant.growth,
      checks: [...plant.growth.checks, { id, stepId, questionId, checkedOn, answer }],
    },
  }
}
