# Mission 005F — Controlled Production Launch

**Branch:** `redesign/mission-005a-premium-minimal` · **Код:** `5a62f2f` (последван само от документация) · **Проект:** `gyzjiwuaczfjrkztwjzm`

| Етап | Статус |
|---|---|
| **1 — Production SQL** | **ИЗПЪЛНЕН И ПРОВЕРЕН** (16.12.2026) |
| **2 — Dark deployment** | **ИЗПЪЛНЕН** (16.12.2026); promotion **не е правен** |
| **3 — Promotion и проверки** | **Promotion ИЗПЪЛНЕН; автоматичните проверки PASS; чака ръчните проверки на собственика** |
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

Блокери: **няма.** Promotion е одобрен и изпълнен (Етап 3).

*Без секретни ключове, пароли и лични данни.*

---

## Етап 3 — Promotion и проверки

### 3.1 Promotion

`vercel promote https://3dprinting-marketplace-2i76vk43d-boogy1.vercel.app` → **Success** (16.12.2026 ≈07:38 UTC). `www.3dprintingbg.com` вече сочи към **`dpl_BRrYeszPtugTQhnBN9Kj53d7xbEz`** (Ready). Git `main` и Vercel env не са пипани.

**Rollback готовност:** `vercel promote dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G` (= `3dprinting-marketplace-94n1oa9ll`, предишният Production). Мигновен; базата не се пипа и не се възстановява от backup; новосъздадените данни остават.

### 3.2 Автоматични smoke тестове (всички PASS)

| Група | Резултат |
|---|---|
| Публични страници | `/`, `/listings`, `/stores`, `/plans`, `/help`, `/blog`, `/login`, `/register`, `/terms`, `/privacy`, `/how-it-works`, `/custom`, `/sitemap.xml`, `/robots.txt`, `/.well-known/security.txt`, страница на обява и на магазин → **200** |
| Защитени без вход | `/dashboard`, `/dashboard/credits`, `/dashboard/orders`, `/admin`, `/admin/blog`, `/admin/ads`, `/account` → **307** към вход (`/messages` показва страница с покана за вход, 200) |
| Кредитни маршрути | `POST /api/credits/topup`, `/purchase` и `GET /purchase` → **410** |
| Stripe guards | `checkout`, `order-checkout`, `portal`, `connect/onboard`, `connect/dashboard` без вход → **401**; `/api/stripe/live/platform|connected|accounts` с невалиден подпис → **400**; стар `/api/stripe/webhook` → **410**; Sandbox `connect/webhook`, `thin-webhook`, `test-email-outbox` → **404**; `/api/ads/event` без валидна кампания → 400; cron без secret → **401** |
| SEO тестове срещу www | **13/13 pass** (преди: 10/10) |
| Sitemap / robots / canonical | sitemap **118 URL**, съдържа `/listings`, `/custom`, `/how-it-works`, `/help`, **0 адреса на блога**; `robots.txt` → `Sitemap: https://www.3dprintingbg.com/sitemap.xml`; canonical на `/` и `/listings` = `https://www.3dprintingbg.com…` |
| Блог | `/blog` → „Скоро ще има нови статии.“; 0 статии в списъка; страница на чернова → **404** |
| Картови плащания | `/plans` показва „Предстои — картовите плащания още не са включени“ |
| Публичен bundle (реален, www) | 17 JS/CSS файла (≈1,3 MB): **0** срещания на `sk_/rk_/whsec_`, `service_role`, `SUPABASE_SERVICE`, `STRIPE_SECRET_KEY`, `PRINTINGBG_*`, старата и новата платформа `acct_…`, `aistorix`, `hyhy`, `SANDBOX`, Resend ключ, `postgres://`; единствен Supabase хост — Production `gyzjiwuaczfjrkztwjzm`; единственият JWT е с `role: anon` |
| Данни след promotion | идентични с базовите (72 потребители/профили, 30 магазина, 73 обяви, наличност 367, 22 поръчки, 24 реда, 1/1 заявка/оферта, 4 разговора, 0 съобщения, 2 кредитни транзакции, 0 checkouts/events, 0 публикувани статии, 0 кампании, 0 известия) — няма активност от потребители |
| Runtime логове | няма грешки (`vercel logs --level error`, последните 15 минути) |

### 3.3 GA4 consent (реален браузър, Production)

| Стъпка | Резултат |
|---|---|
| Първо зареждане, преди избор | банер с „Отказвам аналитични“ / „Приемам аналитични“; **няма** Google/GTM скрипт, **няма** заявки към Google, `dataLayer`/`gtag` не съществуват |
| „Отказвам аналитични“ → навигация към `/listings` | банерът изчезва, запазено е само решението (`localStorage`); **0** Google заявки, `dataLayer`/`gtag` липсват |
| Код/bundle | съдържа валиден GA ID, начално `analytics_storage:"denied"`; серверният HTML няма gtag таг (зарежда се само след съгласие) |
| „Приемам“ | **не е натискано** — би изпратило събития към Production GA4; остава за собственика (3.5) |

