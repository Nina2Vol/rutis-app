import { useEffect, useRef, useState } from 'react'
import { newId } from './storage.js'

export function useGardenSave() {
  const running = useRef(false)
  const mounted = useRef(false)
  const attempt = useRef(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  async function save(identity, action, onSaved) {
    if (running.current) return
    if (attempt.current?.identity !== identity) attempt.current = { identity, id: newId() }
    running.current = true
    setPending(true)
    setFailed(false)

    try {
      const confirmed = await action(attempt.current.id)
      if (!mounted.current) return
      if (confirmed) {
        attempt.current = null
        onSaved?.(confirmed)
      } else {
        setFailed(true)
      }
    } catch {
      if (mounted.current) setFailed(true)
    } finally {
      running.current = false
      if (mounted.current) setPending(false)
    }
  }

  return { save, pending, failed }
}
