# Mission 004C.19 — Stripe Production Dark Deployment

**Дата:** 2026-12-15 · **Branch:** `codex/mission-004c9-stripe-sync`
**Production commit:** `a75eb62` (= `origin/main`) · **Production deployment:** `dpl_2kwmGVKzxPpnTZK8cMZoWj6WnTk7`
**Production URL:** https://www.3dprintingbg.com (и `3dprintingbg.com`) — **Ready**, `STRIPE_MODE=live`, всички платежни флагове `false`

| Решение | Статус |
|---|---|
| Dark deployment | **ИЗПЪЛНЕН И ПРОВЕРЕН** |
| Реален платежен пилот | **NO-GO** — извън обхвата; нужни са отделни решения (секция 11) |

---

## 1. Обобщение

| Фаза | Резултат |
|---|---|
| 1 — Техническа проверка | PASS след 2 поправки в кода (секция 4) |
| 2 — Deployment | Свеж криптиран dump → реален Vercel build (`--skip-domain`) → SQL 004c-01/02/03 → проверка на Live runtime акаунта → promotion → fast-forward на `main` |
| 3 — Smoke | 22/23 HTTP PASS (1 очакван, виж GA4), 13/13 SQL PASS за наложен платеж/лично вземане (с rollback), SEO 10/10, GA4 PASS |

Без реални плащания, без активиране на функции, без промени по Maistorix, без 004c-04, без restore или VM.

## 2. Всички изпълнени операции (по ред)

| # | Операция | Резултат |
|---|---|---|
| 1 | Git проверка | чисто; `origin/main` (`763d923`) е предшественик → fast-forward възможен |
| 2 | Vercel Production env: имена + `vercel pull` (с разрешение; файлът е изтрит веднага) | PASS (секция 3) |
| 3 | Live Stripe read-only с локалния Preflight ключ | PASS (секция 5) |
| 4 | Read-only Production SQL преди промени | PASS (секция 7) |
| 5 | Проверка на стария EFS архив `C:\Users\welle\3DPrintingBG-Backup-20261214-130722` | наличен, 383/383 EFS, SHA-256 съвпада; не актуален |
| 6 | Поправка: live build без стария акаунт (`363a29b`) | секция 4 |
| 7 | Изключен автоматичен Vercel deployment от `main` (`70c332d`) | секция 9 |
| 8 | Реален Vercel Production build `--skip-domain` → `dpl_AFSYcAGpHWWoNFHRhTXdMnWBCwzZ` | **READY** (без домейн, не е ползван след т. 12) |
| 9 | Свеж database dump на D: (read-only към Production) | PASS (секция 6) |
| 10 | SQL 004c-01, 004c-02, 004c-03 с проверка след всяка | PASS (секция 7) |
| 11 | Добавена read-only проверка на Live runtime акаунта в build-а (`a75eb62`) | секция 4 |
| 12 | Втори реален build `--skip-domain` → **`dpl_2kwmGVKzxPpnTZK8cMZoWj6WnTk7`** | **READY**; build log: `Stripe Live runtime account verified: acct_1UmJusA0wL1SSeuB` |
| 13 | Опит за HTTP тест на защитения deployment URL | невъзможен: Vercel Deployment Protection (секция 10, т. 3) |
| 14 | `vercel promote dpl_2kwm…` → www/apex | Success |
| 15 | Smoke тестове на Production | секция 8 |
| 16 | `git push` fast-forward `763d923..a75eb62` → `main` (без force) | PASS; **не е стартиран автоматичен deployment** |

## 3. Vercel Production конфигурация

