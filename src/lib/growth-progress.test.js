import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appendGrowthCheck, getGrowthCheckState, getLatestGrowthCheck } from './growth-progress.js'
import { migrateGardenV1ToV2 } from './migration.js'

function plant(cropId = 'basil', doneTasks = {}) {
  const [result] = migrateGardenV1ToV2({
    version: 1,
    plants: [{ id: cropId, cropId, sowDate: '2026-11-01', doneTasks, notes: [] }],
  }).plants
  return result
}

function record(p, stepId, questionId, answer, checkedOn = '2026-11-22') {
  return appendGrowthCheck(p, {
    id: `event-${p.growth.checks.length + 1}`,
    stepId,
    questionId,
    checkedOn,
    answer,
  })
}

const emergence = (p, on = '2026-11-22') => getGrowthCheckState(p, 'sprouts', 'emergence', on)

test('preserves history and picks the latest date, with append order for answers on the same date', () => {
  let p = record(plant(), 'sprouts', 'emergence', 'not_yet', '2026-11-21')
  p = record(p, 'sprouts', 'emergence', 'unsure')
  p = record(p, 'sprouts', 'emergence', 'ready')
  p = record(p, 'sprouts', 'emergence', 'not_yet', '2026-11-20')

  assert.deepEqual(p.growth.checks.map(({ answer }) => answer), ['not_yet', 'unsure', 'ready', 'not_yet'])
  assert.equal(getLatestGrowthCheck(p, 'sprouts', 'emergence').id, 'event-3')
  assert.equal(emergence(p, '2026-11-21').latest.id, 'event-1')
})

test('recommends another check after not_yet, and supports checking before the recommended date', () => {
  const p = record(plant(), 'sprouts', 'emergence', 'not_yet')
  const state = emergence(p, '2026-11-23')
  assert.equal(state.confirmed, false)
  assert.equal(state.needsRepeat, true)
  assert.equal(state.nextCheckOn, '2026-11-24')
  assert.equal(state.available, true)
  assert.equal(emergence(p, '2026-11-24').available, true)
})

test('not_needed_now is temporary and uses the crop interval', () => {
  const p = record(plant('microgreens'), 'turn', 'need', 'not_needed_now')
  const state = getGrowthCheckState(p, 'turn', 'need', '2026-11-22')
  assert.equal(state.confirmed, false)
  assert.equal(state.needsRepeat, true)
  assert.equal(state.nextCheckOn, '2026-11-23')
  assert.equal(state.actionDone, false)
})

test('unsure permits another check on the same day without confirming the condition', () => {
  const p = record(plant(), 'sprouts', 'emergence', 'unsure')
  const state = emergence(p)
  assert.equal(state.confirmed, false)
  assert.equal(state.needsRepeat, true)
  assert.equal(state.nextCheckOn, '2026-11-22')
  assert.equal(state.available, true)
})

test('ready has no retry date and a later answer preserves an earlier milestone confirmation', () => {
  let p = record(plant(), 'sprouts', 'emergence', 'ready')
  p = record(p, 'sprouts', 'emergence', 'not_yet', '2026-11-23')
  const state = emergence(p, '2026-11-23')
  assert.equal(state.latest.answer, 'not_yet')
  assert.equal(state.confirmed, true)
  assert.equal(state.needsRepeat, false)
  assert.equal(state.nextCheckOn, null)
  assert.equal(state.available, false)
  assert.equal(state.canRecheck, false)
  assert.equal(emergence(p, '2026-11-21').confirmed, false)
})

test('first true leaves and tomato flowering stay confirmed after later answers', () => {
  for (const [cropId, stepId, questionId] of [
    ['basil', 'leaves', 'true_leaves'],
    ['tomato', 'leaves', 'true_leaves'],
    ['tomato', 'flowers', 'flowering'],
  ]) {
    let p = record(plant(cropId), stepId, questionId, 'ready')
    p = record(p, stepId, questionId, 'unsure')
    const state = getGrowthCheckState(p, stepId, questionId, '2026-11-22')
    assert.equal(state.latest.answer, 'unsure')
    assert.equal(state.confirmed, true)
    assert.equal(state.canRecheck, false)
    assert.equal(state.actionDone, false)
  }
})

