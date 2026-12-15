# Mission 004C.19 — Stripe Production Dark Deployment

**Дата:** 2026-12-15 · **Branch:** `codex/mission-004c9-stripe-sync` · **Worktree commit:** `363a29b`
**Статус:** Фаза 1 завършена с една поправка в кода. **Фаза 2 и 3 чакат едно консолидирано одобрение.**
До момента: **без Production записи, без SQL миграции, без push, merge или deployment.**

| Решение | Статус |
|---|---|
| Dark deployment (Фаза 2) | **Готов за одобрение** (секция 8) |
| Реален платежен пилот | **NO-GO.** Пилотът не е обхват на тази мисия (секция 10) |

---

## 1. Изпълнени операции (Фаза 1, само четене)

| # | Операция | Резултат |
|---|---|---|
| 1 | Git HEAD и работна директория | **PASS.** Чисто. HEAD беше `a7e12b1`, сега е `363a29b` (поправката от т. 5) |
| 2 | Vercel проект, Production env, текущ deployment | **PASS:** режим `live`, всички 5 флага `false`, празен pilot, акаунт, цени, Portal. Sensitive стойностите се проверяват при build (секция 3) |
| 3 | Live Stripe, само четене, с локалния Preflight ключ | **PASS:** акаунт, цени, Portal, 3 destinations. **Непроверено:** последни събития |
| 4 | Регресионни тестове, tsc, lint | **PASS** (0 SKIP). Lint има 20 стари грешки извън промените |
| 5 | Production build guard | **Намерен и поправен блокиращ дефект** (секция 5) |
| 6 | Production SQL (read-only транзакция, rollback) | **PASS.** Правилният проект; 004c-01…03 са приложими |
| 7 | Криптиран архив | **PASS** за наличност и цялост. Не е актуален (секция 7) |

## 2. Git

- Branch `codex/mission-004c9-stripe-sync`, **не е push-нат**. Има 35 локални commits над `origin/main` (`763d923`). `origin/main` е предшественик, така че е възможен fast-forward.
- Нов commit в тази мисия: `363a29b` — *fix: live build no longer requires the old Stripe account (004C.19)*.
- Vercel проектът `3dprinting-marketplace` е свързан с Git: alias `…-git-main` и автоматичен deployment при push към `main`.

## 3. Vercel Production конфигурация

**Текущ Production deployment:** `dpl_9QuEhAjFGdVirey22SpDqZfQWyf5`. Създаден е на 2026-12-14 от `main`, aliases `www.3dprintingbg.com` и `3dprintingbg.com`. Той е **отпреди** новите env стойности. Кодът в `main` не чете `STRIPE_MODE`, затова новите стойности още нищо не променят.

**Production env — налични имена** (стойностите са Encrypted, не са извеждани):

| Група | Променливи | Статус |
|---|---|---|
| Stripe Config (10) | `STRIPE_MODE`, `PRINTINGBG_STRIPE_LIVE_ACCOUNT`, `PRINTINGBG_LIVE_PRO_PRICE`, `PRINTINGBG_LIVE_BUSINESS_PRICE`, `PRINTINGBG_LIVE_PORTAL`, `PRINTINGBG_ENABLE_LIVE_CONNECT`, `…_CARD`, `…_SUBSCRIPTIONS`, `…_CREDITS`, `PRINTINGBG_ENABLE_PAID_EMAIL` | всички 10 налични |
| Webhook secrets (3) | `PRINTINGBG_LIVE_WEBHOOK_SECRET`, `…_CONNECT_WEBHOOK_SECRET`, `…_THIN_WEBHOOK_SECRET` | налични |
| Runtime ключ | `PRINTINGBG_STRIPE_LIVE_KEY` | наличен |
| Pilot списък | `PRINTINGBG_LIVE_PILOT_SHOPS` | **няма го** = празен ✔ |
| Preflight ключ | `PRINTINGBG_STRIPE_LIVE_READONLY_KEY` | **няма го** ✔ (само локално) |
| Стар акаунт | `PRINTINGBG_LEGACY_STRIPE_ACCOUNT` | **няма го** ✔ |
| Стари Maistorix | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (Production + Preview) | все още налични — не се ползват от новия код в live режим. Махат се след стабилизиране, с отделно одобрение |