| Проверка | Резултат |
|---|---|
| `VERCEL_ENV=production`, `STRIPE_MODE=live` | PASS |
| `PRINTINGBG_ENABLE_LIVE_CONNECT / CARD / SUBSCRIPTIONS / CREDITS` | **false** (PASS) |
| `PRINTINGBG_ENABLE_PAID_EMAIL` | **false** (PASS) |
| `PRINTINGBG_LIVE_PILOT_SHOPS` | липсва = празен (PASS) |
| `PRINTINGBG_LEGACY_STRIPE_ACCOUNT`, `PRINTINGBG_STRIPE_LIVE_READONLY_KEY` | липсват във Vercel (PASS) |
| Live акаунт / Pro / Business цени / Portal | `acct_1UmJusA0wL1SSeuB` / проверените Live цени / `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` (PASS) |
| Sensitive стойности (runtime ключ, 3 webhook secrets, Supabase ключове, URL-и) | `vercel pull` връща само маска `[SENSITIVE]`. Проверени индиректно: **build guard** (`rk_live_`, Live акаунт, URL-и, Supabase проект) PASS; **runtime ключ** → GET `/v1/account` + `/v1/balance` по време на build = `acct_1UmJusA0wL1SSeuB`, `livemode=true`; **webhook secrets** → и трите endpoints връщат 400 (не 503) при невалиден подпис, т.е. secrets са `whsec_`, различни помежду си и от стария |
| Стари `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` (Maistorix) | още във Vercel, не се ползват в live режим; премахване — отделно одобрение |

## 4. Промени в кода (commits)

| Commit | Описание |
|---|---|
| `363a29b` | **Блокиращ дефект:** `configureNext()` викаше `legacySettings()` при `STRIPE_MODE=live` и изискваше стария Maistorix акаунт → Production build-ът щеше да падне. Сега в live режим се вика само `liveSettings()`. (004C.15 погрешно го беше отчел като ненужен.) |
| `70c332d` | `vercel.json`: `git.deploymentEnabled.main=false` — push към `main` не публикува автоматично |
| `a75eb62` | `verifyLiveRuntimeAccount()` в `next.config.ts`: при Vercel build в live режим — GET `/v1/account` и `/v1/balance` с runtime ключа; build-ът спира при друг акаунт, test mode или отказан ключ |
| (този отчет) | локален commit на branch-а след `a75eb62`; не е в `main` и не е deploy-нат |

**Променени файлове:** `next.config.ts`, `vercel.json`, `test/004c19-build-guard.ts` (нов, 9 теста), `test/004c18-runtime-validation.ts` (lint), `docs/mission-004c19-production-dark-deployment-report.md`.

## 5. Live Stripe (read-only)

| Проверка | Резултат |
|---|---|
| Акаунт `acct_1UmJusA0wL1SSeuB`: charges_enabled, EUR, livemode | PASS (Preflight ключ и runtime ключ при build) |
| Pro 990 / Business 2490 EUR месечно | PASS |
| Точно един Live Portal (cancel at period end, без смяна на план) = `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` | PASS |
| Destination `/api/stripe/live/platform` — enabled, snapshot, `@self`, `2026-11-18.endive`, 12/12 точни събития | PASS |
| Destination `/api/stripe/live/connected` — enabled, snapshot, `@accounts`, `2026-11-18.endive`, 11/11 | PASS |
| Destination `/api/stripe/live/accounts` — enabled, **thin**, `@self`, 8/8 v2 събития | PASS |
| Няма destination към стария `/api/stripe/webhook` в новия акаунт | PASS |
| Последни събития / реална доставка | **НЕПРОВЕРЕНО** — Preflight ключът няма `event_read`; безопасна реална доставка без запис в Live не е възможна |

## 6. Архиви

| Архив | Състояние |
|---|---|
| **Нов:** `D:\printingbg-recovery\backups\pre-004c19-20261215-165200\database.dump` | `pg_dump` 18.7, verify-full TLS, 2 142 578 bytes, SHA-256 `bcd45af40c3ff3b8345bcf68423005aef3cef8ae5cd286c77823f124c3012f7f`, 960 TOC записа (auth.users, shops, orders, listings, storage.objects налични), **пълно офлайн декодиране `pg_restore` exit 0**, файловете EFS-криптирани, ACL само потребител/SYSTEM/Administrators, без наследяване. Взет **преди** SQL миграциите |
| `D:\printingbg-recovery\backups\post-security-20261214-165341` | наличен (EFS), не е променян |
| `C:\Users\welle\3DPrintingBG-Backup-20261214-130722` | наличен, цял (SHA-256 съвпада), 383/383 EFS |
| EFS Recovery PFX | по думите на собственика: експортиран на флашка и тестван |