test('the latest answer still controls changeable readiness and current action need', () => {
  for (const [stepId, questionId, newAnswer] of [
    ['harvest', 'readiness', 'not_yet'],
    ['thin', 'need', 'not_needed_now'],
  ]) {
    const ready = record(plant(), stepId, questionId, 'ready')
    const p = record(ready, stepId, questionId, newAnswer)
    assert.equal(getGrowthCheckState(ready, stepId, questionId, '2026-11-22').confirmed, true)
    assert.equal(getGrowthCheckState(ready, stepId, questionId, '2026-11-22').canRecheck, true)
    assert.equal(getGrowthCheckState(p, stepId, questionId, '2026-11-22').confirmed, false)
  }
})

test('pollination accepts no answer until flowering is confirmed and never marks the action done', () => {
  let p = plant('tomato')
  const pollination = (on = '2026-11-22') => getGrowthCheckState(p, 'flowers', 'pollination_need', on)

  for (const answer of ['ready', 'not_needed_now', 'unsure']) {
    assert.equal(record(p, 'flowers', 'pollination_need', answer), null)
  }
  assert.equal(pollination().available, false)
  assert.equal(pollination().waitingForPrerequisite, true)

  p = record(p, 'flowers', 'flowering', 'not_yet', '2026-11-21')
  assert.equal(pollination().available, false)
  p = record(p, 'flowers', 'flowering', 'ready')
  assert.equal(pollination('2026-11-21').available, false)
  assert.equal(pollination().available, true)
  assert.equal(pollination().confirmed, false)
  assert.equal(pollination().waitingForPrerequisite, false)
  assert.equal(pollination().actionDone, false)

  p = record(p, 'flowers', 'pollination_need', 'ready')
  assert.equal(pollination().confirmed, true)
  assert.equal(pollination().actionDone, false)
  assert.deepEqual(p.doneTasks, {})

  p = record(p, 'flowers', 'pollination_need', 'not_needed_now')
  assert.equal(pollination().confirmed, false)
  assert.equal(pollination().nextCheckOn, '2026-11-24')
  p = record(p, 'flowers', 'pollination_need', 'unsure')
  assert.equal(pollination().available, true)
  assert.equal(pollination().nextCheckOn, '2026-11-22')
})

test('thinning can be skipped with no scheduled retry and manually checked again', () => {
  for (const cropId of ['basil', 'tomato', 'radish']) {
    const p = record(plant(cropId), 'thin', 'need', 'not_applicable')
    const skipped = getGrowthCheckState(p, 'thin', 'need', '2026-11-22')
    assert.equal(skipped.notApplicable, true)
    assert.equal(skipped.available, false)
    assert.equal(skipped.nextCheckOn, null)
    assert.equal(skipped.canRecheck, true)
    assert.equal(skipped.stepDone, false)
    assert.deepEqual(p.doneTasks, {})
    assert.deepEqual(p.growth.skippedActions, {})

    const updated = record(p, 'thin', 'need', 'ready', '2026-11-23')
    const reconsidered = getGrowthCheckState(updated, 'thin', 'need', '2026-11-23')
    assert.equal(reconsidered.notApplicable, false)
    assert.equal(reconsidered.confirmed, true)
    assert.equal(reconsidered.actionDone, false)
    assert.deepEqual(updated.growth.checks.map(({ answer }) => answer), ['not_applicable', 'ready'])
  }
})

test('old flowering answers and old completion marks retain their separate meanings', () => {
  const migrated = plant('tomato', { 'step:flowers': '2026-11-15' })
  const state = (p) => getGrowthCheckState(p, 'flowers', 'pollination_need', '2026-11-22')
  assert.equal(state(migrated).stepDone, true)
  assert.equal(state(migrated).available, false)
  assert.equal(state(migrated).latest, null)

  const oldAnswer = { id: 'old-flowering', stepId: 'flowers', questionId: 'flowering',
    checkedOn: '2026-11-17', answer: 'ready' }
  migrated.growth.checks.push(oldAnswer)
  assert.equal(state(migrated).available, true)
  assert.equal(state(migrated).confirmed, false)
  const updated = record(migrated, 'flowers', 'pollination_need', 'ready')
  assert.deepEqual(updated.growth.checks[0], oldAnswer)
  assert.deepEqual(updated.doneTasks, { 'step:flowers': '2026-11-15' })
})

