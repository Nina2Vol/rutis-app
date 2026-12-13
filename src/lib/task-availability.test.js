import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer } from 'vite'
import { CROPS, getCrop } from '../data/crops.js'
import { GROWTH_CHECKS } from '../data/growth-checks.js'
import { appendGrowthCheck } from './growth-progress.js'
import { migrateGardenV1ToV2 } from './migration.js'
import { getTaskAvailability } from './task-availability.js'

function plant(cropId, sowDate = '2026-11-01', doneTasks = {}) {
  return migrateGardenV1ToV2({
    version: 1,
    plants: [{ id: cropId, cropId, sowDate, doneTasks, notes: [] }],
  }).plants[0]
}

function step(p, stepId) {
  return getCrop(p.cropId).steps.find(({ id }) => id === stepId)
}

function availability(p, stepId, on = '2026-11-22') {
  return getTaskAvailability(p, step(p, stepId), on)
}

function record(p, stepId, questionId, answer, checkedOn = '2026-11-22') {
  return appendGrowthCheck(p, {
    id: `event-${p.growth.checks.length + 1}`, stepId, questionId, answer, checkedOn,
  })
}

test('covers all 19 checked steps and reports their associated questions', () => {
  let count = 0
  for (const crop of CROPS) {
    const p = plant(crop.id)
    for (const planStep of crop.steps.filter(({ id }) => id !== 'sow')) {
      const result = getTaskAvailability(p, planStep, '2027-01-22')
      const questions = GROWTH_CHECKS[crop.id][planStep.id].questions.map(({ id }) => id)
      assert.equal(result.key, `step:${planStep.id}`)
      assert.deepEqual(result.questions.filter((q) => q.stepId === planStep.id).map((q) => q.questionId), questions)
      assert.equal(result.status, crop.id === 'basil' && planStep.id === 'lid' ? 'blocked' : 'check_due')
      assert.equal(result.awaitingAnswer, true)
      assert.equal(result.checkboxAvailable, false)
      assert.equal(result.overdue, false)
      count++
    }
  }
  assert.equal(count, 19)
})

test('the three pure observations confirm a stage without a physical action or a checkbox', () => {
  for (const [cropId, stepId, questionId] of [
    ['basil', 'sprouts', 'emergence'], ['basil', 'leaves', 'true_leaves'], ['tomato', 'leaves', 'true_leaves'],
  ]) {
    let p = record(plant(cropId), stepId, questionId, 'ready')
    p = record(p, stepId, questionId, 'unsure', '2026-11-23')
    const result = availability(p, stepId, '2026-11-23')
    assert.equal(result.status, 'confirmed')
    assert.equal(result.actionRequired, false)
    assert.equal(result.checkboxAvailable, false)
    assert.equal(result.awaitingAnswer, false)
    assert.deepEqual(p.doneTasks, {})
  }
})

test('basil and microgreens always keep the lighting action when cover was absent', () => {
  for (const [cropId, stepId] of [['basil', 'lid'], ['microgreens', 'sprouts']]) {
    const emerged = record(plant(cropId), 'sprouts', 'emergence', 'ready')
    const unchecked = availability(emerged, stepId)
    assert.equal(unchecked.status, 'check_due')
    assert.equal(unchecked.pendingQuestion.questionId, 'cover')
    assert.equal(unchecked.checkboxAvailable, false)
    for (const [answer, parts] of [
      ['ready', ['remove_cover', 'provide_light']], ['not_applicable', ['provide_light']],
    ]) {
      const p = record(emerged, stepId, 'cover', answer)
      const result = availability(p, stepId)
      assert.equal(result.status, 'action_available')
      assert.deepEqual(result.actionParts, parts)
      assert.equal(result.checkboxAvailable, true)
      assert.equal(result.blockedBy, null)
      assert.deepEqual(p.doneTasks, {})
    }
  }
})

test('tomato and radish sprouts with no cover confirm the stage with no physical action', () => {
  for (const cropId of ['tomato', 'radish']) {
    const emerged = record(plant(cropId), 'sprouts', 'emergence', 'ready')
    const uncovered = record(emerged, 'sprouts', 'cover', 'not_applicable')
    const covered = record(emerged, 'sprouts', 'cover', 'ready')
    const result = availability(uncovered, 'sprouts')
    assert.equal(result.status, 'confirmed')
    assert.equal(result.checkboxAvailable, false)
    assert.deepEqual(result.actionParts, [])
    assert.deepEqual(uncovered.doneTasks, {})
    assert.equal(availability(covered, 'sprouts').status, 'action_available')
    assert.deepEqual(availability(covered, 'sprouts').actionParts, ['remove_cover'])
  }
})

