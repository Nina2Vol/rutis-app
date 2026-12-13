import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

const loginHeading = page => page.getByRole('heading', { name: 'Вход в RUTIS', exact: true })
const gardenHeading = page => page.getByRole('heading', { name: 'Огород', exact: true })
const navigation = page => page.getByRole('navigation', { name: 'Разделы' })

async function signIn(page, email, password) {
  await expect(loginHeading(page)).toBeVisible()
  try {
    await page.getByLabel('Email', { exact: true }).fill(email)
    await page.getByLabel('Пароль', { exact: true }).fill(password)
  } catch {
    throw new Error('Не удалось заполнить форму входа.')
  }
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await expect(navigation(page)).toBeVisible()
}

async function signOut(page) {
  await navigation(page).getByRole('button', { name: 'Сегодня', exact: true }).click()
  await page.getByRole('button', { name: 'Выйти', exact: true }).click()
  await expect(loginHeading(page)).toBeVisible()
}

const { E2E_EMAIL, E2E_PASSWORD, E2E_B_EMAIL, E2E_B_PASSWORD, RUTIS_DEPLOY_REVISION } = process.env

test.beforeAll(() => {
  if (!E2E_EMAIL?.trim() || !E2E_PASSWORD?.trim()) {
    throw new Error('Задайте E2E_EMAIL и E2E_PASSWORD для отдельного тестового аккаунта.')
  }
  if (Boolean(E2E_B_EMAIL?.trim()) !== Boolean(E2E_B_PASSWORD?.trim()) ||
      E2E_B_EMAIL?.trim().toLowerCase() === E2E_EMAIL.trim().toLowerCase()) {
    throw new Error('Для проверки изоляции задайте E2E_B_EMAIL и E2E_B_PASSWORD отдельного аккаунта B.')
  }
})

test('опубликованный RUTIS сохраняет растение и закрывает доступ после выхода', async ({ page, baseURL }) => {
  const name = `E2E ${randomUUID()}`
  const gardenURL = new URL('#/garden', baseURL).href
  const card = page.getByRole('button').filter({ has: page.getByText(name, { exact: true }) })
  const plantHeading = page.getByRole('heading', { name, exact: true })

  await test.step('HTTPS, ресурсы и экран входа', async () => {
    const response = await page.goto(baseURL)
    expect(response?.ok()).toBe(true)
    await expect(page).toHaveURL(baseURL)
    if (RUTIS_DEPLOY_REVISION) {
      await expect(page.locator('meta[name="rutis-revision"]')).toHaveAttribute('content', RUTIS_DEPLOY_REVISION)
    }
    await expect(loginHeading(page)).toBeVisible()
    await expect(page.locator('body')).toHaveCSS('font-family', /Onest/)
    const character = page.getByRole('img', { name: /Томат черри/ })
    await expect.poll(() => character.evaluate(image => image.naturalWidth)).toBeGreaterThan(0)
  })

  await test.step('Вход и добавление растения', async () => {
    await signIn(page, E2E_EMAIL, E2E_PASSWORD)
    await navigation(page).getByRole('button', { name: 'Огород', exact: true }).click()
    await expect(gardenHeading(page)).toBeVisible()
    await expect(card).toHaveCount(0)
    await navigation(page).getByRole('button', { name: 'Добавить растение', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Что посадим?', exact: true })).toBeVisible()
    await page.getByText('Базилик', { exact: true }).click()
    await page.getByRole('button', { name: 'Я уже посадила', exact: true }).click()
    await page.getByLabel('Имя (необязательно)', { exact: true }).fill(name)
    await page.getByRole('button', { name: 'Посадить', exact: true }).click()
    await expect(gardenHeading(page)).toBeVisible()
    await expect(card).toBeVisible()
  })

  const plantURL = await test.step('Повторная загрузка огорода и прямая ссылка', async () => {
    await page.reload()
    await expect(card).toBeVisible()
    await card.click()
    await expect(plantHeading).toBeVisible()
    await expect(page).toHaveURL(/#\/plant\/[^/]+$/)
    const url = page.url()
    await page.goto('about:blank')
    await page.goto(url)
    await expect(plantHeading).toBeVisible()
    return url
  })

  await test.step('После выхода огород и карточка скрыты', async () => {
    await signOut(page)
    await page.goto(gardenURL)
    await page.reload()
    await expect(loginHeading(page)).toBeVisible()
    await expect(gardenHeading(page)).toHaveCount(0)
    await expect(card).toHaveCount(0)
    await page.goto(plantURL)
    await expect(loginHeading(page)).toBeVisible()
    await expect(plantHeading).toHaveCount(0)
  })

  if (E2E_B_EMAIL?.trim()) {
    await test.step('У второго аккаунта нет доступа к растению', async () => {
      await signIn(page, E2E_B_EMAIL, E2E_B_PASSWORD)
      await expect(page.getByText('Растение не найдено.', { exact: true })).toBeVisible()
      await navigation(page).getByRole('button', { name: 'Огород', exact: true }).click()
      await expect(gardenHeading(page)).toBeVisible()
      await expect(card).toHaveCount(0)
      await signOut(page)
    })
  }

  await test.step('Удаление только созданного растения', async () => {
    await signIn(page, E2E_EMAIL, E2E_PASSWORD)
    await page.goto(plantURL)
    await expect(plantHeading).toBeVisible()
    await page.getByRole('button', { name: 'Удалить растение', exact: true }).click()
    const dialog = page.getByRole('alertdialog', { name: `Удалить «${name}»?` })
    await dialog.getByRole('button', { name: 'Удалить', exact: true }).click()
    await expect(gardenHeading(page)).toBeVisible()
    await page.reload()
    await expect(gardenHeading(page)).toBeVisible()
    await expect(card).toHaveCount(0)
  })
})
