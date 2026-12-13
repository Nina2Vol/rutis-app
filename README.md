# RUTIS

RUTIS — дневник домашнего огорода. В нём можно выбрать культуру, записать посадку и следить за уходом от посева до урожая. [Сайт на GitHub Pages](https://nina2vol.github.io/rutis-app/)

- Каталог с базиликом, микрозеленью, томатом черри и редисом.
- Пошаговая посадка, список дел на сегодня, план ухода, проверки влажности и роста, заметки в карточке растения.
- Регистрация и вход по email, подтверждение адреса и восстановление пароля.
- Облачный огород привязан к аккаунту и доступен после повторного входа с другого устройства.

Интерфейс работает на React, Vite, Tailwind CSS и Radix UI. Supabase Auth управляет сессиями, а Postgres хранит огороды в `public.gardens` с политиками RLS. Unit-тесты используют `node:test`, проверка опубликованной версии — Playwright и Chromium.

## Локальный запуск

Для разработки и CI используется Node.js 26 LTS и npm.

```bash
npm ci
cp .env.example .env.local
```

Заполните `.env.local` значениями из **Connect** в проекте Supabase. Этот файл исключён из Git.

| Переменная | Значение |
| --- | --- |
| `VITE_SUPABASE_URL` | Публичный HTTPS-адрес проекта Supabase |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Публичный ключ Supabase формата `sb_publishable_…` |

Vite включает значения `VITE_*` в клиентскую сборку. Доступ к строкам огорода контролируется RLS по пользовательской сессии, поэтому `public.gardens` должна быть настроена по [инструкции Supabase](supabase/README.md).

```bash
npm run dev       # http://localhost:5173/
npm test          # все unit-тесты
npm run build     # сборка в dist/
npm run preview   # http://localhost:4173/rutis-app/
```

В Supabase откройте **Authentication → URL Configuration**. Для публикации укажите **Site URL** `https://nina2vol.github.io/rutis-app/` и добавьте в **Redirect URLs** оба адреса.

- `https://nina2vol.github.io/rutis-app/?auth=confirm`
- `https://nina2vol.github.io/rutis-app/?auth=recovery`

Для проверки писем с локальным Vite добавьте `http://localhost:5173/?auth=confirm` и `http://localhost:5173/?auth=recovery`. Открывайте ссылки из писем в том же профиле браузера, где запросили письмо. [Документация Supabase по redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

## Playwright smoke

Smoke запускается после деплоя и открывает публичный HTTPS-адрес RUTIS. Чтобы запустить его со своего компьютера, передайте через окружение `E2E_EMAIL` и `E2E_PASSWORD` отдельного тестового аккаунта с подтверждённым email и выполните команды ниже. Для проверки изоляции дополнительно задайте обе переменные `E2E_B_EMAIL` и `E2E_B_PASSWORD` второго тестового аккаунта.

```bash
npx playwright install chromium
npm run test:e2e
```

Тест входит в аккаунт, создаёт растение с уникальным именем, проверяет сохранение после обновления и прямую ссылку на карточку, затем проверяет защиту огорода и карточки после выхода. При успешной проверке он удаляет через интерфейс только созданное растение. При сбое после посадки запись с префиксом `E2E` может остаться в тестовом огороде. Trace, видео и снимки экрана отключены.

## Публикация через GitHub Actions

Workflow **RUTIS Pages** выполняет `npm ci`, unit-тесты и production build для PR и push в `main`. На push сборка требует обе публичные переменные. После успешной сборки официальные Pages Actions публикуют `dist` с базовым путём `/rutis-app/`. Затем workflow ждёт HTML с ревизией текущего коммита и запускает smoke. Ошибка smoke делает запуск неуспешным. [Документация GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

1. В репозитории откройте **Settings → Pages → Build and deployment → Source** и выберите **GitHub Actions**. [Настройки Pages](https://github.com/Nina2Vol/rutis-app/settings/pages)
2. Откройте **Settings → Secrets and variables → Actions → Variables → New repository variable** и создайте `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY`. [Переменные Actions](https://github.com/Nina2Vol/rutis-app/settings/variables/actions)
3. На вкладке **Secrets → New repository secret** добавьте `E2E_EMAIL` и `E2E_PASSWORD`. Для проверки аккаунта B добавьте также `E2E_B_EMAIL` и `E2E_B_PASSWORD`. [Секреты Actions](https://github.com/Nina2Vol/rutis-app/settings/secrets/actions)
4. После push в `main` откройте **Actions → RUTIS Pages → запуск для нужного коммита**. Убедитесь, что все три задания зелёные, включая **Smoke test on published HTTPS**. Скопируйте адрес открытого запуска вида `https://github.com/Nina2Vol/rutis-app/actions/runs/<id>` для отчёта. [Запуски Actions](https://github.com/Nina2Vol/rutis-app/actions)

## Ограничения

- Каталог содержит четыре культуры с заданными планами ухода. Для входа и работы с огородом нужен доступ к Supabase. Огороды из старого локального хранилища браузера не импортируются в аккаунт.
- Адреса карточек используют hash-маршруты `#/plant/<id>`. Для открытия карточки нужен вход в аккаунт владельца.
- Smoke проверяет вход по паролю. Подтверждение регистрации и восстановление по письму проверяются отдельно через почту. [Порядок ручной проверки Auth](supabase/README.md#проверка-реальными-письмами)