test('missing emergence keeps all four cover actions closed and reports the prerequisite', () => {
  for (const [cropId, stepId] of [
    ['basil', 'lid'], ['microgreens', 'sprouts'], ['tomato', 'sprouts'], ['radish', 'sprouts'],
  ]) {
    for (const answer of ['not_applicable', 'ready']) {
      let p = record(plant(cropId), stepId, 'cover', answer)
      p = record(p, 'sprouts', 'emergence', 'not_yet')
      const result = availability(p, stepId)
      assert.equal(result.status, cropId === 'basil' ? 'blocked' : 'check_waiting')
      assert.deepEqual(result.blockedBy, { stepId: 'sprouts', questionId: 'emergence', answer: 'ready' })
      assert.equal(result.pendingQuestion.questionId, 'emergence')
      assert.equal(result.nextCheckOn, cropId === 'microgreens' ? '2026-11-23' : '2026-11-24')
      assert.equal(result.actionRequired, false)
      assert.equal(result.checkboxAvailable, false)
      assert.equal(result.overdue, false)
    }
  }
})

test('thinning can open, be skipped without completion, and reopen after a new check', () => {
  for (const cropId of ['basil', 'tomato', 'radish']) {
    let p = record(plant(cropId), 'thin', 'need', 'ready')
    assert.equal(availability(p, 'thin').status, 'action_available')
    p = record(p, 'thin', 'need', 'not_applicable')
    const skipped = availability(p, 'thin')
    assert.equal(skipped.status, 'action_not_needed')
    assert.equal(skipped.checkboxAvailable, false)
    assert.equal(skipped.awaitingAnswer, false)
    assert.equal(skipped.nextCheckOn, null)
    assert.equal(skipped.questions[0].state.canRecheck, true)
    assert.deepEqual(p.doneTasks, {})
    p = record(p, 'thin', 'need', 'ready', '2026-11-24')
    assert.equal(availability(p, 'thin', '2026-11-24').status, 'action_available')
  }
})

test('pollination depends on its own answer after flowering and can be deferred again', () => {
  let p = record(plant('tomato'), 'flowers', 'flowering', 'ready')
  const flowering = availability(p, 'flowers', '2026-12-20')
  assert.equal(flowering.status, 'check_due')
  assert.equal(flowering.pendingQuestion.questionId, 'pollination_need')
  assert.equal(flowering.actionRequired, false)
  assert.equal(flowering.questions.find((q) => q.questionId === 'flowering').state.confirmed, true)

  p = record(p, 'flowers', 'flowering', 'unsure')
  p = record(p, 'flowers', 'pollination_need', 'ready')
  assert.equal(availability(p, 'flowers').status, 'action_available')
  p = record(p, 'flowers', 'pollination_need', 'not_needed_now')
  const deferred = availability(p, 'flowers')
  assert.equal(deferred.status, 'check_waiting')
  assert.equal(deferred.nextCheckOn, '2026-11-24')
  assert.equal(deferred.actionRequired, false)
  assert.equal(deferred.pendingQuestion.state.available, true)
  assert.equal(availability(p, 'flowers', '2026-11-24').status, 'check_due')
})

test('other physical actions can open early and persist beyond their planned day', () => {
  for (const [cropId, stepId, questionId] of [
    ['basil', 'pinch', 'readiness'], ['basil', 'harvest', 'readiness'],
    ['microgreens', 'turn', 'need'], ['microgreens', 'harvest', 'readiness'],
    ['tomato', 'stake', 'need'], ['tomato', 'harvest', 'readiness'],
    ['radish', 'soil', 'need'], ['radish', 'harvest', 'readiness'],
  ]) {
    const p = record(plant(cropId), stepId, questionId, 'ready', '2026-11-01')
    const early = availability(p, stepId, '2026-11-01')
    assert.ok(early.plannedOn > '2026-11-01')
    assert.equal(early.status, 'action_available')
    assert.equal(early.actionRequired, true)
    assert.equal(early.checkboxAvailable, true)
    assert.equal(early.overdue, false)
    const later = availability(p, stepId, '2027-02-01')
    assert.equal(later.status, 'action_available')
    assert.equal(later.overdue, false)
  }
})

test('a later reversible answer closes an action and never turns the physical task overdue', () => {
  let p = record(plant('basil'), 'harvest', 'readiness', 'ready', '2026-12-22')
  p = record(p, 'harvest', 'readiness', 'not_yet', '2026-12-23')
  const waiting = availability(p, 'harvest', '2026-12-24')
  assert.equal(waiting.status, 'check_waiting')
  assert.equal(waiting.nextCheckOn, '2026-12-25')
  assert.equal(waiting.checkboxAvailable, false)
  assert.equal(waiting.overdue, false)
  const due = availability(p, 'harvest', '2026-12-25')
  assert.equal(due.status, 'check_due')
  assert.equal(due.actionRequired, false)
  assert.equal(due.overdue, false)
  p = record(p, 'harvest', 'readiness', 'unsure', '2026-12-25')
  assert.equal(availability(p, 'harvest', '2026-12-25').nextCheckOn, '2026-12-25')
})