Забележка (съществуваща, не от тази версия): в конзолата на панела — „An unknown error occurred when fetching the script“ от регистрацията на service worker, когато страницата е отворена през apex домейна (`/sw.js` там връща 308); `ServiceWorkerRegister` е и в `main`. Не засяга функциите.

### 3.4 Непроверено от мен (изисква вход)

OTP вход, поръчка с наложен платеж, известия при смяна на статус, имейл (Resend), администраторски панел с реални права, GA4 след „Приемам“ — вижте инструкциите.

### 3.5 Инструкции за ръчните проверки на собственика

Всичко е на `https://www.3dprintingbg.com`. **Не включвайте и не опитвайте картови плащания** — те са изключени. Ползвайте само свои имейл адреси: системата праща истински писма през Resend, а поръчката е реален запис.

1. **OTP вход.** `/login` → собствен имейл → въведете получения код. Очаквано: влизате в `/dashboard`; няма грешка. Изход и повторен вход.
2. **Поръчка с наложен платеж.** От профил на купувач (не собственика на магазина) отворете обява → *Поръчай* → наложен платеж или лично вземане → потвърдете. Най-добре изберете обява на ваш собствен магазин, която после ще откажете. Очаквано: поръчката се появява в `/dashboard/my-orders`; наличността намалява с 1; продавачът вижда новата поръчка в `/dashboard/orders`.
3. **Известия.** Като продавач сменете статуса (*Приета → В обработка → Изпратена*). Очаквано: купувачът вижда ново известие (камбанката) за всяка смяна, може да ги маркира като прочетени. После *Откажи* поръчката, за да се върне наличността — и проверете, че се е върнала.
4. **Имейл.** Проверете, че са пристигнали писмата за новата поръчка (купувач и продавач) и няма дубликати или спам папка.
5. **Администрация.** Влезте с admin профила: `/admin` се отваря; `/admin/blog` показва **6 чернови** („Непубликуван“) — **не ги публикувайте**; `/admin/ads` е празен (0 кампании) — не създавайте кампании; прегледайте `/admin/orders`/потребители. Обикновен профил на `/admin` трябва да бъде върнат.
6. **Бисквитки/GA4 (по желание).** В нов прозорец „Приемам аналитични“ → Network към `googletagmanager.com`/`google-analytics.com` трябва да се появи. След това *Настройки на бисквитките* (долу) → оттегляне. Това праща събития към Production GA4.
7. **Съобщения** (ако ползвате): изпратете съобщение между два профила; броячът за непрочетени расте при получателя и се нулира при отваряне.

**Какво да ми съобщите:** за всяка стъпка — „ОК“ или точно какво видяхте (страница, действие, съобщение за грешка, час). При сериозен проблем rollback е `vercel promote dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G`; данните не се трият и базата не се възстановява.

### 3.6 Оставащи блокери и одобрения

Блокери: **няма.** Остава: (1) резултатите от ръчните проверки; (2) **отделно одобрение за Етап 4** — премахване на `STRIPE_SECRET_KEY` и `STRIPE_WEBHOOK_SECRET` (Production и Preview), деактивиране от собственика на destination-а за 3DPrintingBG в Maistorix (само него), fast-forward на `main` без force.

*Без секретни ключове, пароли и лични данни.*

---

## Корекция след ръчните проверки — навигация „Производители“

**Установено от собственика:** „Производители“ в основната навигация отваряше `/stores?type=makers` с предварително избран филтър „Изпълняват поръчки“. Собственикът потвърди, че всички магазини са налични и миграцията е в ред.

**Направено (commit `0264548`, само локално, не е публикувано):**
- `Navbar.tsx`: „Производители“ → **`/stores`**. Десктоп и мобилното меню ползват един и същ списък `PRIMARY_LINKS`, затова промяната важи и за двете; дублиращият запис „Всички магазини“ от мобилното меню е премахнат (сочеше към същото място).
- `Footer.tsx`: връзката „Производители“ → `/stores` (същото очакване).
- Непроменено: `/stores` е със „Всички магазини“ по подразбиране, филтърът „Изпълняват поръчки“ (`?type=makers`) остава достъпен на страницата, а умишлените бутони „Производители/Заяви от производител“ на `/custom`, в началната секция и героя продължават да водят към филтъра. База и логика на филтрите — без промяна.

**Тест:** `tests/nav-makers.test.mjs` — 3/3 (навигацията сочи `/stores`, без `type=makers`, един запис в споделения списък; футърът без филтър; `/stores` по подразбиране „Всички“ и филтърът остава). `tsc` чисто, ESLint 0.

**Контролирано публикуване (след одобрение, същият процес, без SQL):**
1. Проверка: чисто дърво на HEAD `0264548`; rollback deployment = текущият `dpl_BRrYeszPtugTQhnBN9Kj53d7xbEz` (www).
2. `vercel deploy --prod --skip-domain` → проверка на build (Stripe Live акаунт, флагове `false`).
3. `vercel promote` само след отделно одобрение.
4. Проверка на www: хедърът „Производители“ → `/stores` със „Всички магазини“, мобилно меню, филтърът „Изпълняват поръчки“ работи; кратък smoke на публичните страници и 410/401 guards.
5. Rollback при проблем: `vercel promote dpl_BRrYeszPtugTQhnBN9Kj53d7xbEz` (предишното издание на тази версия) или `dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G` (преди 005F).

