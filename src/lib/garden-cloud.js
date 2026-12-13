import { addDays } from './dates.js'
import { getCrop } from '../data/crops.js'
import { isValidGarden } from './storage-v2.js'

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function isLocalDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date
}

export function isCloudGarden(state) {
  return isValidGarden(state) && state.plants.every(plant =>
    getCrop(plant.cropId) &&
    isLocalDate(plant.sowDate) &&
    (plant.name === undefined || typeof plant.name === 'string') &&
    !Array.isArray(plant.doneTasks) &&
    Object.values(plant.doneTasks).every(isLocalDate) &&
    plant.notes.every(note => note && typeof note.id === 'string' &&
      typeof note.text === 'string' && isLocalDate(note.date)),
  )
}

export function createGardenRepository({ url, key, getSession, request = fetch }) {
  async function send(owner, options) {
    const { method, signal, previous, next } = options
    const { data, error } = await getSession()
    const session = data?.session
    if (error || session?.user?.id !== owner || !session.access_token || signal.aborted) {
      return { status: 'error' }
    }

    const endpoint = new URL('/rest/v1/gardens', url)
    endpoint.searchParams.set('select', 'user_id,state,revision')
    if (method !== 'POST') endpoint.searchParams.set('user_id', `eq.${owner}`)
    if (method === 'PATCH') endpoint.searchParams.set('revision', `eq.${previous}`)
    const headers = { apikey: key, Authorization: `Bearer ${session.access_token}` }
    if (next) {
      headers['Content-Type'] = 'application/json'
      headers.Prefer = 'return=representation'
    }

    const response = await request(endpoint, {
      method,
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      redirect: 'error',
      headers,
      body: next ? JSON.stringify(method === 'POST' ? { ...next, user_id: owner } : next) : undefined,
    })

    const rows = await response.json()
    if (method === 'POST' && response.status === 409 && rows?.code === '23505') {
      return { status: 'conflict' }
    }
    if (!response.ok || !Array.isArray(rows) || rows.length > 1) return { status: 'error' }
    if (!rows.length) {
      if (method === 'GET') return { status: 'ok', state: { version: 2, plants: [] }, revision: null }
      return { status: 'conflict' }
    }
    const [row] = rows
    if (row?.user_id !== owner || !UUID.test(row.revision) || !isCloudGarden(row.state)) {
      return { status: 'invalid' }
    }
    if (next && row.revision !== next.revision) return { status: 'error' }
    return { status: 'ok', state: row.state, revision: row.revision }
  }

  return {
    async read(owner, signal) {
      try {
        return await send(owner, { method: 'GET', signal })
      } catch {
        return { status: 'error' }
      }
    },
    async write(owner, previous, next, signal) {
      try {
        return await send(owner, { method: previous === null ? 'POST' : 'PATCH', previous, next, signal })
      } catch {
        return { status: 'error' }
      }
    },
  }
}
