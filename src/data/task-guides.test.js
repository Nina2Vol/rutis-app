import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CROPS } from './crops.js'
import { PLANTING_GUIDES } from './planting-guides.js'
import { getTaskGuide, TASK_GUIDES } from './task-guides.js'

function assertText(value, description) {
  assert.equal(typeof value, 'string', description)
  assert.ok(value.trim().length > 0, description)
}

function assertGuide(guide, id) {
  assert.ok(guide, `Missing guide for ${id}`)
  for (const field of ['title', 'why', 'when', 'result']) {
    assertText(guide[field], `${id}.${field}`)
  }
  assert.ok(Array.isArray(guide.steps) && guide.steps.length > 0, `${id}.steps`)
  guide.steps.forEach((step) => assertText(step, `${id}.steps`))
  if (guide.materials !== undefined) {
    assert.ok(Array.isArray(guide.materials) && guide.materials.length > 0, `${id}.materials`)
    guide.materials.forEach((material) => assertText(material, `${id}.materials`))
  }
  if (guide.caution !== undefined) assertText(guide.caution, `${id}.caution`)
}

test('each exact step ID in the crop catalogue has a complete guide', () => {
  assert.deepEqual(Object.keys(TASK_GUIDES).sort(), CROPS.map(({ id }) => id).sort())
  for (const crop of CROPS) {
    assert.deepEqual(
      Object.keys(TASK_GUIDES[crop.id].steps).sort(),
      crop.steps.map(({ id }) => id).sort(),
    )
    for (const step of crop.steps) {
      assertGuide(getTaskGuide(crop.id, `step:${step.id}`), `${crop.id}/${step.id}`)
    }
  }
})

test('all regular watering dates use their own crop guide', () => {
  const guides = CROPS.map(({ id }) => {
    const guide = getTaskGuide(id, 'water:2026-11-22')
    assertGuide(guide, `${id}/water`)
    assert.equal(getTaskGuide(id, 'water:2026-11-25'), guide)
    assert.notEqual(getTaskGuide(id, 'step:sow'), guide)
    assert.match(guide.caution, /только после фактического полива/)
    return guide
  })
  assert.equal(new Set(guides.map(({ title }) => title)).size, CROPS.length)
})

test('sowing guides reuse the five instructions from guided planting', () => {
  for (const { id } of CROPS) {
    assert.deepEqual(
      getTaskGuide(id, 'step:sow').steps,
      PLANTING_GUIDES[id].map(({ instruction }) => instruction),
    )
  }
})

test('a task label or an unknown ID does not resolve to a guide', () => {
  assert.equal(getTaskGuide('basil', 'Посеять семена'), undefined)
  assert.equal(getTaskGuide('basil', 'step:turn'), undefined)
  assert.equal(getTaskGuide('tomato', 'step:constructor'), undefined)
  assert.equal(getTaskGuide('unknown-crop', 'water:2026-11-22'), undefined)
})
