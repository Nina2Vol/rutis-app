import { useState } from 'react'
import PlantCharacter from '../components/PlantCharacter'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useStore } from '../store'
import { navigate } from '../router'

// Мок-вход: любые имя и пароль открывают огород этого имени. Пароль пока не проверяется.
export default function Login() {
  const { login, loginError } = useStore()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')

  function submit(e) {
    e.preventDefault()
    if (!name.trim()) return
    if (login(name)) navigate('/')
  }

  return (
    <main className="screen screen--form">
      <div className="login-head">
        <p className="logo">RUTIS</p>
        <PlantCharacter cropId="tomato" status="happy" size={140} />
        <h1>Привет! Давай вырастим что-нибудь вкусное</h1>
        <p className="text-2">Дневник огорода для тех, кто выращивает впервые.</p>
      </div>

      <form className="form form--grow" onSubmit={submit}>
        <div className="field">
          <Label htmlFor="login-name">Имя</Label>
          <Input id="login-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" required />
        </div>
        <div className="field">
          <Label htmlFor="login-password">Пароль</Label>
          <Input
            id="login-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </div>
        <div className="form__submit">
          {loginError && <p className="text-2" role="alert">{loginError}</p>}
          <Button className="w-full" type="submit">
            {loginError ? 'Повторить попытку' : 'Войти'}
          </Button>
          <p className="hint">Данные хранятся только в этом браузере</p>
        </div>
      </form>
    </main>
  )
}
