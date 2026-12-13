import { isCloudGarden } from './garden-cloud.js'

const UNAVAILABLE = 'Не удалось загрузить огород. Проверьте подключение и повторите попытку.'
const INVALID = 'Данные огорода повреждены или имеют неподдерживаемый формат.'
const CONFLICT = 'Огород изменился в другой вкладке. Загрузите свежую версию и проверьте действие перед повтором.'
const WRITE_ERROR = 'Не удалось подтвердить сохранение. Проверьте подключение и повторите действие.'
const UNCERTAIN = 'Результат сохранения неизвестен. Проверьте свежую версию огорода перед новым действием.'

export function createGardenStore({ repository, userId, isCurrent }) {
  let snapshot = { loading: true, garden: null, error: null, problem: null }
  let revision = null
  let lifetime
  let queue = Promise.resolve()
  const uncertain = new Map()
  const listeners = new Set()

  function publish(patch) {
    snapshot = { ...snapshot, ...patch }
    for (const listener of listeners) listener()
  }

  function active(signal) {
    return lifetime?.signal === signal && !signal.aborted && isCurrent()
  }

  function enqueue(run) {
    const signal = lifetime?.signal
    const result = queue.then(() => signal && active(signal) ? run(signal) : false)
    queue = result.catch(() => {})
    return result
  }

  function refresh() {
    return enqueue(async signal => {
      publish({ loading: true, error: null })
      const row = await repository.read(userId, signal)
      if (!active(signal)) return false
      if (row.status !== 'ok' || !isCloudGarden(row.state)) {
        const error = row.status === 'ok' || row.status === 'invalid' ? INVALID : UNAVAILABLE
        publish({ loading: false, error })
        return false
      }
      revision = row.revision
      publish({ garden: row.state, loading: false, error: null, problem: null })
      return true
    })
  }

  function accept(row, candidate) {
    // Two writes starting from the same revision cannot both commit.
    for (const [key, pending] of uncertain) {
      if (pending.previous === candidate.previous) uncertain.delete(key)
    }
    revision = row.revision
    publish({ garden: row.state, problem: null })
  }

  async function reconcile(candidate, signal) {
    const row = await repository.read(userId, signal)
    if (!active(signal)) return 'inactive'
    if (row.status === 'invalid' || (row.status === 'ok' && !isCloudGarden(row.state))) {
      publish({ error: INVALID })
      return 'unknown'
    }
    if (row.status !== 'ok') return 'unknown'
    if (row.revision === candidate.next.revision) {
      accept(row, candidate)
      return 'saved'
    }
    return row.revision === candidate.previous ? 'unchanged' : 'diverged'
  }

  function change(key, transform) {
    return enqueue(async signal => {
      if (!snapshot.garden || snapshot.error || snapshot.problem === CONFLICT) return false
      let candidate = uncertain.get(key)
      if (candidate) {
        const result = await reconcile(candidate, signal)
        if (!active(signal)) return false
        if (result === 'saved') return candidate.result
        if (result !== 'unchanged') {
          publish({ problem: result === 'diverged' ? UNCERTAIN : WRITE_ERROR })
          return false
        }
      } else {
        const { garden } = snapshot
        const update = transform(garden.plants)
        if (!update) {
          publish({ problem: 'Не удалось применить действие к текущему состоянию огорода.' })
          return false
        }
        if (update.plants === garden.plants) return update.result
        const state = { ...garden, plants: update.plants }
        if (!isCloudGarden(state)) return false
        candidate = { previous: revision, next: { state, revision: crypto.randomUUID() }, result: update.result }
      }
      const row = await repository.write(userId, candidate.previous, candidate.next, signal)
      if (!active(signal)) return false
      if (row.status === 'ok') {
        accept(row, candidate)
        return candidate.result
      }
      if (row.status !== 'conflict' || uncertain.has(key)) {
        uncertain.set(key, candidate)
        const result = await reconcile(candidate, signal)
        if (!active(signal)) return false
        if (result === 'saved') return candidate.result
        publish({ problem: result === 'diverged' ? UNCERTAIN : WRITE_ERROR })
        return false
      }
      publish({ problem: CONFLICT })
      return false
    })
  }

  return {
    start() {
      const current = new AbortController()
      lifetime = current
      queue = Promise.resolve()
      return { ready: refresh(), stop: () => current.abort() }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getSnapshot: () => snapshot,
    refresh,
    change,
  }
}
