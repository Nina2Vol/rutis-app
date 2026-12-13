import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CROPS } from './crops.js'

const originalCrops = structuredClone(CROPS)
const { GROWTH_CHECKS, getNextGrowthCheckDate } = await import('./growth-checks.js')

test('covers exactly the 19 existing plan steps after sowing', () => {
  assert.deepEqual(Object.keys(GROWTH_CHECKS).sort(), CROPS.map(({ id }) => id).sort())

  let count = 0
  for (const { id, steps } of CROPS) {
    const checks = GROWTH_CHECKS[id]
    assert.equal(Object.hasOwn(checks, 'sow'), false)
    assert.deepEqual(
      Object.keys(checks).sort(),
      steps.filter((step) => step.id !== 'sow').map((step) => step.id).sort(),
    )
    count += Object.keys(checks).length
  }
  assert.equal(count, 19)
})

test('every step and question identifies its kind and supplies readable text', () => {
  for (const checks of Object.values(GROWTH_CHECKS)) {
    for (const { kind, questions } of Object.values(checks)) {
      assert.ok(['observation', 'action'].includes(kind))
      assert.ok(questions.length > 0)
      assert.equal(new Set(questions.map(({ id }) => id)).size, questions.length)

      for (const { id, question, explanation } of questions) {
        assert.ok(id.trim())
        assert.ok(question.trim().endsWith('?'))
        assert.ok(explanation.trim())
      }
    }
  }
})

test('preserves the 22 original question IDs and adds only the pollination question', () => {
  const expected = {
    basil: { sprouts: ['emergence'], lid: ['cover'], leaves: ['true_leaves'], thin: ['need'],
      pinch: ['readiness'], harvest: ['readiness'] },
    microgreens: { sprouts: ['emergence', 'cover'], turn: ['need'], harvest: ['readiness'] },
    tomato: { sprouts: ['emergence', 'cover'], leaves: ['true_leaves'], thin: ['need'], stake: ['need'],
      flowers: ['flowering', 'pollination_need'], harvest: ['readiness'] },
    radish: { sprouts: ['emergence', 'cover'], thin: ['need'], soil: ['need'], harvest: ['readiness'] },
  }
  let count = 0
  for (const [cropId, steps] of Object.entries(GROWTH_CHECKS)) {
    for (const [stepId, { questions }] of Object.entries(steps)) {
      assert.deepEqual(questions.map(({ id }) => id), expected[cropId][stepId])
      count += questions.length
    }
  }
  assert.equal(count, 23)
})

test('only thinning and cover allow the final skip answer', () => {
  const expected = {
    observation: ['ready', 'not_yet', 'unsure'],
    need: ['ready', 'not_needed_now', 'unsure'],
    thinning: ['ready', 'not_needed_now', 'not_applicable', 'unsure'],
    cover: ['ready', 'not_applicable', 'unsure'],
  }
  for (const checks of Object.values(GROWTH_CHECKS)) {
    for (const [stepId, { kind, questions }] of Object.entries(checks)) {
      for (const question of questions) {
        if (kind === 'observation') assert.equal(question.kind, 'observation')
        if (question.kind === 'observation') {
          assert.deepEqual(question.answers, expected.observation)
        } else {
          assert.equal(question.kind, 'action_needed')
          const answerSet = stepId === 'thin' ? 'thinning' : (question.id === 'cover' ? 'cover' : 'need')
          assert.deepEqual(question.answers, expected[answerSet])
        }
      }
    }
  }
})

