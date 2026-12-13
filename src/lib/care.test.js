import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getPlan, getTodayTasks } from './care.js'
import { appendGrowthCheck } from './growth-progress.js'
import { appendMoistureCheck, appendWatering } from './moisture-care.js'
import { getTaskGuide } from '../data/task-guides.js'

const NOW = '2026-11-22'

function plant(cropId, sowDate) {
  return { cropId, sowDate, doneTasks: {}, growth: { checks: [], skippedActions: {} } }
}

function record(p, stepId, questionId, answer, checkedOn = NOW) {
  return appendGrowthCheck(p, { id: String(p.growth.checks.length), stepId, questionId, answer, checkedOn })
}

function task(p, stepId, on = NOW) {
  return getTodayTasks(p, on).find(({ key }) => key === `step:${stepId}`)
}

function plan(p, stepId, on = NOW) {
  return getPlan(p, on).find(({ id }) => id === stepId)
}

test('today shows the first due question for each crop and picks the next part once answered', () => {
  for (const [cropId, sowDate] of [
    ['basil', '2026-11-17'], ['microgreens', '2026-11-20'], ['tomato', '2026-11-16'], ['radish', '2026-11-19'],
  ]) {
    const p = plant(cropId, sowDate)
    assert.equal(task(p, 'sprouts', '2026-11-21'), undefined)
    assert.deepEqual(task(p, 'sprouts').check, { stepId: 'sprouts', questionId: 'emergence' })
    assert.equal(getTodayTasks(p, NOW).filter(({ key }) => key === 'step:sprouts').length, 1)
    assert.equal(task(p, 'sprouts').overdue, false)

    const confirmed = record(p, 'sprouts', 'emergence', 'ready')
    if (cropId === 'basil') {
      assert.equal(task(confirmed, 'sprouts'), undefined)
      assert.equal(plan(confirmed, 'sprouts').status, 'confirmed')
      assert.deepEqual(task(confirmed, 'lid', '2026-11-24').check, { stepId: 'lid', questionId: 'cover' })
    } else {
      assert.deepEqual(task(confirmed, 'sprouts').check, { stepId: 'sprouts', questionId: 'cover' })
    }
  }
})

test('waiting, blocked and skipped growth steps stay out of the daily list', () => {
  let p = plant('basil', '2026-10-25')
  p = record(p, 'sprouts', 'emergence', 'not_yet')
  p = record(p, 'pinch', 'readiness', 'not_yet')
  p = record(p, 'thin', 'need', 'not_applicable')
  for (const [stepId, status] of [
    ['sprouts', 'check_waiting'], ['lid', 'blocked'], ['thin', 'action_not_needed'],
    ['pinch', 'check_waiting'],
  ]) {
    assert.equal(task(p, stepId), undefined)
    assert.equal(plan(p, stepId).status, status)
  }
  assert.equal(plan(p, 'sprouts').availability.nextCheckOn, '2026-11-24')
  assert.deepEqual(task(p, 'sprouts', '2026-11-24').check, { stepId: 'sprouts', questionId: 'emergence' })
})

test('both views agree on lighting-only and combined cover actions, including after marking done', () => {
  for (const [cropId, stepId, onlyLight, withCover] of [
    ['basil', 'lid', 'Обеспечить свет базилику', 'Убрать укрытие и обеспечить свет'],
    ['microgreens', 'sprouts', 'Поставить микрозелень на свет', 'Убрать укрытие и поставить на свет'],
  ]) {
    for (const [answer, expected] of [['ready', withCover], ['not_applicable', onlyLight]]) {
      let p = record(plant(cropId, '2026-11-21'), stepId, 'cover', answer)
      assert.equal(task(p, stepId), undefined)
      p = record(p, 'sprouts', 'emergence', 'ready')
      assert.equal(task(p, stepId).label, expected)
      assert.equal(plan(p, stepId).text, expected)
      assert.equal(plan(p, stepId).status, 'action_available')
      assert.equal(task(p, stepId, '2026-12-01').overdue, false)
      p.doneTasks[`step:${stepId}`] = NOW
      assert.equal(task(p, stepId).done, true)
      assert.equal(task(p, stepId).label, expected)
      assert.equal(plan(p, stepId).status, 'completed')
    }
  }
})

