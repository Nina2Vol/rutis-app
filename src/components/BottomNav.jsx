import { GridIcon, PlusIcon, SunIcon } from './Icons'
import { navigate } from '../router'

// Нижняя панель: Сегодня · + · Огород.
export default function BottomNav({ active }) {
  return (
    <nav className="bottom-nav" aria-label="Разделы">
      <div className="bottom-nav__inner">
        <button
          className={`nav-item${active === 'today' ? ' nav-item--active' : ''}`}
          aria-current={active === 'today' ? 'page' : undefined}
          onClick={() => navigate('/')}
        >
          <SunIcon />
          <span>Сегодня</span>
        </button>
        <button className="nav-add" aria-label="Добавить растение" onClick={() => navigate('/add')}>
          <PlusIcon />
        </button>
        <button
          className={`nav-item${active === 'garden' ? ' nav-item--active' : ''}`}
          aria-current={active === 'garden' ? 'page' : undefined}
          onClick={() => navigate('/garden')}
        >
          <GridIcon />
          <span>Огород</span>
        </button>
      </div>
    </nav>
  )
}
