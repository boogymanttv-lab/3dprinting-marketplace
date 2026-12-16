# Mission 005F — Controlled Production Launch

**Branch:** `redesign/mission-005a-premium-minimal` · **Код:** `5a62f2f` (последван само от документация) · **Проект:** `gyzjiwuaczfjrkztwjzm`

| Етап | Статус |
|---|---|
| **1 — Production SQL** | **ИЗПЪЛНЕН И ПРОВЕРЕН** (16.12.2026) |
| **2 — Dark deployment** | **ИЗПЪЛНЕН** (16.12.2026); promotion **не е правен** |
| 3 — Promotion и проверки | не е започнат |
| 4 — Финализиране | не е започнат |

Без реални плащания, абонаменти, Connect onboarding, блог публикации и активни реклами. Всички `PRINTINGBG_ENABLE_LIVE_*` флагове са `false`.

---

## Етап 1 — Production SQL

### 1.1 Предусловия (преди първия SQL)

| Проверка | Резултат |
|---|---|
| Проект | Production `gyzjiwuaczfjrkztwjzm` (`billing_live_configuration.project_ref` съвпада), PostgreSQL 17.6, няма `billing_sandbox` маркер; `production-migrate.mjs` допълнително проверява проекта, TLS `verify-full` и директния/Session Pooler адрес |
| Git | HEAD `2b7e893` (код `5a62f2f` + документация), клон `redesign/mission-005a-premium-minimal`, работно дърво **чисто**, нищо не е push-нато |
| Резервно копие `pre-005e-20261216-085954` | **Свежо** (направено 07:00 UTC, проверено 07:30 UTC): SHA-256 `fef85ecf…c743d` **съвпада**; `pg_restore --list` чете 1 076 записа (както при създаването); EFS, достъпно |
| Нова активност след копието | **Няма:** всички агрегати, статуси на поръчки, последни `created_at` (потребител/профил/обява/поръчка — 15.12) са идентични с базовите. Копие не е презаписвано |
| Платежни флагове (`vercel env pull`, само булеви стойности) | `STRIPE_MODE=live`; `CONNECT`, `CARD`, `SUBSCRIPTIONS`, `CREDITS`, `PAID_EMAIL` = **false**; `PRINTINGBG_LIVE_PILOT_SHOPS` липсва |

### 1.2 Приложени файлове (всеки в собствена транзакция, с Production guards, `ON_ERROR_STOP`, `lock_timeout=5s`)

| Ред | Файл | Резултат | Време |
|---|---|---|---|
| 1 | `005e-09-categories-rls.sql` | **COMMIT** | 1,7 s |
| 2 | `005e-01-blog.sql` | **COMMIT** | 1,7 s |
| 3 | `005e-02-offer-count-security-definer.sql` | **COMMIT** | 1,4 s |
| 4 | `005e-03-protect-listing-moderation.sql` | **COMMIT** | 1,3 s |
| 5 | `005e-04-conversation-unread-counters.sql` | **COMMIT** | 1,6 s |
| 6 | `005e-05-order-status-notifications.sql` | **COMMIT** | 1,8 s |
| 7 | `005e-06-shop-trust-badges.sql` | **COMMIT** | 1,3 s |
| 8 | `005e-07-own-ads.sql` | **COMMIT** | 1,9 s |
| 9 | `005e-08-protect-conversation-counters.sql` | **COMMIT** | 1,3 s |

Нямаше грешки, блокирания, `lock_timeout` или несъответствия; единствените съобщения са безобидните `trigger … does not exist, skipping` от `DROP TRIGGER IF EXISTS`. Крайните проверки във всеки файл (в самата транзакция) минаха.

### 1.3 `categories` (приложен първи)

| | Преди | След |
|---|---|---|
| RLS | изключен | **включен** |
| `anon` INSERT/UPDATE/DELETE/TRUNCATE | да | **не** |
| `authenticated` INSERT/UPDATE/DELETE | да | **не** |
| `service_role` запис | да | да (админ инструментите работят) |
| Публично четене | — | **работи**: 41 реда; реална анонимна REST заявка към `categories` → HTTP 200 с данни |
| Политика | „Categories are viewable by everyone“ (SELECT) | същата |

