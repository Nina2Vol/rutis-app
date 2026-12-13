import { useRef, useState } from 'react'
import PlantCharacter from '../components/PlantCharacter'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const FORM = {
  login: { title: 'Вход в RUTIS', submit: 'Войти', action: 'signIn' },
  register: { title: 'Регистрация', submit: 'Зарегистрироваться', action: 'signUp' },
  reset: { title: 'Восстановление пароля', submit: 'Отправить письмо', action: 'requestPasswordReset' },
  recovery: { title: 'Новый пароль', submit: 'Сохранить пароль', action: 'updatePassword' },
}

export default function Login({ auth, recovery, linkError }) {
  const [mode, setMode] = useState(recovery ? 'recovery' : 'login')
  const [message, setMessage] = useState({ error: linkError })
  const [pending, setPending] = useState(false)
  const running = useRef(false)
  const config = FORM[mode]
  const hasPassword = mode !== 'reset'
  const newPassword = mode === 'register' || recovery

  function switchMode(nextMode) {
    setMode(nextMode)
    setMessage({})
  }

  async function submit(event) {
    event.preventDefault()
    if (running.current) return

    const form = event.currentTarget
    const values = new FormData(form)
    const email = values.get('email')?.trim()
    const password = values.get('password')
    if (newPassword && password !== values.get('confirmPassword')) {
      setMessage({ error: 'Пароли не совпадают.' })
      return
    }

    running.current = true
    setPending(true)
    setMessage({})
    if (hasPassword) form.elements.namedItem('password').value = ''
    if (newPassword) form.elements.namedItem('confirmPassword').value = ''
    try {
      const args = recovery ? [password] : mode === 'reset' ? [email] : [email, password]
      setMessage(await auth[config.action](...args))
    } catch {
      setMessage({ error: 'Не удалось выполнить запрос. Проверьте подключение и попробуйте снова.' })
    } finally {
      running.current = false
      setPending(false)
    }
  }

  async function cancelRecovery() {
    if (running.current) return
    running.current = true
    setPending(true)
    setMessage({})
    try {
      setMessage(await auth.signOut())
    } catch {
      setMessage({ error: 'Не удалось выйти. Проверьте подключение и попробуйте снова.' })
    } finally {
      running.current = false
      setPending(false)
    }
  }

  return (
    <main className="screen screen--form">
      <div className="login-head">
        <p className="logo">RUTIS</p>
        <PlantCharacter cropId="tomato" status="happy" size={140} />
        <h1>{config.title}</h1>
      </div>

      <form key={mode} className="form form--grow" onSubmit={submit} aria-busy={pending}>
        {!recovery && (
          <div className="field">
            <Label htmlFor="auth-email">Email</Label>
            <Input id="auth-email" name="email" type="email" autoComplete="email" required disabled={pending} />
          </div>
        )}
        {hasPassword && (
          <div className="field">
            <Label htmlFor="auth-password">{recovery ? 'Новый пароль' : 'Пароль'}</Label>
            <Input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={newPassword ? 'new-password' : 'current-password'}
              minLength={newPassword ? 6 : undefined}
              required
              disabled={pending}
            />
          </div>
        )}
        {newPassword && (
          <div className="field">
            <Label htmlFor="auth-confirm-password">Повторите пароль</Label>
            <Input
              id="auth-confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={6}
              required
              disabled={pending}
            />
          </div>
        )}
        <div className="form__submit">
          {message.error && <p className="text-2" role="alert">{message.error}</p>}
          {message.notice && <p className="text-2" role="status">{message.notice}</p>}
          <Button className="w-full" type="submit" disabled={pending}>
            {pending ? 'Подождите…' : config.submit}
          </Button>
          {mode === 'login' && (
            <>
              <Button type="button" variant="ghost" disabled={pending} onClick={() => switchMode('register')}>Создать аккаунт</Button>
              <Button type="button" variant="ghost" disabled={pending} onClick={() => switchMode('reset')}>Забыли пароль?</Button>
            </>
          )}
          {!recovery && mode !== 'login' && (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => switchMode('login')}>Ко входу</Button>
          )}
          {recovery && (
            <Button type="button" variant="ghost" disabled={pending} onClick={cancelRecovery}>Отменить и выйти</Button>
          )}
        </div>
      </form>
    </main>
  )
}