test('not_applicable ends retries for cover alone, leaving emergence and the task open', () => {
  const p = record(plant('tomato'), 'sprouts', 'cover', 'not_applicable')
  const state = getGrowthCheckState(p, 'sprouts', 'cover', '2026-11-22')
  assert.equal(state.notApplicable, true)
  assert.equal(state.confirmed, false)
  assert.equal(state.needsRepeat, false)
  assert.equal(state.nextCheckOn, null)
  assert.equal(state.available, false)
  assert.equal(state.canRecheck, false)
  assert.equal(state.waitingForPrerequisite, false)
  assert.equal(state.stepDone, false)
  assert.equal(emergence(p).confirmed, false)
  assert.equal(emergence(p).available, true)
  assert.deepEqual(p.growth.skippedActions, {})
})

test('the cover action waits for emergence on the same plant, including across steps', () => {
  for (const [cropId, stepId] of [['basil', 'lid'], ['tomato', 'sprouts']]) {
    let p = record(plant(cropId), stepId, 'cover', 'ready')
    const cover = (on) => getGrowthCheckState(p, stepId, 'cover', on)
    assert.equal(cover('2026-11-22').confirmed, true)
    assert.equal(cover('2026-11-22').waitingForPrerequisite, true)
    p = record(p, 'sprouts', 'emergence', 'ready', '2026-11-23')
    assert.equal(cover('2026-11-22').waitingForPrerequisite, true)
    assert.equal(cover('2026-11-23').waitingForPrerequisite, false)
    assert.equal(cover('2026-11-23').actionDone, false)
  }
})

test('validates the catalog question and its specific answer options and requires a real local date', () => {
  const p = plant()
  assert.equal(record(p, 'sprouts', 'emergence', 'not_applicable'), null)
  assert.equal(record(p, 'lid', 'cover', 'not_yet'), null)
  assert.equal(record(p, 'thin', 'need', 'not_yet'), null)
  assert.equal(record(p, 'sprouts', 'cover', 'ready'), null)
  assert.equal(record(p, 'unknown', 'emergence', 'ready'), null)
  assert.equal(record(p, 'sprouts', 'emergence', 'ready', '2026-02-29'), null)
  assert.equal(emergence(p, '2026-2-1'), null)
})

test('isolates plants and questions with the same catalog ID on different steps', () => {
  const first = record(plant(), 'pinch', 'readiness', 'ready')
  const second = { ...plant(), id: 'other-basil' }
  assert.equal(getLatestGrowthCheck(first, 'harvest', 'readiness'), null)
  assert.equal(getLatestGrowthCheck(second, 'pinch', 'readiness'), null)
})

test('keeps migrated completion and does not infer confirmation or physical completion from a check', () => {
  const p = plant('tomato', { 'step:sprouts': '2026-11-07' })
  const state = emergence(p)
  assert.equal(state.stepDone, true)
  assert.equal(state.actionDone, true)
  assert.equal(state.confirmed, false)
  assert.equal(state.latest, null)

  const updated = record(p, 'harvest', 'readiness', 'ready')
  const harvest = getGrowthCheckState(updated, 'harvest', 'readiness', '2026-11-22')
  assert.deepEqual(updated.doneTasks, p.doneTasks)
  assert.equal(harvest.confirmed, true)
  assert.equal(harvest.actionDone, false)
})

test('keeps all input objects intact and reuses unrelated groups', () => {
  const p = plant()
  const original = structuredClone(p)
  Object.freeze(p.growth.checks)
  Object.freeze(p.growth)
  Object.freeze(p)
  const updated = record(p, 'sprouts', 'emergence', 'ready')
  emergence(updated)
  assert.deepEqual(p, original)
  for (const key of ['doneTasks', 'notes', 'planting', 'moisture', 'health', 'harvest']) {
    assert.equal(updated[key], p[key])
  }
  assert.equal(updated.growth.skippedActions, p.growth.skippedActions)
})

test('calculates retries across month, leap day and year boundaries', () => {
  for (const [cropId, checkedOn, nextCheckOn] of [
    ['basil', '2026-01-31', '2026-02-02'],
    ['radish', '2028-02-28', '2028-03-01'],
    ['microgreens', '2028-02-28', '2028-02-29'],
    ['microgreens', '2026-12-31', '2027-01-01'],
  ]) {
    const p = record(plant(cropId), 'sprouts', 'emergence', 'not_yet', checkedOn)
    assert.equal(emergence(p, checkedOn).nextCheckOn, nextCheckOn)
  }
})
