# Бекенд для интернет-магазина (JS)

[![hexlet-check](https://github.com/andreissh/middle-nodejs-project-437/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/andreissh/middle-nodejs-project-437/actions)
[![main](https://github.com/andreissh/middle-nodejs-project-437/actions/workflows/main.yml/badge.svg?branch=main)](https://github.com/andreissh/middle-nodejs-project-437/actions/workflows/main.yml)

Реализуйте бекенд интернет-магазина комплектующих: регистрацию и авторизацию, каталог с
фильтрами и пагинацией, промо-блоки главной, оформление заказа и личный кабинет с историей.
Фреймворк выбираете сами, данные храните в PostgreSQL. Фронтенд предоставляет Хекслет —
готовое приложение, которое подключается к вашему API и работает только тогда, когда API
отвечает по описанному контракту.

Учебный проект Хекслета: https://ru.hexlet.io/programs/middle-nodejs
Как это должно работать: https://files.hexlet.app/a/qf7bsq

## Стек

- Node.js 22, JavaScript (ESM)
- Fastify и `@fastify/static`
- `@fastify/cookie` и серверные сессии в PostgreSQL
- `@hexlet/js-online-store-frontend` — готовый фронтенд магазина
- TypeSpec и OpenAPI 3 для описания контракта API
- PostgreSQL 16
- `pg` — драйвер PostgreSQL
- SQL-миграции и идемпотентная заливка каталога
- ESLint
- встроенный тестовый раннер `node:test`
- Docker и Docker Compose

## Установка

Понадобятся Node.js 22, Docker Desktop с Linux-контейнерами и GNU Make. Проверьте окружение:

```bash
node --version
docker info
make --version
```

```bash
git clone https://github.com/andreissh/middle-nodejs-project-437.git
cd middle-nodejs-project-437
```

Скопируйте пример переменных окружения и при необходимости измените значения:

```bash
cp .env.example .env
```

В PowerShell вместо `cp`:

```powershell
Copy-Item .env.example .env
```

Установите зависимости и запустите PostgreSQL:

```bash
make install
make build
docker compose up -d db
docker compose ps
```

`make install` выполняет `npm ci` по `package-lock.json`, а `make build` копирует собранный
фронтенд из npm-пакета в `public/`.

Когда контейнер `db` перейдёт в состояние `healthy`, проверьте подключение:

```bash
docker compose exec db pg_isready -U shop -d shop
```

Если вы изменили `POSTGRES_USER` или `POSTGRES_DB` в `.env`, подставьте свои значения.

## Запуск

```bash
make start
```

Сервер слушает `0.0.0.0` на порту из `PORT`; по умолчанию используется `8080`. При локальном
запуске переменные читаются из окружения и из `.env` (если файл существует). Переменные,
заданные в самом окружении, имеют приоритет.

При запуске сервер применяет миграции и заливает каталог, и только после этого открывает порт.
`DATABASE_URL` обязателен. Маршрут `/api/health` сам не обращается к базе, но сервер не
запустится, если PostgreSQL недоступен или миграции и заливка завершились ошибкой.

Проверьте приложение:

```bash
curl http://localhost:8080/api/health
{"status":"ok"}
```

API и статика обслуживаются одним сервером: API доступен по путям `/api/...`, статика — с `/`.
Фронтенд — одностраничное приложение. Любой адрес вне `/api/`, для которого нет файла, отдаёт
`index.html`, поэтому прямые ссылки вроде `/cart` и `/account` работают. Неизвестный путь внутри
`/api/` получает JSON-ответ 404 в формате Problem Details.

Категории уже читаются из PostgreSQL. Каталог и промо-блоки пока отвечают заглушками и будут
переведены на базу на следующих шагах.

### Фронтенд

Фронтенд приходит готовым npm-пакетом `@hexlet/js-online-store-frontend`. Команда `make build`
очищает `public/` и копирует туда содержимое каталога `dist` из пакета. Каталог `public/` не
коммитится и не редактируется вручную: после обновления пакета его нужно собрать заново.

### Переменные окружения

| Переменная | Обязательна | Назначение |
| --- | --- | --- |
| `PORT` | Нет | Порт HTTP-сервера, по умолчанию `8080` |
| `DATABASE_URL` | Да | Строка подключения к PostgreSQL |
| `TEST_DATABASE_URL` | Да для тестов | Отдельная база для тестов; имя должно заканчиваться на `_test` |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Нет | Настройки контейнера PostgreSQL для локальной разработки |

### Команды проекта

| Команда | Что делает |
| --- | --- |
| `make install` | Устанавливает зависимости через `npm ci` |
| `make build` | Собирает `public/` из пакета фронтенда |
| `make start` | Запускает сервер |
| `make migrate` | Применяет миграции к базе из `DATABASE_URL` |
| `make seed` | Заливает каталог в базу из `DATABASE_URL` |
| `make lint` | Запускает ESLint |
| `make test` | Запускает тесты через `node --test` |
| `make contract` | Пересобирает `contract/openapi.yaml` из TypeSpec |

### База данных

Схема описана SQL-миграциями в `migrations/`. Таблицы: `categories`, `products`, `promos`,
`users`, `orders`, `order_items`, `sessions`. Слаги категорий и товаров уникальны, email
уникален без учёта регистра, промо-блок может ссылаться только на один товар. Позиция заказа
хранит снимок названия и цены и намеренно не ссылается внешним ключом на товар.

Миграции применяет `src/migrations.js` при старте сервера. Применённые файлы записываются в
таблицу `schema_migrations`, а одновременный запуск нескольких экземпляров защищён advisory
lock. Повторный запуск не применяет миграцию дважды и не ломается.

Заливка каталога находится в `src/seed.js`, данные — в `src/catalog-seed-data.js`. Она
выполняется после миграций при каждом старте сервера и использует вставки с `ON CONFLICT`:
повторный запуск не создаёт дублей. В наборе 3 категории, 15 товаров и 2 промо-блока; среди
товаров есть недоступный и товары без изображения. Пользователи заливкой не создаются.

Команды можно запускать и вручную:

```bash
make migrate
make seed
```

### Аутентификация

Реализованы операции `POST /api/users`, `POST /api/session`, `DELETE /api/session` и
`GET /api/me`. При регистрации и входе email обрезается по краям и приводится к нижнему регистру,
после чего проверяется формат. Пароли хранятся только как salted scrypt-хеш и никогда не
возвращаются в ответах.

Сессия — случайный токен в cookie `session_id` с флагами `HttpOnly`, `Secure` и `SameSite=Lax`.
Срок жизни сессии — 7 дней; `Max-Age` выставляется браузеру, а сервер дополнительно проверяет
`expires_at` в таблице `sessions`. В базе хранится SHA-256 хеш токена, а не сам токен. Выход
удаляет сессию на сервере, поэтому сохранённая ранее cookie больше не работает. Без активной
сессии `GET /api/me` отвечает `401`.

### Тесты и CI

Тесты API запускаются из корня проекта:

```bash
make test
```

Перед тестами PostgreSQL должен быть запущен. Тесты используют отдельную базу из
`TEST_DATABASE_URL` (в `.env.example` это `shop_test`). Скрипт подготовки создаёт базу, если её
ещё нет, очищает схему `public`, применяет миграции и заливает каталог, поэтому повторный
прогон не зависит от данных предыдущего.
Имя тестовой базы должно заканчиваться на `_test`, а `TEST_DATABASE_URL` не может указывать на ту
же базу, что и `DATABASE_URL`. Пользователю базы нужно право создавать базы (`CREATEDB`). Если
база недоступна, тесты завершаются ошибкой, а не пропускаются.

Тесты не требуют браузера: HTTP-сценарии проверяются через `fastify.inject`.
Покрываются регистрация и вход, нормализация email, повторная регистрация, истечение и
завершение сессии, выход с сохранённой cookie, а также конкурентная регистрация на один email.

Workflow [.github/workflows/main.yml](C:/Webdev/Back/middle-nodejs-project-437/.github/workflows/main.yml)
запускается на каждый push и pull request: поднимает PostgreSQL, устанавливает зависимости,
собирает фронтенд, запускает линтер и тесты. Статус workflow показан бейджем в начале README.

### Контракт API

Контракт описан в `contract/main.tsp` на TypeSpec. Настройки генератора находятся в
`contract/tspconfig.yaml`, готовая спецификация OpenAPI — в `contract/openapi.yaml`. Спецификация
отслеживается в Git и должна обновляться вместе с контрактом.

Пересобрать спецификацию:

```bash
make contract
```

Эквивалентная команда:

```bash
npx tsp compile contract
```

### Docker

Образ собирается из `Dockerfile` в корне репозитория. Внутри устанавливаются только
production-зависимости, затем фронтенд раскладывается в `public/` и запускается сервер.
При запуске контейнер сам применяет миграции и заливает каталог, поэтому ему нужна доступная
PostgreSQL. Для Docker Desktop с базой из `docker compose` используйте `host.docker.internal`:

```bash
docker build -t online-store .
docker run --rm \
  -e PORT=8080 \
  -e DATABASE_URL=postgres://shop:shop@host.docker.internal:5432/shop \
  -p 8080:8080 \
  online-store
```

На Linux для доступа к базе на хосте может понадобиться
`--add-host=host.docker.internal:host-gateway` или отдельная сеть Docker. В проверке
`DATABASE_URL` передаётся снаружи и указывает на доступную ей базу.

### PostgreSQL для разработки

| Команда | Что делает |
| --- | --- |
| `docker compose up -d db` | Запускает PostgreSQL в фоне |
| `docker compose ps` | Показывает состояние контейнера |
| `docker compose logs -f db` | Показывает логи базы |
| `docker compose exec db psql -U shop -d shop` | Открывает консоль `psql` |
| `docker compose down` | Останавливает контейнер, сохраняя данные |
| `docker compose down -v` | Останавливает контейнер и удаляет данные |

Те же команды запуска и остановки базы доступны через npm: `npm run db:up`, `npm run db:down` и `npm run db:logs`.

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.