test('no cover confirms tomato or radish sprouts and early radish harvest keeps its key', () => {
  for (const cropId of ['tomato', 'radish']) {
    const emerged = record(plant(cropId, '2026-11-21'), 'sprouts', 'emergence', 'ready')
    const p = record(emerged, 'sprouts', 'cover', 'not_applicable')
    assert.equal(task(p, 'sprouts'), undefined)
    assert.equal(plan(p, 'sprouts').status, 'confirmed')
    assert.equal(plan(p, 'sprouts').availability.checkboxAvailable, false)
    assert.deepEqual(p.doneTasks, {})
  }
  const p = record(plant('radish', '2026-11-21'), 'harvest', 'readiness', 'ready')
  assert.equal(task(p, 'harvest').key, 'step:harvest')
  assert.equal(task(p, 'harvest').label, 'Собрать урожай, когда корнеплод достигнет подходящего размера')
  assert.equal(task(p, 'harvest').done, false)
})

test('pollination appears only when requested and old marks stay visible on their original plan day', () => {
  let p = record(plant('tomato', '2026-10-04'), 'flowers', 'flowering', 'ready')
  assert.deepEqual(task(p, 'flowers').check, { stepId: 'flowers', questionId: 'pollination_need' })
  p = record(p, 'flowers', 'pollination_need', 'ready')
  assert.equal(task(p, 'flowers').growthStatus, 'action_available')
  p = record(p, 'flowers', 'pollination_need', 'not_needed_now')
  assert.equal(task(p, 'flowers'), undefined)
  assert.equal(plan(p, 'flowers').status, 'check_waiting')

  const legacy = plant('tomato', '2026-10-04')
  legacy.doneTasks['step:flowers'] = '2026-10-05'
  assert.equal(task(legacy, 'flowers').done, true)
  assert.equal(task(legacy, 'flowers', '2026-11-23'), undefined)
  assert.equal(plan(legacy, 'flowers', '2026-11-23').status, 'completed')
})

test('the task list contains one moisture check or one conditional watering action, with the original guide', () => {
  for (const cropId of ['basil', 'microgreens', 'tomato', 'radish']) {
    const p = { ...plant(cropId, NOW), name: 'На окне', moisture: { checks: [], waterings: [] } }
    const moistureTasks = (p, on = NOW) => getTodayTasks(p, on).filter(({ key }) => !key.startsWith('step:'))
    assert.deepEqual(moistureTasks(p).map(({ moistureAction }) => moistureAction), ['check'])
    const dry = appendMoistureCheck(p, { id: 'dry', date: NOW, answer: 'dry' })
    assert.deepEqual(moistureTasks(dry), [{
      key: 'moisture:water', label: 'Полить На окне', guideKey: `water:${NOW}`,
      moistureAction: 'water', done: false, overdue: false,
    }])
    assert.ok(getTaskGuide(cropId, moistureTasks(dry)[0].guideKey))
    assert.equal(moistureTasks(dry, '2026-11-28')[0].moistureAction, 'water')
    assert.deepEqual(dry.moisture.waterings, [])

    for (const answer of ['moist', 'soggy']) {
      const checked = appendMoistureCheck(dry, { id: answer, date: NOW, answer })
      assert.deepEqual(moistureTasks(checked), [])
      assert.equal(moistureTasks(checked, '2026-11-23')[0].moistureAction, 'check')
      assert.deepEqual(checked.moisture.waterings, [])
    }
    const watered = appendWatering(dry, { id: 'watering', date: NOW })
    assert.deepEqual(moistureTasks(watered), [])
    assert.deepEqual(watered.doneTasks, {})
  }
})

test('first guided moisture and historical watering feed the next check without old tasks or duplicate events', () => {
  for (const [cropId, due] of [
    ['basil', '2026-11-24'], ['microgreens', '2026-11-23'], ['tomato', '2026-11-25'], ['radish', '2026-11-24'],
  ]) {
    const original = plant(cropId, NOW)
    const guided = {
      ...original,
      planting: { mode: 'guided', confirmedOn: NOW, firstMoisture: 'done' },
      doneTasks: { 'step:sow': NOW },
    }
    const old = { ...original, doneTasks: { [`water:${NOW}`]: NOW } }
    for (const p of [guided, old]) {
      assert.ok(!getTodayTasks(p, NOW).some(({ key, moistureAction }) => moistureAction || key.startsWith('water:')))
      assert.equal(getTodayTasks(p, due).filter(({ moistureAction }) => moistureAction).length, 1)
      assert.equal(getTodayTasks(p, due).find(({ moistureAction }) => moistureAction).moistureAction, 'check')
    }
  }
})
