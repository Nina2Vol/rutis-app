// Даты храним строками YYYY-MM-DD в локальном часовом поясе.

export function toISO(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function todayISO() {
  return toISO(new Date())
}

export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// Сколько дней от a до b (b - a). Math.round защищает от перехода на летнее время.
export function diffDays(aISO, bISO) {
  return Math.round((parseISO(bISO) - parseISO(aISO)) / 86400000)
}

export function addDays(iso, n) {
  const date = parseISO(iso)
  date.setDate(date.getDate() + n)
  return toISO(date)
}

// День роста: день посева = 1.
export function dayNumber(sowISO, todayIso) {
  return diffDays(sowISO, todayIso) + 1
}

export function formatDate(iso) {
  return parseISO(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
}