## 7. SQL резултати

Изпълнено с `scripts/production-migrate.mjs` (проверка на проект/endpoint, `PGSSLMODE=verify-full` с официалния Supabase CA, `ON_ERROR_STOP`, GUC guards). Проект `gyzjiwuaczfjrkztwjzm`, PostgreSQL 17.6.

**Преди:** нито един обект от 004c-01/02/03; няма `billing_sandbox`; предпоставките налични; стари абонаменти 0, Stripe customers 1 (без абонамент), Connect 0, картови поръчки 0.

| Миграция | Резултат | Проверка след нея |
|---|---|---|
| 004c-01-live-billing | `COMMIT` | таблици `billing_live_configuration/offers/checkouts/events/objects`; 8 `stripe_live_*`/`billing_live_*` колони в `shops`; `stripe_v2_order`; тригери `guard_live_billing` (shops, orders), `enforce_live_listing_limit`; **конфигурация = `acct_1UmJusA0wL1SSeuB` + `gyzjiwuaczfjrkztwjzm`**; оферти `free 0/3`, `pro 990/25`, `business 2490/∞` — **всички `approved=false`** |
| 004c-02-stock-and-notifications | `COMMIT` | `order_notifications`; 4 нови колони в `orders`; функции за наличност и `create_offline_order(_once)`; тригери в `billing_checkouts`, `billing_events`, `listings`, `order_items`, `orders` |
| 004c-03-email-and-finance | `COMMIT` | 8 email колони; `claim_order_emails`, `finish_order_email`, `confirmed_card_turnover` |
| 004c-04 | **НЕ е изпълнена** | `apply_legacy_card_order` не съществува |

**Данни след всяка миграция — непроменени:** auth users 71 · profiles 71 · shops 30 · listings 72 · orders 21 · order_items 23 · credit transactions 2 · магазини с платен план 0 · отрицателна наличност 0 · магазини с Live данни 0 · checkouts 0 · events 0.

## 8. Production smoke тестове (след promotion)

### HTTP (https://www.3dprintingbg.com, без вход, без плащания)

| Тест | Резултат |
|---|---|
| `/`, `/login`, `/register`, `/sitemap.xml`, `/robots.txt` | 200 PASS |
| `/api/stripe/live/platform`, `/connected`, `/accounts` — невалиден подпис | **400** PASS (×3); без подпис → 400 |
| Стар `/api/stripe/webhook` | **410** PASS |
| Sandbox webhooks (`/api/stripe/connect/webhook`, `/thin-webhook`) в live | 404 PASS |
| Checkout, order-checkout, credits top-up, portal, connect onboard/dashboard — без вход | **401** PASS (×6) |
| test-email-outbox | 404 PASS |
| Cron `paid-order-email`, `expire-plans` без secret | 401 PASS |
| analytics/checkout без валидна сесия | 400 PASS |
| `/admin`, `/dashboard`, `/dashboard/settings`, `/dashboard/credits` без вход | 307 → `/login` PASS |
| GA4 таг в сървърния HTML | „FAIL“ — **очаквано**: GA4 се зарежда само след съгласие за бисквитки. Проверено вместо това: live JS бъндълът съдържа валиден `G-…` ID, gtag loader и consent логика → **PASS** (без тестово съгласие, за да не се замърсява статистиката) |
| SEO регресии (`tests/seo.test.mjs` срещу Production) | **10/10 PASS** |
| Supabase Auth settings | email провайдър включен, регистрация разрешена, без autoconfirm (OTP потвърждение) |

### SQL, контролирани тестови данни, транзакция с ROLLBACK

Реалната Production функция `place_verified_offline_order` като `service_role` (така я вика приложението), върху реална активна обява и реален купувач, **без запазване**:

