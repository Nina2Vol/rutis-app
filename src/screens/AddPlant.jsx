import { useState } from 'react'
import PlantCharacter from '../components/PlantCharacter'
import PlantingGuide from '../components/PlantingGuide'
import { CROPS, getCrop } from '../data/crops'
import { todayISO } from '../lib/dates'
import { navigate } from '../router'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useStore } from '../store'
import { useGardenSave } from '../lib/use-garden-save'

export default function AddPlant() {
  const { addPlant } = useStore()
  const { save, pending, failed } = useGardenSave()
  const today = todayISO()
  const [cropId, setCropId] = useState(null)
  const [mode, setMode] = useState(null)
  const [when, setWhen] = useState('today') // today | date
  const [sowDate, setSowDate] = useState(today)
  const [name, setName] = useState('')

  const date = when === 'today' ? today : sowDate
  const crop = getCrop(cropId)
  const valid = crop && date && date <= today

  function submit(e) {
    e.preventDefault()
    if (!valid) return
    const details = { cropId, sowDate: date, name: name.trim() || crop.name }
    save(JSON.stringify(details), id => addPlant(details, id), () => navigate('/garden'))
  }

  if (mode === 'guide') {
    return (
      <PlantingGuide
        crop={crop}
        onExit={() => setMode(null)}
        onConfirm={(plantName, id) => addPlant({ cropId, name: plantName.trim() || crop.name, guided: true }, id)}
        onSaved={() => navigate('/garden')}
      />
    )
  }

  return (
    <main className="screen screen--form">
      <button
        className="back"
        disabled={pending}
        type="button"
        onClick={() => mode === 'manual' ? setMode(null) : navigate('/garden')}
      >
        ← Назад
      </button>
      <h1>Что посадим?</h1>

      <fieldset className="crop-picker" disabled={pending}>
        <legend className="sr-only">Культура</legend>
        {CROPS.map((c) => (
          <label key={c.id} className={`crop-option${cropId === c.id ? ' crop-option--active' : ''}`}>
            <input
              type="radio"
              name="crop"
              value={c.id}
              checked={cropId === c.id}
              onChange={() => setCropId(c.id)}
            />
            <PlantCharacter cropId={c.id} status="happy" size={72} />
            <span>{c.name}</span>
          </label>
        ))}
      </fieldset>

      {crop && !mode && (
        <div className="form__submit">
          <Button type="button" onClick={() => setMode('guide')}>Посадить вместе с RUTIS</Button>
          <Button type="button" variant="secondary" onClick={() => setMode('manual')}>
            Я уже посадила
          </Button>
        </div>
      )}

      {mode === 'manual' && (
        <form className="form form--grow" onSubmit={submit}>
          <fieldset className="group" disabled={pending}>
            <legend className="group__title">Когда?</legend>
            <div className="chips">
              <label className={`chip${when === 'today' ? ' chip--active' : ''}`}>
                <input type="radio" name="when" checked={when === 'today'} onChange={() => setWhen('today')} />
                Сегодня
              </label>
              <label className={`chip${when === 'date' ? ' chip--active' : ''}`}>
                <input type="radio" name="when" checked={when === 'date'} onChange={() => setWhen('date')} />
                Выбрать дату
              </label>
            </div>
            {when === 'date' && (
              <div className="field">
                <Label htmlFor="sow-date">Дата посева</Label>
                <Input
                  id="sow-date"
                  type="date"
                  value={sowDate}
                  max={today}
                  onChange={(e) => setSowDate(e.target.value)}
                  required
                />
              </div>
            )}
          </fieldset>

          <div className="field">
            <Label htmlFor="plant-name">Имя (необязательно)</Label>
            <Input
              id="plant-name"
              disabled={pending}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`Например, ${crop.name} на окне`}
              maxLength={40}
            />
          </div>

          {failed && <p role="alert">Не удалось сохранить растение. Попробуйте ещё раз.</p>}
          <Button className="form__submit w-full" type="submit" disabled={!valid || pending}>
            {pending ? 'Сохраняем…' : 'Посадить'}
          </Button>
        </form>
      )}
    </main>
  )
}
