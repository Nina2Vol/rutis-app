// Работа с localStorage. Все обращения в try/catch: в приватном режиме
// или при повреждённых данных приложение не падает, а начинает с пустого огорода.

const VERSION = 1
export const SESSION_KEY = 'rutis:session'

export function normalizeName(name) {
  return name.trim().toLowerCase()
}

export function gardenKey(name) {
  return `rutis:v${VERSION}:${normalizeName(name)}`
}

export function emptyGarden(userName) {
  return { version: VERSION, userName, plants: [] }
}

export function isValidGarden(data) {
  return (
    data &&
    data.version === VERSION &&
    Array.isArray(data.plants) &&
    data.plants.every(
      (p) =>
        p &&
        typeof p.id === 'string' &&
        typeof p.cropId === 'string' &&
        typeof p.sowDate === 'string' &&
        p.doneTasks &&
        typeof p.doneTasks === 'object' &&
        Array.isArray(p.notes),
    )
  )
}

export function loadGarden(userName) {
  try {
    const raw = localStorage.getItem(gardenKey(userName))
    if (!raw) return emptyGarden(userName)
    const data = JSON.parse(raw)
    return isValidGarden(data) ? data : emptyGarden(userName)
  } catch {
    return emptyGarden(userName)
  }
}

export function saveGarden(userName, garden) {
  try {
    localStorage.setItem(gardenKey(userName), JSON.stringify(garden))
  } catch {
    // Нет места или хранилище недоступно — данные останутся только до перезагрузки.
  }
}

export function loadSession() {
  try {
    const name = localStorage.getItem(SESSION_KEY)
    return name && name.trim() ? name : null
  } catch {
    return null
  }
}

export function saveSession(name) {
  try {
    if (name) localStorage.setItem(SESSION_KEY, name)
    else localStorage.removeItem(SESSION_KEY)
  } catch {
    // ignore
  }
}

export function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
