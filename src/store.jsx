import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { getCrop } from './data/crops.js'
import { openGardenV2 } from './lib/garden-bootstrap.js'
import { appendGrowthCheck, getLatestGrowthCheck } from './lib/growth-progress.js'
import { appendMoistureCheck, appendWatering, getMoistureCare } from './lib/moisture-care.js'
import { newId, SESSION_KEY } from './lib/storage.js'
import { loadGardenV2, saveGardenV2 } from './lib/storage-v2.js'
import { getTaskAvailability } from './lib/task-availability.js'
import { todayISO } from './lib/dates'

const StoreContext = createContext(null)
const STORAGE_UNAVAILABLE = 'Не удалось получить доступ к данным в браузере. Проверьте настройки браузера и попробуйте снова.'
const SAVE_FAILED = 'Не удалось сохранить изменение. Проверьте, доступно ли хранилище браузера, и попробуйте снова.'

function openingError(reason) {
  if (reason.startsWith('v2-write-')) {
    return 'Не удалось сохранить огород. Проверьте, доступно ли хранилище браузера, и попробуйте снова.'
  }
  if (reason.endsWith('-invalid-json') || reason.endsWith('-invalid-garden')) {
    return 'Не удалось открыть огород. Сохранённые данные повреждены или имеют неподдерживаемый формат.'
  }
  if (reason.endsWith('-storage-error')) return STORAGE_UNAVAILABLE
  return 'Не удалось открыть огород. Попробуйте снова.'
}