| Тест | Резултат |
|---|---|
| Наложен платеж: поръчка създадена; наличност −1; 1 поръчка + 1 артикул; статус `new`, не карта/v2/stock-managed; без paid известие | 5/5 PASS |
| Лично вземане: същите 5 проверки | 5/5 PASS |
| `authenticated` не може да вика `place_verified_offline_order` / `create_offline_order` | PASS / PASS |
| `authenticated` не може да чете `billing_live_offers` | PASS |
| След ROLLBACK: orders 21, items 23, receipts 5, обща наличност 367 — **идентични с преди** | PASS |

### Платежни функции при изключени флагове
Всички платежни endpoints отказват без вход (401). При вход новият път изисква `livePilotAllows()`, който при празен pilot списък и `false` флагове връща `false` (тестове T3/T4) → новите плащания са недостъпни; старият (Maistorix) път в live режим отказва с 503, защото старият акаунт не е конфигуриран.

### Неизпълнени smoke тестове (честно)
| Тест | Причина |
|---|---|
| Реален OTP вход/регистрация | изисква достъп до пощенска кутия; не изпратих имейл до непозната адресна кутия |
| UI поръчка с вход (наложен платеж/лично вземане) | изисква тестов акаунт; SQL пътят е тестван реално (горе) |
| Resend доставка | не е изпратен имейл (би стигнал до реален получател) |
| Реална webhook доставка от Stripe | невъзможна без запис/финансова операция в Live |
| Административни права с реален admin вход | изисква вход; кодът за роли не е променян (само визуална промяна в `admin/orders`) |

## 9. Контрол на автоматичния Git deployment

`vercel.json` → `"git": { "deploymentEnabled": { "main": false } }`. След push-а на `a75eb62` към `main` **не е създаден нов deployment** (проверено с `vercel ls` след 45 s); www остава на `dpl_2kwm…`. Бъдещите releases: `vercel deploy --prod --skip-domain` → проверка → `vercel promote`. За връщане на автоматичните deployments — премахни ключа `git` от `vercel.json`.

## 10. Остатъчни рискове и забележки

1. **Restore не е тестван реално** — приет от собственика; смекчен от свежия dump (декодиран изцяло), адитивните миграции и тестван EFS PFX.
2. **Live събития и реална доставка** — непроверени (секция 5).
3. **Deployment Protection:** CLI `vercel curl` автоматично създаде Protection Bypass for Automation токен, който не проработи (403). **Токенът е отменен веднага**; защитата е както преди (`all_except_custom_domains`, 0 bypass токена). Затова HTTP smoke тестовете бяха след promotion; rollback беше готов.
4. Стари Maistorix променливи (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`) още са във Vercel; destination `inspiring-brilliance` в Maistorix не е деактивиран — отделно одобрение.
5. Неизползван deployment `dpl_AFSYcAGpHWWoNFHRhTXdMnWBCwzZ` (първи build, без домейн) — безвреден; може да се изтрие.
6. Build-ът вече зависи от достъпност на Stripe API (read-only проверка); при недостъпност build-ът спира, текущата версия остава.
7. 20 стари ESLint грешки извън промените.
8. Последни Stripe събития за Preflight ключа: добави `event_read`, ако искаш read-only проверка на доставките.

**Rollback:** `vercel promote dpl_9QuEhAjFGdVirey22SpDqZfQWyf5` (предишният deployment от `763d923`). SQL промените са адитивни и съвместими със стария код. При започнати Live финансови операции `STRIPE_MODE` остава `live`.

## 11. Следващи действия и GO/NO-GO

**GO/NO-GO за реален платежен пилот: NO-GO** до:
1. Ръчен smoke от собственика: OTP вход, поръчка с наложен платеж, admin вход, получен имейл (Resend).
2. Решение за пилотен магазин (UUID) → `PRINTINGBG_LIVE_PILOT_SHOPS`.
3. `billing_live_offers.approved=true` само за одобрените оферти (изрично ДА).
4. Включване на флаговете поотделно (CONNECT → CARD → SUBSCRIPTIONS), с redeploy по процедурата от секция 9.
5. Контролирано първо реално плащане и проверка на webhook доставката.
6. Деактивиране на `inspiring-brilliance` и премахване на старите Maistorix променливи — отделно одобрение.

*Без секретни ключове, пароли и лични данни.*