test('cover removal requires confirmed emergence and has a separate question', () => {
  for (const [cropId, coverStepId] of [
    ['basil', 'lid'], ['microgreens', 'sprouts'], ['tomato', 'sprouts'], ['radish', 'sprouts'],
  ]) {
    const checks = GROWTH_CHECKS[cropId]
    const { readyRequires, answers } = checks[coverStepId].questions.find(({ id }) => id === 'cover')
    assert.deepEqual(readyRequires, { stepId: 'sprouts', questionId: 'emergence', answer: 'ready' })
    assert.ok(answers.includes('not_applicable'))
    const emergence = checks[readyRequires.stepId].questions.find(({ id }) => id === readyRequires.questionId)
    assert.equal(emergence.kind, 'observation')
    assert.ok(emergence.answers.includes(readyRequires.answer))
    assert.ok(!emergence.answers.includes('not_applicable'))
  }
})

test('flowering is an observation and confirming it unlocks the separate pollination question', () => {
  const { kind, questions } = GROWTH_CHECKS.tomato.flowers
  assert.equal(kind, 'action')
  assert.equal(questions.length, 2)
  assert.equal(questions[0].kind, 'observation')
  assert.equal(questions[0].id, 'flowering')
  const pollination = questions[1]
  assert.equal(pollination.id, 'pollination_need')
  assert.equal(pollination.question, 'Хочешь помочь опылению цветков томата?')
  assert.deepEqual(pollination.requires, { stepId: 'flowers', questionId: 'flowering', answer: 'ready' })
  assert.deepEqual(pollination.answerLabels, {
    ready: 'Да, покажи, как это сделать',
    not_needed_now: 'Сейчас не требуется',
    unsure: 'Не уверена',
  })
})

test('both deferred answers use the interval for the selected crop', () => {
  for (const [cropId, expected] of [
    ['basil', '2026-11-24'],
    ['microgreens', '2026-11-23'],
    ['tomato', '2026-11-24'],
    ['radish', '2026-11-24'],
  ]) {
    assert.equal(getNextGrowthCheckDate(cropId, 'not_yet', '2026-11-22'), expected)
    assert.equal(getNextGrowthCheckDate(cropId, 'not_needed_now', '2026-11-22'), expected)
  }
})

test('retry dates follow local calendar boundaries', () => {
  for (const [cropId, checkedOn, expected] of [
    ['basil', '2026-01-31', '2026-02-02'],
    ['microgreens', '2026-12-31', '2027-01-01'],
    ['tomato', '2026-12-30', '2027-01-01'],
    ['radish', '2028-02-28', '2028-03-01'],
    ['microgreens', '2028-02-28', '2028-02-29'],
    ['basil', '2026-03-07', '2026-03-09'],
  ]) {
    assert.equal(getNextGrowthCheckDate(cropId, 'not_yet', checkedOn), expected)
  }
})

test('unsure allows a same-day retry and definitive answers have no retry date', () => {
  const checkedOn = '2026-11-22'
  assert.equal(getNextGrowthCheckDate('basil', 'unsure', checkedOn), checkedOn)
  assert.equal(getNextGrowthCheckDate('basil', 'ready', checkedOn), null)
  assert.equal(getNextGrowthCheckDate('basil', 'not_applicable', checkedOn), null)
})

test('retry dates reject unknown inputs and invalid calendar dates', () => {
  assert.throws(() => getNextGrowthCheckDate('unknown', 'not_yet', '2026-11-22'), RangeError)
  assert.throws(() => getNextGrowthCheckDate('basil', 'unknown', '2026-11-22'), RangeError)
  assert.throws(() => getNextGrowthCheckDate('basil', 'not_yet', '2026-02-29'), RangeError)
  assert.throws(() => getNextGrowthCheckDate('basil', 'not_yet', '2026-2-1'), RangeError)
})

test('loading the catalogue and calculating a retry leave the plans and catalogue intact', () => {
  const before = structuredClone(GROWTH_CHECKS)
  getNextGrowthCheckDate('basil', 'not_yet', '2026-11-22')
  getNextGrowthCheckDate('microgreens', 'not_needed_now', '2026-11-22')
  assert.deepEqual(GROWTH_CHECKS, before)
  assert.deepEqual(CROPS, originalCrops)
})