Таблици в `public` без RLS: **0**. Rollback файлът умишлено не връща тези права.

### 1.4 Сравнение на данните (преди → след)

| Показател | Преди | След |
|---|---|---|
| Auth потребители / профили | 72 / 72 | 72 / 72 |
| Магазини | 30 | 30 |
| Обяви (активни) | 73 (55) | 73 (55) |
| Общо наличност | 367 | 367 |
| Поръчки (new / shipped / completed / cancelled) | 22 (4/1/13/4) | 22 (4/1/13/4) |
| Редове в поръчки | 24 | 24 |
| Заявки / оферти / разговори / съобщения | 1 / 1 / 4 / 0 | 1 / 1 / 4 / 0 |
| Категории | 41 | 41 |
| Кредитни транзакции / баланси / сума / service_orders | 2 / 1 / 1 / 1 | 2 / 1 / 1 / 1 |
| `billing_checkouts` / `billing_events` | 0 / 0 | 0 / 0 |
| Storage обекти / buckets | 317 / 2 | 317 / **3** (нов `ad-images`, 0 обекта) |
| `requests.offer_count` | 0 (реално 1) | **1** (разминавания: 0) |

Единствените разлики са очакваните: поправеният брояч на оферти (1 ред) и новите обекти от миграциите. Няма загубени или неочаквано променени записи; в периода между проверките нямаше потребителска активност (всички агрегати и последни дати съвпадат с базовите), така че няма какво да се разграничава.

### 1.5 Нови обекти и защити

| Проверка | Резултат |
|---|---|
| Блог | 6 статии, **0 публикувани**, 6 чернови; анонимна REST заявка към `blog_posts` → `[]` |
| Реклами | 0 кампании, **0 активни**, 0 статистики; анонимно → `[]`; bucket `ad-images` празен |
| Известия за статус | таблица е, 0 реда; `anon` без достъп (`42501`) |
| Значки | 0 магазина с `verified_at`/`top_at`; 1 флагнатата обява остава флагната |
| RLS на новите таблици | включен на всички 4; `anon`/`authenticated` без INSERT/UPDATE/DELETE |
| Тригери | `on_offer_changed`, `guard_listing_moderation`, `on_message_created_unread`, `on_order_status_notify_buyer`, `protect_shop_badges`, `protect_conversation_counters` — всички **включени**; `on_offer_created` е заменен; старите тригери на `orders` (4), `shops` (3), `listings` (4) са запазени |
| Функции | всички нови trigger/SECURITY DEFINER функции и `add_credits`/`spend_credits`: `EXECUTE` само за `service_role`; `anon`/`authenticated` = false |
| Sandbox данни | няма (0 Sandbox магазини/статии, 0 фикстурни профили) |
| Поведенчески тестове на защитите | в Production **не са пускани** (биха изисквали записи, дори с rollback); защитите са доказани в Sandbox (blog 9/9, categories 8/8, credits 12/12, dry run 9/9) и тук — чрез каталога и анонимни REST четения |

### 1.6 Публичният сайт (текущият Production код) върху новата схема

`/`, `/stores`, `/plans`, `/blog`, `/login`, `/register`, `/terms`, `/category/filament`, страница на обява, страница на магазин, `/sitemap.xml`, `/robots.txt` → **200**; `/dashboard`, `/admin`, `/dashboard/credits` без вход → 307; `POST /api/stripe/webhook` → 410; sitemap 114 URL, **0 статии от блога**. `/listings` е 404 в старото издание — очаквано, маршрутът е нов и се появява с новия код.

### 1.7 Rollback готовност

- Код: текущият deployment е `3dprinting-marketplace-94n1oa9ll` (`dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G`); `vercel promote` към него е мигновен и не пипа базата.
- SQL: `005e-rollback.sql` е неразрушителен и не връща правата върху `categories`.
- Данни: копието `pre-005e-20261216-085954` (крайна мярка, само по изрично решение).

### 1.8 Оставащи блокери и одобрения

Блокери: **няма.** Етап 2 е одобрен и изпълнен (по-долу).

---

## Етап 2 — Dark Deployment

### 2.1 Изпълнено