**Проверка на стойностите** (`vercel pull` с разрешение на собственика във временен git-ignored файл, изтрит веднага след проверката; стойностите не са извеждани):

| Проверка | Резултат |
|---|---|
| `VERCEL_ENV=production`, `STRIPE_MODE=live` | **PASS** |
| `PRINTINGBG_ENABLE_LIVE_CONNECT/CARD/SUBSCRIPTIONS/CREDITS` = `false` | **PASS** (и четирите) |
| `PRINTINGBG_ENABLE_PAID_EMAIL` = `false` | **PASS** |
| `PRINTINGBG_LIVE_PILOT_SHOPS` празен / липсва | **PASS** |
| `PRINTINGBG_LEGACY_STRIPE_ACCOUNT` и `…_LIVE_READONLY_KEY` липсват във Vercel | **PASS** |
| `PRINTINGBG_STRIPE_LIVE_ACCOUNT` = `acct_1UmJusA0wL1SSeuB` | **PASS** |
| Pro / Business цени = проверените Live цени | **PASS** |
| `PRINTINGBG_LIVE_PORTAL` = `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` | **PASS** |
| `livePilotAllows()` с тези стойности = `false` за Connect, Card и Subscriptions | **PASS** |
| Runtime ключ, 3 webhook secrets, Supabase ключове, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL` | **Не могат да се проверят чрез pull.** Те са *Sensitive* във Vercel и `vercel pull` връща маската `[SENSITIVE]`. Това е защита на Vercel, не грешка в конфигурацията. Проверката става при Vercel build: `configureNext()` → `liveSettings()` проверява `rk_live_`, Live акаунта, URL-ите и Supabase ключовете и спира build-а при несъответствие. При runtime `billing()` сверява акаунта и `livemode` с Live API |

Независима защита: без `PRINTINGBG_LIVE_PILOT_SHOPS` функцията `livePilotAllows()` връща `false` за Connect, Card и Subscriptions дори при флаг `true` (тест T4). Изключение е `PRINTINGBG_ENABLE_PAID_EMAIL`, който не зависи от pilot списъка. При 0 картови поръчки той няма ефект.

## 4. Live Stripe — само четене (Preflight ключ, локално)

Live акаунт `acct_1UmJusA0wL1SSeuB`, `livemode=true`.

| Проверка | Резултат |
|---|---|
| Акаунт: ID, charges_enabled, EUR | **PASS** |
| Pro цена (990 EUR/месец, licensed, per_unit) | **PASS** |
| Business цена (2490 EUR/месец) | **PASS** |
| Точно един подходящ Live Portal: cancel at period end, без смяна на план | **PASS** — `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` |
| Destination `…/api/stripe/live/platform` | **PASS:** enabled, snapshot, `@self`, API `2026-11-18.endive`, 12/12 точни събития |
| Destination `…/api/stripe/live/connected` | **PASS:** enabled, snapshot, `@accounts`, `2026-11-18.endive`, 11/11 точни събития |
| Destination `…/api/stripe/live/accounts` | **PASS:** enabled, **thin**, `@self`, 8/8 точни v2 събития |
| Общо destinations в акаунта | 3; няма към стария `/api/stripe/webhook` |
| Последни събития (v1/v2) | **НЕПРОВЕРЕНО.** Preflight ключът няма `event_read` (403). Проверката е по-подходяща във Фаза 3, след реална доставка |
| Live Accounts v2 | 0 (няма продавачи) |

Забележка: старият скрипт `live-verify-004c12.mjs` дава 2 фалшиви FAIL за `connect=undefined`, защото Stripe вече не връща това поле. Проверката е заменена с v2 `event_destinations` (`events_from`) в `.stripe-sandbox/004c19/live-destinations-004c19.mjs`, който е git-ignored.

## 5. Build и регресионни тестове

### Блокиращ дефект — поправен
При `STRIPE_MODE=live` функцията `configureNext()` ([next.config.ts](../next.config.ts)) викаше и `legacySettings()`. Тя изисква `PRINTINGBG_LEGACY_STRIPE_ACCOUNT` и стар `STRIPE_SECRET_KEY`. След single-account решението (004C.14) тази променлива липсва във Vercel, така че **Production build-ът щеше да падне**. 004C.15 погрешно отчете, че не е нужна за build. Поправка: в live режим се вика само `liveSettings()`. `legacy` режимът остава непроменен.

### Резултати (действителни)

| Проверка | Резултат |
|---|---|
| `npx tsc --noEmit` | **PASS** (exit 0) |
| `node --test tests/*.mjs` (12 файла) | **58 pass, 0 fail, 6 skip** |
| 6-те SKIP (SEO, искат `SEO_TEST_ORIGIN`) срещу текущия `https://www.3dprintingbg.com` | **10/10 pass, 0 skip** |
| `test/004c15-functional.ts` | **10/10 PASS** |
| `test/004c15-sql-guards.mjs` (PGlite) | **6/6 PASS** |
| `test/004c19-build-guard.ts` (нов) | **5/5 PASS** с поправката. С кода от `a7e12b1`: **B1 FAIL** (доказва дефекта) |
| ESLint | 20 грешки в 12 файла, **всички извън промените на branch-а** (стари). Двете в моя тестов файл са оправени. Next 16 не пуска lint при build |
| **Реален production build** | **НЕ Е ИЗПЪЛНЕН.** Изисква Production стойностите (секция 3). Предложение: build-ът на самия Vercel при deployment с `--skip-domain`, без пренасочване на трафика (секция 8) |

## 6. Production SQL — текущо състояние (read-only)

Изпълнено през `scripts/production-migrate.mjs`: проверка на проекта и endpoint-а, TLS `verify-full` с официалния Supabase CA. Транзакцията е `read only` и завършва с `rollback`.

| Проверка | Резултат |
|---|---|
| Проект / база | `gyzjiwuaczfjrkztwjzm` / `postgres`, PostgreSQL 17.6, `transaction_read_only=on` |
| Обекти от 004c-01/02/03 (таблици, колони, индекси, функции, тригери) | **Нито един не съществува** — миграциите са приложими |
| `billing_sandbox` маркер | няма ✔ |
| Предпоставки (`shops`, `profiles`, `plans`, `listings`, `orders`, `order_items`, `credit_transactions`, `request_offers`; планове `free/pro/business/starter/unlimited`) | налични ✔ |
| Вече приложени защитни тригери | `guard_shop_entitlements`, `guard_order_state`, `guard_listing_entitlements`. Проверено: важат само за `anon`/`authenticated` и не пречат на 004c-01…03 |
| Съвместимост със стария код между миграцията и deploy-а | ✔ Наложеният платеж пише `billing_stock_managed=false` и без карта, затова новите тригери не го засягат |

**Базови бройки (без лични данни):** auth users 71 · profiles 71 · shops 30 (28 активни) · listings 72 (55 активни) · orders 21 (19 наложен платеж, 2 лично вземане) · order_items 23 · credit transactions 2. Всички 30 магазина са на `free`, без активен платен план.
**Стари Stripe данни:** абонаменти 0 · Stripe customers 1 (без абонамент) · Connect акаунти 0 · картови поръчки 0 · отрицателни наличности 0. Cutover-ът не засяга активни финансови задължения.

`supabase_migrations.schema_migrations` липсва. Миграциите се прилагат ръчно, затова версията се проверява по обекти.

## 7. Криптиран архив

| Проверка | Резултат |
|---|---|
| Наличност | `C:\Users\welle\3DPrintingBG-Backup-20261214-130722` |
| EFS | **PASS.** 383/383 файла криптирани, 0 некриптирани |
| Цялост на `database.dump` | **PASS.** 2 073 674 bytes, SHA-256 `3102e723…5430d0976` съвпада с манифеста и с 004C.4 |
| Актуалност | **НЕ е актуален.** Snapshot 2026-12-14 11:10 UTC. Спрямо сега има +2 потребителя, +1 магазин, +6 обяви, +5 поръчки, +2 кредитни транзакции и по-късните защитни миграции |
| Restore | Не е тестван (решение на собственика). EFS recovery PFX не е експортиран (004C.4) |

Препоръка: преди миграциите свеж `pg_dump` (само четене към Production) в нова поддиректория на същата EFS папка, със SHA-256 и `pg_restore --list`. Наличен е `pg_dump` 18.7; свободни ~15 GB. Включен е като стъпка 0 в одобрението.

## 8. Предложен план за Фаза 2 (изисква одобрение)

0. Свеж EFS архив на базата (`pg_dump -Fc`, verify-full), SHA-256 и TOC проверка.
1. `004c-01-live-billing.sql` → read-only проверка: таблици, колони, тригери, `billing_live_configuration` = Live акаунт + проект, всички `billing_live_offers.approved=false`, непроменени бройки.
2. `004c-02-stock-and-notifications.sql` → проверка на функции и тригери, бройките.
3. `004c-03-email-and-finance.sql` → проверка. **004c-04 не се изпълнява.** 004c-05…17 са извън обхвата.
4. Deployment на проверения commit с Vercel CLI: `vercel deploy --prod --skip-domain` от worktree-а. Vercel прави **реалния production build** с Production стойностите, а `configureNext()` проверява Live конфигурацията. Без пренасочване на трафика.
5. Проверка на новия deployment URL: webhook endpoints, невалиден подпис → 400, платежните пътища → 503/403 при изключени флагове.
6. `vercel promote <deployment>` → `www.3dprintingbg.com`.
7. Fast-forward на `main` до същия commit (`git push origin <commit>:main`), за да съвпада Git с Production. Vercel ще направи автоматичен build на **същия** проверен commit.

Rollback: `vercel promote` на предишния deployment `dpl_9QuEhAjF…`. Защото кодът в `main` не чете новите стойности, а SQL промените са само добавки и старият код ги понася. При започнати Live финансови операции важи правилото: `STRIPE_MODE=live` остава.

## 9. Променени файлове (тази мисия)

- `next.config.ts` — live build без стария акаунт.
- `test/004c19-build-guard.ts` — нов, 5 теста.
- `test/004c18-runtime-validation.ts` — премахнат `any` (lint).
- `docs/mission-004c19-production-dark-deployment-report.md` — този отчет.

## 10. Оставащи блокери и рискове

| # | Блокер / риск | Тежест |
|---|---|---|
| 1 | Режим, флагове, pilot списък, акаунт, цени и Portal във Vercel са **проверени (PASS)**. Sensitive стойностите (ключ, secrets, URL-и) се проверяват едва от Vercel build-а и runtime guard-а във Фаза 2 | не блокира |
| 2 | Одобрение за Production SQL, свеж архив, deployment и push към `main` | блокира Фаза 2 |
| 3 | Restore не е тестван, EFS recovery PFX не е експортиран. Остатъчен риск при загуба на данни | приет от собственика; смекчен от адитивни миграции + свеж dump |
| 4 | Live събития не са проверени (няма `event_read` в Preflight ключа) | Фаза 3 |
| 5 | `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` (Maistorix) още са във Vercel; стария destination `inspiring-brilliance` не е деактивиран | отделно одобрение |
| 6 | Новите endpoints в live режим и старият `/api/stripe/webhook` → 410 | проверява се във Фаза 3 |
| 7 | 20 стари ESLint грешки | не блокира |

**GO/NO-GO за реален платежен пилот: NO-GO.** Dark deployment-ът още не е направен. Нужни са и `billing_live_offers.approved=true`, UUID на пилотния магазин, отделно включване на флаговете и Live smoke test с реално плащане. Всичко това е извън обхвата на мисията.

*Без секретни ключове, пароли и лични данни.*