export function StoreProvider({ children, storage }) {
  const [session, setSession] = useState(null)
  const [restoring, setRestoring] = useState(true)
  const [restoreError, setRestoreError] = useState(null)
  const [loginError, setLoginError] = useState(null)
  const [saveError, setSaveError] = useState(null)
  const openedSession = useRef(null)
  const attemptedRestore = useRef(false)

  const applySession = useCallback((nextSession) => {
    openedSession.current = nextSession
    setSession(nextSession)
    setSaveError(null)
  }, [])

  const restoreSession = useCallback(() => {
    let user
    try {
      user = (storage ?? globalThis.localStorage).getItem(SESSION_KEY)
    } catch {
      setRestoreError(STORAGE_UNAVAILABLE)
      setRestoring(false)
      return
    }

    if (user?.trim()) {
      const result = openGardenV2({ userName: user, storage })
      if (result.status === 'ok') {
        applySession({ user, garden: result.garden })
        setRestoreError(null)
      } else {
        setRestoreError(openingError(result.reason))
      }
    } else {
      setRestoreError(null)
    }
    setRestoring(false)
  }, [applySession, storage])

  useEffect(() => {
    // The initial effect can be replayed by React Strict Mode.
    if (attemptedRestore.current) return
    attemptedRestore.current = true
    restoreSession()
  }, [restoreSession])

  function login(name) {
    const clean = name.trim()
    if (!clean) return false

    const result = openGardenV2({ userName: clean, storage })
    if (result.status !== 'ok') {
      setLoginError(openingError(result.reason))
      return false
    }

    try {
      (storage ?? globalThis.localStorage).setItem(SESSION_KEY, clean)
    } catch {
      setLoginError('Не удалось сохранить вход в браузере. Попробуйте снова.')
      return false
    }

    applySession({ user: clean, garden: result.garden })
    setLoginError(null)
    return true
  }

  function logout() {
    try {
      (storage ?? globalThis.localStorage).removeItem(SESSION_KEY)
    } catch {
      setSaveError('Не удалось завершить сеанс в браузере. Попробуйте выйти снова.')
      return
    }
    applySession(null)
  }

  function savePlants(update) {
    const current = openedSession.current
    if (!current) return false

    const { user, garden } = current
    const nextGarden = { ...garden, plants: update(garden.plants) }
    const result = saveGardenV2(user, nextGarden, storage)
    if (result.status !== 'ok') {
      setSaveError(SAVE_FAILED)
      return false
    }

    applySession({ user, garden: nextGarden })
    return true
  }

  function updatePlant(plantId, fn) {
    return savePlants((plants) => plants.map((p) => (p.id === plantId ? fn(p) : p)))
  }

  function addPlant({ cropId, name, sowDate, guided = false }) {
    const plantingDate = guided ? todayISO() : sowDate
    const plant = {
      id: newId(),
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
    return savePlants((plants) => [...plants, plant]) ? plant.id : null
  }

  function removePlant(plantId) {
    return savePlants((plants) => plants.filter((p) => p.id !== plantId))
  }

  // Отметить дело выполненным или снять отметку.
  function toggleTask(plantId, key) {
    const plant = openedSession.current?.garden.plants.find(({ id }) => id === plantId)
    if (!plant || key.startsWith('water:') || key.startsWith('moisture:')) return false

    const today = todayISO()
    if (!plant.doneTasks[key] && key.startsWith('step:')) {
      const step = getCrop(plant.cropId)?.steps.find(({ id }) => id === key.slice(5))
      const availability = step && getTaskAvailability(plant, step, today)
      if (availability && availability.status !== 'action_available') return false
    }

    return updatePlant(plantId, (p) => {
      const doneTasks = { ...p.doneTasks }
      if (doneTasks[key]) delete doneTasks[key]
      else doneTasks[key] = today
      return { ...p, doneTasks }
    })
  }

  function addNote(plantId, text) {
    const clean = text.trim()
    if (!clean) return false
    return updatePlant(plantId, (p) => ({
      ...p,
      notes: [{ id: newId(), date: todayISO(), text: clean }, ...p.notes],
    }))
  }

  function recordGrowthCheck(plantId, stepId, questionId, answer, eventId) {
    const plant = openedSession.current?.garden.plants.find(({ id }) => id === plantId)
    if (!plant) return false

    const checkedOn = todayISO()
    // A caller can reuse an event ID for a retry or provide a new ID for a
    // deliberate same-day repeat. Without it, consecutive identical answers are a no-op.
    if (eventId === undefined) {
      const latest = getLatestGrowthCheck(plant, stepId, questionId, checkedOn)
      if (latest?.checkedOn === checkedOn && latest.answer === answer) return true
    }

    const nextPlant = appendGrowthCheck(plant, {
      id: eventId === undefined ? newId() : eventId,
      stepId,
      questionId,
      checkedOn,
      answer,
    })
    if (!nextPlant) return false
    if (nextPlant === plant) return true

    return savePlants((plants) => plants.map((p) => (p === plant ? nextPlant : p)))
  }

  function saveMoistureChange(plant, nextPlant) {
    if (!nextPlant) return false
    if (nextPlant === plant) return true

    const { user } = openedSession.current
    if (loadGardenV2(user, storage).status !== 'ok') {
      setSaveError(SAVE_FAILED)
      return false
    }

    return savePlants((plants) => plants.map((p) => (p === plant ? nextPlant : p)))
  }

  function recordMoistureCheck(plantId, answer, eventId) {
    const plant = openedSession.current?.garden.plants.find(({ id }) => id === plantId)
    if (!plant) return false

    const previous = plant.moisture.checks.find((check) => check?.id === eventId)
    const nextPlant = appendMoistureCheck(plant, { id: eventId, date: previous?.date ?? todayISO(), answer })
    return saveMoistureChange(plant, nextPlant)
  }

  function recordWatering(plantId, eventId) {
    const plant = openedSession.current?.garden.plants.find(({ id }) => id === plantId)
    if (!plant) return false

    const today = todayISO()
    const previous = plant.moisture.waterings.find((watering) => watering?.id === eventId)
    const nextPlant = appendWatering(plant, { id: eventId, date: previous?.date ?? today })
    // A saved retry still succeeds after the watering has cleared the dry assessment.
    if (nextPlant && nextPlant !== plant &&
      (!getCrop(plant.cropId) || getMoistureCare(plant, today).wateringRequired !== true)) return false
    return saveMoistureChange(plant, nextPlant)
  }

  const value = {
    user: session?.user ?? null,
    plants: session?.garden.plants ?? [],
    restoring,
    restoreError,
    loginError,
    saveError,
    restoreSession,
    login,
    logout,
    addPlant,
    removePlant,
    toggleTask,
    addNote,
    recordGrowthCheck,
    recordMoistureCheck,
    recordWatering,
  }

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export function useStore() {
  return useContext(StoreContext)
}