`vercel deploy --prod --skip-domain` от чисто дърво на HEAD `877835e` (код `5a62f2f`). Без promotion, без промяна на домейни или на Deployment Protection.

| | |
|---|---|
| **Нов deployment** | `dpl_BRrYeszPtugTQhnBN9Kj53d7xbEz` |
| URL | `https://3dprinting-marketplace-2i76vk43d-boogy1.vercel.app` (защитен, без домейн) |
| Състояние | **READY**, target `production`, регион fra1, създаден 16.12 09:34 (EET) |
| **Текущ rollback deployment (потвърден на живо)** | `dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G` = `3dprinting-marketplace-94n1oa9ll` — към него сочат `www.3dprintingbg.com` и apex и **след билда още сочат към него**; предишен резервен: `…-dfro63b89` |

### 2.2 Проверки

| Проверка | Резултат |
|---|---|
| Build | **Успешен**: `Compiled successfully in 7.6s`, `Build Completed in 25s` |
| Production конфигурация (build guard `liveSettings`) | Билдът **спира**, ако не е изпълнено: `STRIPE_MODE=live`, `VERCEL_ENV=production`, `NEXT_PUBLIC_SUPABASE_URL` = Production проекта `gyzjiwuaczfjrkztwjzm`, валидни Production Supabase ключове, `NEXT_PUBLIC_APP_URL` = `https://www.3dprintingbg.com`, runtime ключ `rk_live_`, Live акаунт, който **не е** старият Maistorix и не е Sandbox. Билдът мина → всичко е изпълнено |
| Stripe акаунт | build log: `Stripe Live runtime account verified: acct_1UmJusA0wL1SSeuB` (новият 3DPrintingBG; read-only `GET /v1/account` и `/v1/balance` с runtime ключа, `livemode=true`) — 3 пъти (по една на worker) |
| Платежни флагове | `CONNECT`, `CARD`, `SUBSCRIPTIONS`, `CREDITS`, `PAID_EMAIL` = **false**; няма `PILOT_SHOPS` — проверено след deployment-а |
| Зависимости от Maistorix | **Няма**: в `src` и `next.config.ts` няма четене на `STRIPE_SECRET_KEY`, `PRINTINGBG_LEGACY_STRIPE_ACCOUNT`, `STRIPE_MODE=legacy` или legacy модул; старият акаунт се споменава единствено като *отхвърляна* стойност в защитните проверки. (`STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` още съществуват във Vercel, но нищо не ги чете — Етап 4) |
| Sandbox данни и тайни в публичния bundle | Статично сканиране на `.next/static` от билд на същия код: **0** срещания на `sk_live_`, `rk_live_`, `whsec_`, `sk_test_`, `rk_test_`, `service_role`, `SUPABASE_SERVICE`, `STRIPE_SECRET_KEY`, `PRINTINGBG_ENABLE`, `acct_…` на старата или новата платформа, `aistorix`. Този локален билд е със Sandbox променливи, затова **реалният bundle на новия deployment не е сканиран** — виж 2.3; сканира се на www веднага след promotion |

### 2.3 Pre-promotion smoke — какво не може

Deployment Protection (SSO) връща **302** към вход за **всеки** път на новия URL (`/`, `/listings`, `/api/stripe/webhook`). Не го отслабвах и не създавах bypass токен (в 004C.19 такъв токен не проработи и беше отменен). Затова **не са проверени преди promotion**: HTTP отговорите на новия код, реалният публичен bundle на deployment-а, `/listings`, `/blog`, маршрутите за кредити и Stripe guards. Те са в списъка на Етап 3 и се изпълняват веднага след promotion; при проблем rollback е `vercel promote dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G` (мигновено, базата не се пипа).

Допълнителна увереност без достъп до URL-а: build guard-ът (горе), Sandbox тестове на същия код (tsc, ESLint 0, 73 успешни тестове, 9/9 и 8/8 за build guard и 004c15, Sandbox билд), и Production базата е вече съвместима с новия код (Етап 1).

### 2.4 Оставащи блокери и одобрения

Блокери: **няма.** Чака се **отделно одобрение за promotion (Етап 3).**

*Без секретни ключове, пароли и лични данни.*