**Чака се:** одобрение за публикуване на тази корекция. Етап 4 остава неизпълнен до одобрение и ръчните проверки.

*Без секретни ключове, пароли и лични данни.*

### Dark deployment на корекцията (16.12.2026, ≈07:51 UTC)

| | |
|---|---|
| Commit | `13176e2` (код на корекцията `0264548`), дървото чисто |
| **Нов deployment** | **`dpl_2MM65CPPf5jftfVvooeEBekutnFJ`** — `https://3dprinting-marketplace-oobiemexv-boogy1.vercel.app`, **READY**, без домейн |
| Build | успешен (`Compiled successfully`, 34 s); `Stripe Live runtime account verified` (новият 3DPrintingBG акаунт) |
| Флагове | `CONNECT`, `CARD`, `SUBSCRIPTIONS`, `CREDITS`, `PAID_EMAIL` = **false** |
| Текущ production (www) | още `dpl_BRrYeszPtugTQhnBN9Kj53d7xbEz` — **promotion не е правен**; това е и rollback целта |
| Pre-promotion smoke | невъзможен — Deployment Protection връща 302; защитата не е пипана. Проверката на новата навигация е след promotion |

**Чака се:** отделно одобрение за promotion на `dpl_2MM65CPPf5jftfVvooeEBekutnFJ`.

### Promotion на корекцията (16.12.2026, ≈07:55 UTC)

`vercel promote` → **Success**; `www.3dprintingbg.com` = **`dpl_2MM65CPPf5jftfVvooeEBekutnFJ`** (Ready). **Rollback:** `vercel promote dpl_BRrYeszPtugTQhnBN9Kj53d7xbEz` (предишният, с проверени 005F smoke тестове) или `dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G` (преди 005F); базата не се пипа.

| Проверка | Резултат |
|---|---|
| Десктоп хедър | „Производители“ → **`/stores`** |
| Мобилно меню (реален браузър, 375 px) | „Производители“ → `/stores` (един запис, без „Всички магазини“-дубликат) |
| Футър | „Производители“ → `/stores`; „Магазини“ → `/stores` |
| `/stores` | 200; „Всички магазини“ е изборът по подразбиране; „Изпълняват поръчки“ остава; `/stores?type=makers` → 200 |
| Умишлени CTA към филтъра (`/custom`, начална секция, „Всички производители“) | още към `?type=makers`, както е планирано |
| Smoke | `/`, `/listings`, `/plans`, `/blog`, `/login`, sitemap, robots → 200; `/api/credits/topup` 410; `/api/stripe/checkout` 401; `/api/stripe/webhook` 410; `/api/stripe/live/platform` с невалиден подпис 400; `/dashboard`, `/admin` без вход → 307 |
| Данни/SQL | без промяна |

Остава: ръчните проверки на собственика (OTP, поръчка, известия, имейл, admin) и **отделно одобрение за Етап 4**.

---

## Етап 4 — Финализиране (16.12.2026)

Собственикът потвърди, че ръчните проверки (OTP, поръчка с наложен платеж, известия, имейл, admin) са минали, и одобри Етап 4.

| Действие | Резултат |
|---|---|
| `STRIPE_SECRET_KEY` и `STRIPE_WEBHOOK_SECRET` | **премахнати** от Vercel Production **и** Preview (`vercel env ls` вече не ги показва); новият код не ги чете; текущите deployments пазят свой snapshot, така че rollback не зависи от тях. Останалите Live променливи и платежните флагове (`false`) не са пипани |
| Git `main` | **fast-forward без force:** `5dc68e7..18bd0ab` (`origin/main` = `18bd0ab`) |
| Автоматичен Vercel deployment от `main` | **не е създаден** (`git.deploymentEnabled.main=false`); Production остава `dpl_2MM65CPPf5jftfVvooeEBekutnFJ` |
| Контролиран процес | запазен: `vercel deploy --prod --skip-domain` → проверка → `vercel promote` |
| Сайт след финализирането | `/`, `/listings`, `/stores`, `/plans`, `/sitemap.xml` → 200; `/api/stripe/webhook` → 410 |
| Деактивиране на destination-а за 3DPrintingBG в Maistorix | **от собственика** (Developers → Webhooks → destination `inspiring-brilliance` → *Disable*; само той, без други проекти и настройки). Не съм докосвал Stripe. Дотогава всяко негово събитие получава 410 — безвредно |

### Окончателен статус

**Контролираният Production Launch е завършен.** Production: `dpl_2MM65CPPf5jftfVvooeEBekutnFJ`; rollback: `dpl_BRrYeszPtugTQhnBN9Kj53d7xbEz` (005F) или `dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G` (преди 005F). Всички Live платежни флагове са `false`; няма реални плащания; блогът е чернови; няма реклами. Остава само деактивирането на destination-а в Maistorix от собственика.

*Без секретни ключове, пароли и лични данни.*
