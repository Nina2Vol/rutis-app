import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { getCrop } from './data/crops.js'
import { createGardenStore } from './lib/garden-store.js'
import { appendGrowthCheck, getLatestGrowthCheck } from './lib/growth-progress.js'
import { appendMoistureCheck, appendWatering, getMoistureCare } from './lib/moisture-care.js'
import { newId } from './lib/storage.js'
import { getTaskAvailability } from './lib/task-availability.js'
import { todayISO } from './lib/dates'

const StoreContext = createContext(null)

export function createGardenActions(store) {
  function updatePlant(key, plantId, update) {
    return store.change(key, plants => {
      const index = plants.findIndex(plant => plant.id === plantId)
      if (index === -1) return null
      const next = update(plants[index])
      if (!next) return null
      return { plants: next === plants[index] ? plants : plants.with(index, next), result: true }
    })
  }

  function addPlant({ cropId, name, sowDate, guided = false }, id = newId()) {
    const plantingDate = guided ? todayISO() : sowDate
    const plant = {
      id,
      cropId,
      name,
      sowDate: plantingDate,
      doneTasks: guided ? { 'step:sow': plantingDate } : {},
      notes: [],
      planting: guided
        ? { mode: 'guided', confirmedOn: plantingDate, firstMoisture: 'done' }
        : { mode: 'already_planted', confirmedOn: null, firstMoisture: 'unknown' },
      growth: { checks: [], skippedActions: {} },
      moisture: { checks: [], waterings: [] },
      health: { assessments: [], issues: [] },
      harvest: { readyConfirmedOn: null, collections: [] },
    }
    return store.change(`plant:${id}`, plants => ({
      plants: plants.some(p => p.id === id) ? plants : [...plants, plant],
      result: id,
    }))
  }

  function removePlant(plantId) {
    return store.change(`remove:${plantId}`, plants => ({
      plants: plants.some(p => p.id === plantId) ? plants.filter(p => p.id !== plantId) : plants,
      result: true,
    }))
  }

  function toggleTask(plantId, key, checked) {
    const today = todayISO()
    return updatePlant(`task:${plantId}:${key}:${checked}`, plantId, plant => {
      if (key.startsWith('water:') || key.startsWith('moisture:')) return null
      const done = Boolean(plant.doneTasks[key])
      const next = checked ?? !done
      if (done === next) return plant

      if (next && key.startsWith('step:')) {
        const step = getCrop(plant.cropId)?.steps.find(({ id }) => id === key.slice(5))
        const availability = step && getTaskAvailability(plant, step, today)
        if (availability && availability.status !== 'action_available') return null
      }

      const doneTasks = { ...plant.doneTasks }
      if (next) doneTasks[key] = today
      else delete doneTasks[key]
      return { ...plant, doneTasks }
    })
  }

  function addNote(plantId, text, id = newId()) {
    const clean = text.trim()
    if (!clean) return Promise.resolve(false)
    const date = todayISO()
    return updatePlant(`note:${plantId}:${id}`, plantId, plant => {
      if (plant.notes.some(note => note.id === id)) return plant
      return { ...plant, notes: [{ id, date, text: clean }, ...plant.notes] }
    })
  }

  function recordGrowthCheck(plantId, stepId, questionId, answer, eventId) {
    const id = eventId ?? newId()
    const checkedOn = todayISO()
    return updatePlant(`growth:${plantId}:${id}`, plantId, plant => {
      if (eventId === undefined) {
        const latest = getLatestGrowthCheck(plant, stepId, questionId)
        if (latest?.checkedOn === checkedOn && latest.answer === answer) return plant
      }
      return appendGrowthCheck(plant, { id, stepId, questionId, answer, checkedOn })
    })
  }

  function recordMoistureCheck(plantId, answer, eventId) {
    const today = todayISO()
    return updatePlant(`moisture:${plantId}:${eventId}`, plantId, plant => {
      const previous = plant.moisture.checks.find(check => check?.id === eventId)
      return appendMoistureCheck(plant, { id: eventId, date: previous?.date ?? today, answer })
    })
  }

  function recordWatering(plantId, eventId) {
    const today = todayISO()
    return updatePlant(`watering:${plantId}:${eventId}`, plantId, plant => {
      const previous = plant.moisture.waterings.find(watering => watering?.id === eventId)
      const next = appendWatering(plant, { id: eventId, date: previous?.date ?? today })
      // A retry can still succeed after that watering has cleared the dry assessment.
      if (next && next !== plant &&
        (!getCrop(plant.cropId) || getMoistureCare(plant, today).wateringRequired !== true)) return null
      return next
    })
  }

  return { addPlant, removePlant, toggleTask, addNote, recordGrowthCheck, recordMoistureCheck, recordWatering }
}

export function StoreProvider({ children, repository, auth, user }) {
  const [store] = useState(() => {
    const isCurrent = () => {
      const state = auth.getSnapshot()
      return state.phase === 'signed-in' && state.user.id === user.id
    }
    return createGardenStore({ repository, userId: user.id, isCurrent })
  })
  const [actions] = useState(() => createGardenActions(store))
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  useEffect(() => {
    const { stop } = store.start()
    const unsubscribe = auth.subscribe(() => {
      const next = auth.getSnapshot()
      if (next.phase !== 'signed-in' || next.user.id !== user.id) stop()
    })
    return () => {
      unsubscribe()
      stop()
    }
  }, [store, auth, user.id])

  return (
    <StoreContext.Provider value={{
      ...state,
      ...actions,
      user: user.email,
      plants: state.garden?.plants ?? [],
      logout: auth.signOut,
      refresh: store.refresh,
    }}>
      {children}
    </StoreContext.Provider>
  )
}

export function useStore() {
  return useContext(StoreContext)
}