test('doneTasks takes priority, including migrated plants with no recorded observations', () => {
  const p = plant('tomato', '2026-11-01', {
    'step:sprouts': '2026-11-07', 'step:leaves': '2026-11-14', 'step:thin': '2026-11-21',
  })
  const sprouts = availability(p, 'sprouts')
  assert.equal(sprouts.status, 'completed')
  assert.equal(sprouts.checkboxAvailable, true)
  assert.equal(sprouts.awaitingAnswer, false)
  assert.equal(sprouts.blockedBy, null)
  assert.equal(sprouts.questions.find((q) => q.questionId === 'emergence').state.confirmed, false)
  assert.equal(availability(p, 'leaves').status, 'completed')
  assert.deepEqual(p.growth.checks, [])

  const updated = record(p, 'thin', 'need', 'not_applicable')
  assert.equal(availability(updated, 'thin').status, 'completed')
  assert.deepEqual(updated.doneTasks, p.doneTasks)

  const basil = plant('basil', '2026-11-01', { 'step:sprouts': '2026-11-07' })
  const noCover = record(basil, 'lid', 'cover', 'not_applicable')
  assert.equal(availability(noCover, 'sprouts').status, 'completed')
  assert.equal(availability(noCover, 'lid').status, 'blocked')
})

test('first checks and retries follow local calendar dates across months and years', () => {
  let p = plant('basil', '2026-12-28')
  const waiting = availability(p, 'sprouts', '2026-12-31')
  assert.equal(waiting.status, 'check_waiting')
  assert.equal(waiting.plannedOn, '2027-01-02')
  assert.equal(waiting.pendingQuestion.state.available, true)
  assert.equal(availability(p, 'sprouts', '2027-01-02').status, 'check_due')

  for (const [checkedOn, nextCheckOn] of [['2026-12-31', '2027-01-02'], ['2028-01-31', '2028-02-02']]) {
    p = record(p, 'sprouts', 'emergence', 'not_yet', checkedOn)
    assert.equal(availability(p, 'sprouts', checkedOn).nextCheckOn, nextCheckOn)
    assert.equal(availability(p, 'sprouts', nextCheckOn).status, 'check_due')
  }
})

test('the calculation leaves the input plant, stored history and plan step intact', () => {
  const p = record(plant('basil'), 'sprouts', 'emergence', 'ready')
  const planStep = Object.freeze({ ...step(p, 'lid') })
  const before = structuredClone({ p, planStep })
  Object.freeze(p.doneTasks)
  Object.freeze(p.growth.checks[0])
  Object.freeze(p.growth.checks)
  Object.freeze(p.growth)
  Object.freeze(p)

  assert.equal(getTaskAvailability(p, planStep, '2026-11-22').status, 'check_due')
  assert.deepEqual({ p, planStep }, before)
})

test('all sow steps and existing plant statuses still use the original care rules', async () => {
  // Vite resolves the extensionless imports used by the existing care module.
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, ws: false, watch: null },
  })
  try {
    const { getPlan, getTodayTasks, getStatus, lastWateredDate } = await server.ssrLoadModule('/src/lib/care.js')
    for (const { id, waterEvery } of CROPS) {
      const p = plant(id)
      const today = '2026-11-01'
      assert.equal(availability(p, 'sow', today), null)
      assert.equal(getTodayTasks(p, today).find((t) => t.key === 'step:sow').done, false)
      assert.equal(getPlan(p, today).find((s) => s.id === 'sow').status, 'today')
      assert.equal(getTodayTasks(p, '2026-11-02').find((t) => t.key === 'step:sow').overdue, true)

      p.doneTasks['step:sow'] = today
      assert.equal(availability(p, 'sow', today), null)
      assert.equal(getPlan(p, today).find((s) => s.id === 'sow').status, 'done')
      assert.equal(lastWateredDate(p), today)
      assert.equal(getStatus(p, today), 'happy')
      assert.equal(getTodayTasks(p, today).some((t) => t.moistureAction === 'check'), true)
      assert.equal(getTodayTasks(p, today).some((t) => t.key.startsWith('water:')), false)
      assert.equal(getStatus(p, `2026-11-0${waterEvery + 2}`), 'sad')
      assert.equal(getStatus(p, '2027-02-01'), 'sick')
      p.doneTasks['water:2027-02-01'] = '2027-02-01'
      assert.equal(getStatus(p, '2027-02-01'), 'harvest')
    }
  } finally {
    await server.close()
  }
})
