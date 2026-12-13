import { GROWTH_CHECKS } from '../data/growth-checks.js'
import { addDays } from './dates.js'
import { getGrowthCheckState } from './growth-progress.js'

const LIGHT_STEPS = { basil: 'lid', microgreens: 'sprouts' }

function pendingStatus(question, plannedOn, on) {
  return on < (question.state.nextCheckOn ?? plannedOn) ? 'check_waiting' : 'check_due'
}

/**
 * Calculates availability for a step from the plant's plan on a local YYYY-MM-DD date.
 * A null result leaves steps without growth checks (sow) to the existing care rules.
 * actionParts describes the applicable parts of a cover task. Other actions use the plan text.
 */
export function getTaskAvailability(plant, step, on) {
  const check = GROWTH_CHECKS[plant.cropId]?.[step.id]
  if (!check) return null

  const key = `step:${step.id}`
  const plannedOn = addDays(plant.sowDate, step.day - 1)
  const questions = check.questions.map(({ id }) => ({
    stepId: step.id,
    questionId: id,
    state: getGrowthCheckState(plant, step.id, id, on),
  }))

  // A compound step uses the dependent question to decide on the action.
  const decidingQuestion = check.questions.find((question) => question.requires || question.readyRequires) ??
    check.questions[0]
  const answer = questions.find(({ questionId }) => questionId === decidingQuestion.id)
  const prerequisite = decidingQuestion.requires ?? decidingQuestion.readyRequires
  let requiredQuestion = null
  if (prerequisite) {
    requiredQuestion = questions.find(({ stepId, questionId }) =>
      stepId === prerequisite.stepId && questionId === prerequisite.questionId,
    )
    if (!requiredQuestion) {
      requiredQuestion = {
        stepId: prerequisite.stepId,
        questionId: prerequisite.questionId,
        state: getGrowthCheckState(plant, prerequisite.stepId, prerequisite.questionId, on),
      }
      questions.push(requiredQuestion)
    }
  }

  const needsLight = LIGHT_STEPS[plant.cropId] === step.id
  let status
  let pendingQuestion = null
  let blockedBy = null
  let actionParts = []

  if (plant.doneTasks?.[key]) {
    status = 'completed'
  } else if (requiredQuestion && !requiredQuestion.state.confirmed) {
    // Cover can be reported absent before emergence, but the whole step still requires emergence.
    blockedBy = { ...prerequisite }
    pendingQuestion = requiredQuestion
    status = requiredQuestion.stepId === step.id ? pendingStatus(requiredQuestion, plannedOn, on) : 'blocked'
  } else if (answer.state.notApplicable && !needsLight) {
    status = answer.questionId === 'cover' ? 'confirmed' : 'action_not_needed'
  } else if (answer.state.confirmed || answer.state.notApplicable) {
    status = check.kind === 'observation' ? 'confirmed' : 'action_available'
    if (answer.questionId === 'cover') {
      if (answer.state.confirmed) actionParts.push('remove_cover')
      if (needsLight) actionParts.push('provide_light')
    }
  } else {
    pendingQuestion = answer
    status = pendingStatus(answer, plannedOn, on)
  }

  return {
    key,
    status,
    plannedOn,
    questions,
    pendingQuestion,
    awaitingAnswer: pendingQuestion !== null,
    nextCheckOn: pendingQuestion?.state.nextCheckOn ?? null,
    blockedBy,
    actionRequired: status === 'action_available',
    actionParts,
    checkboxAvailable: status === 'completed' || status === 'action_available',
    overdue: false,
  }
}
