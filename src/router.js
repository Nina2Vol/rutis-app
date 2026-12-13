// Простой hash-роутинг: #/ (Сегодня), #/garden, #/add, #/plant/:id. Кнопка «назад» в браузере работает.
import { useEffect, useState } from 'react'

function parse(hash) {
  const path = hash.replace(/^#/, '') || '/'
  if (path === '/add') return { name: 'add' }
  if (path === '/garden') return { name: 'garden' }
  const plant = path.match(/^\/plant\/([^/]+)$/)
  if (plant) return { name: 'plant', id: decodeURIComponent(plant[1]) }
  return { name: 'today' }
}

export function useRoute() {
  const [hash, setHash] = useState(() => globalThis.window?.location.hash ?? '')
  useEffect(() => {
    const onChange = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return parse(hash)
}

export function navigate(path) {
  window.location.hash = path
  window.scrollTo(0, 0)
}
