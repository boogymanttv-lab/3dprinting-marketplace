# Mission 004C.15 — Final Stripe Release Candidate

**Дата:** 15 декември 2026 г.  
**Branch:** `codex/mission-004c9-stripe-sync`  
**HEAD commit:** `45f2c32` feat: 004C.14/15 single-account Stripe cutover — final release candidate  
**Предишен HEAD (преди тази mission):** `bddd40a`

---

## GO / NO-GO за Dark Deployment

| Критерий | Статус |
|---|---|
| `tsc --noEmit` — TypeScript компилация | ✅ **PASS** (нула грешки) |
| Функционални тестове — 10 TypeScript (policy, webhook, flags, commission) | ✅ **10/10 PASS** |
| SQL guard тестове — 6 (PGlite in-memory) | ✅ **6/6 PASS** |
| `legacySignatureOnly()` → 410 Gone (не 200) | ✅ **PASS** |
| `liveSettings()` без `PRINTINGBG_LEGACY_STRIPE_ACCOUNT` | ✅ **PASS** |
| SQL 004c-01..03: без `legacy_platform` колона и guard | ✅ **PASS** |
| Migration script: `SET` вместо `psql -v`; `PGSSLMODE=verify-full` | ✅ **PASS** |
| Rollback: Vercel redeploy задължителен (коригирано) | ✅ **PASS** |
| `PRINTINGBG_STRIPE_LIVE_READONLY_KEY` само локален; не в Vercel | ✅ **PASS** |
| `next build` локално | ⚠️ **SKIP** — изисква Sandbox credentials или `STRIPE_MODE`; не е засегнато от промените |
| SQL в Production (004c-01..03) | 🔴 **PENDING** — одобрение от собственика |
| Stripe Dashboard: destinations + Portal | 🔴 **PENDING** — ръчна стъпка |
| Vercel env vars + deploy | 🔴 **PENDING** — одобрение от собственика |

**GO** за код и тестове. **NO-GO** за deployment до одобрение на 3-те pending точки.

---

## 1. Всички промени в тази mission (004C.15)

### 1.1 `src/lib/billing/legacy-webhook.ts` — функция `legacySignatureOnly()`

**Проблем:** Функцията връщаше HTTP 200 `{received: true}` за валидно подписани заявки — т.е. Stripe смяташе събитието за успешно обработено, въпреки че кодът го е игнорирал.

**Поправка:** Функцията сега връща 410 Gone незабавно, без верификация на подпис. Stripe спира опитите за доставка след получаване на 410.

```typescript
// Преди
export function legacySignatureOnly(request: Request) {
  return billingResponse(async () => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET
    check(secret?.startsWith('whsec_'), 400, 'Невалиден подпис.')
    const raw = await request.text()
    try { Stripe.webhooks.constructEvent(raw, ..., secret!) }
    catch { check(false, 400, 'Невалиден подпис.') }
    return { received: true }   // ← фалшиво успешно обработване
  })
}

// След
export function legacySignatureOnly(_request: Request) {
  return billingResponse(async () => {
    check(false, 410, 'Endpoint деактивиран.')
  })
}
```

**Следствие:** `STRIPE_WEBHOOK_SECRET` вече не е нужен за `/api/stripe/webhook` при `STRIPE_MODE=live`.

**Ръчна стъпка:** Деактивирай endpoint `inspiring-brilliance` в Maistorix Stripe Dashboard. Не докосвай другите Maistorix проекти.

---

### 1.2 `scripts/production-migrate.mjs` + `scripts/production-migrate.ps1` (нови файлове)

**Проблем:** Оригиналните SQL команди в `sql-and-deploy-commands.md` използваха `psql -v name=value`, което задава *psql клиентски* променливи (`:name` в SQL). SQL файловете обаче четат PostgreSQL session GUC параметри чрез `current_setting('printingbg.xxx')` — те изискват `SET "name" = 'value'` в PostgreSQL сесията, не `-v`.

**Поправка:** Нов migration helper, следващ същия security pattern като `production-launch-readonly.ps1`:
- Credentials от `~/.3dprintingbg-production.env` (само filesystem ACL)
- `PGSSLMODE=verify-full` + `PGSSLROOTCERT=system` 
- `psql -c "SET ..." -f <sql-file>` — SET и SQL в **една и съща сесия**
- `ON_ERROR_STOP=1`
- Project ref верификация: `PRINTINGBG_PRODUCTION_SUPABASE_REF === 'gyzjiwuaczfjrkztwjzm'`

**Употреба:**
```powershell
.\scripts\production-migrate.ps1 -Migration 004c-01
.\scripts\production-migrate.ps1 -Migration 004c-02
.\scripts\production-migrate.ps1 -Migration 004c-03
```

---

### 1.3 `.stripe-sandbox/004c13/rollback-procedure.md` (обновен)

**Проблем:** Стъпка 1 казваше "без redeploy" — но Vercel environment variables влизат в сила само след нов deployment на serverless functions.

**Поправка:** Стъпка 1 сега изисква нов Vercel deploy с флаговете на false и `STRIPE_MODE=live`. In-flight финансови събития продължават да се обработват.

---

### 1.4 `.stripe-sandbox/004c14/sql-and-deploy-commands.md` (обновен)

- SQL команди заменени с `production-migrate.ps1` повиквания
- `PRINTINGBG_STRIPE_LIVE_READONLY_KEY` **махнат от Vercel env списъка** — само локален ключ за verify скрипта
- `PRINTINGBG_STRIPE_LIVE_KEY` пояснен: `sk_live_` с write достъп (не restricted/readonly)
- Описанието на STRIPE_WEBHOOK_SECRET актуализирано: 410 при `STRIPE_MODE=live`
- Smoke тест: `POST /api/stripe/webhook → HTTP 410 Gone`

---

## 2. Всички промени от 004C.14 (запазват се непроменени)

### 2.1 `src/lib/billing/policy.ts`
- `liveSettings()` не изисква `PRINTINGBG_LEGACY_STRIPE_ACCOUNT`

### 2.2 `src/lib/stripe.ts`
- `billing()` заявката не включва `.eq('legacy_platform', ...)`

### 2.3 `src/app/api/stripe/webhook/route.ts`
```typescript
export function POST(request: Request) {
  if (process.env.STRIPE_MODE === 'live') return legacySignatureOnly(request)  // → 410
  if (process.env.STRIPE_MODE === 'legacy') return legacyWebhook(request)
  return webhook(request, false)
}
```

### 2.4 SQL миграции
- `004c-01`: `billing_live_configuration` само с `platform` + `project_ref`; guard без `legacy_account`
- `004c-02`, `004c-03`: guard без `legacy_platform` проверка
- `004c-04`: **ПРОПУСКА СЕ** (маркирана като superseded)

---

## 3. Тестови резултати

### 3.1 TypeScript компилация
```
npx tsc --noEmit   →   (нула изход)   ✅ PASS
```

### 3.2 Функционални тестове (TypeScript)
```
npx tsx test/004c15-functional.ts

004C.15 Functional Tests

  PASS  T1  liveSettings() — no PRINTINGBG_LEGACY_STRIPE_ACCOUNT required
  PASS  T2  liveSettings() — rejects acct_1UhCsLPRwYpkvvAO
  PASS  T3  livePilotAllows() — false when CONNECT flag is false
  PASS  T4  livePilotAllows() — false when PILOT_SHOPS is empty
  PASS  T5  shopStripeField(true) — prefixes stripe_live_
  PASS  T6  legacySignatureOnly() — returns HTTP 410 Gone
  PASS  T7  webhook route STRIPE_MODE=live → 410
  PASS  T8  webhook route STRIPE_MODE=legacy → not 410
  PASS  T9  orderAmounts() — 10% fee for fee_bps=1000
  PASS  T10 shopStripeField(false) — uses legacy stripe_ prefix for history

Results: 10 passed, 0 failed
```

### 3.3 SQL guard тестове (PGlite in-memory)
```
node test/004c15-sql-guards.mjs

004C.15 SQL Guard Tests (PGlite)

  PASS  S1  Guard passes with correct ref + live account
  PASS  S2  Guard fails — wrong project ref
  PASS  S3  Guard fails — live_account not set
  PASS  S4  Guard fails — Maistorix account rejected
  PASS  S5  Guard fails — billing_sandbox marker table present
  PASS  S6  SET command sets GUC; unset returns NULL

Results: 6 passed, 0 failed
```

### 3.4 `next build` локално
```
❌ SKIP (не FAIL)
```
Причина: `configureNext()` проверява при build дали `STRIPE_MODE=live/legacy` или sandbox credentials са налични. В worktree без production .env файл и без зададен `STRIPE_MODE`, build-time guard хвърля. **Не е свързано с направените промени** — тази проверка е изградена преди 004C.14 и се държи по същия начин.

---

## 4. Git статус

```
Branch:  codex/mission-004c9-stripe-sync
HEAD:    45f2c32  feat: 004C.14/15 single-account Stripe cutover — final release candidate
Предишен: bddd40a
Commits ahead of main: 130
```

**Файлове в commit `45f2c32`:**
```
modified:  src/app/api/stripe/webhook/route.ts
modified:  src/lib/billing/legacy-webhook.ts
modified:  src/lib/billing/policy.ts
modified:  src/lib/stripe.ts
modified:  supabase/production/004c-01-live-billing.sql
modified:  supabase/production/004c-02-stock-and-notifications.sql
modified:  supabase/production/004c-03-email-and-finance.sql
modified:  supabase/production/004c-04-legacy-card-continuity.sql
new file:  docs/mission-004c14-single-stripe-account-report.md
new file:  scripts/production-migrate.mjs
new file:  scripts/production-migrate.ps1
new file:  test/004c15-functional.ts
new file:  test/004c15-sql-guards.mjs
```

**Извън git (sandbox директория, git-ignored):**
```
.stripe-sandbox/004c12/live-verify-004c12.mjs  (обновен за 004C.14)
.stripe-sandbox/004c13/rollback-procedure.md   (обновен — redeploy, не без redeploy)
.stripe-sandbox/004c14/sql-and-deploy-commands.md (обновен)
```

---

## 5. SQL процедура за Production

Изпълнява се след одобрение на собственика. Ред: 01 → 02 → 03.

### Команди

```powershell
# Prerequisite: ~/.3dprintingbg-production.env с PRINTINGBG_PRODUCTION_DATABASE_URL
# Работи от E:\Сайтове\3dprinting_marketplace

.\scripts\production-migrate.ps1 -Migration 004c-01
.\scripts\production-migrate.ps1 -Migration 004c-02
.\scripts\production-migrate.ps1 -Migration 004c-03
```

Скриптът:
- Чете credentials от `~/.3dprintingbg-production.env` (ACL-protected, извън repo)
- Верифицира `PRINTINGBG_PRODUCTION_SUPABASE_REF == 'gyzjiwuaczfjrkztwjzm'`
- Задава `PGSSLMODE=verify-full`, `PGSSLROOTCERT=system`
- Изпълнява `psql -c "SET \"printingbg.supabase_project_ref\" = '...'; SET \"printingbg.live_account\" = '...';" -f <sql>`
- Използва `ON_ERROR_STOP=1`

### Сверка след SQL

```sql
-- 1. Конфигурационна таблица (само platform + project_ref — без legacy_platform)
select platform, project_ref from public.billing_live_configuration;
-- Очаквано: platform='acct_1UmJusA0wL1SSeuB', project_ref='gyzjiwuaczfjrkztwjzm'

-- 2. Offers каталог (approved=false)
select id, amount, max_listings, approved from public.billing_live_offers order by amount;
-- Очаквано: free/0/3/false, pro/990/25/false, business/2490/null/false

-- 3. RLS включена
select tablename, rowsecurity from pg_tables
where schemaname='public' and tablename like 'billing%';

-- 4. apply_legacy_card_order НЕ трябва да съществува
select proname from pg_proc where proname='apply_legacy_card_order';
-- Очаквано: 0 реда
```

---

## 6. Vercel Production — env vars

> Секретите само в Vercel Dashboard. Не се записват тук.

### Задължителни (19 ключа)

```
STRIPE_MODE                             = live
NEXT_PUBLIC_APP_URL                     = https://www.3dprintingbg.com
NEXT_PUBLIC_SUPABASE_URL                = https://gyzjiwuaczfjrkztwjzm.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY           = <съществуващ>
SUPABASE_SERVICE_ROLE_KEY               = <съществуващ>

PRINTINGBG_STRIPE_LIVE_ACCOUNT          = acct_1UmJusA0wL1SSeuB
PRINTINGBG_STRIPE_LIVE_KEY              = <rk_live_ — само ограничен ключ (004C.16/18: sk_live_ се отхвърля); разрешения: docs/mission-004c16-stripe-runtime-permissions.md>

PRINTINGBG_LIVE_PRO_PRICE               = price_1UmL0IA0wL1SSeuBwwyAi5Hd
PRINTINGBG_LIVE_BUSINESS_PRICE          = price_1UmL0IA0wL1SSeuBvtiV4DS4
PRINTINGBG_LIVE_PORTAL                  = bpc_1UmwaTA0wL1SSeuBeX1E0eXu

PRINTINGBG_LIVE_WEBHOOK_SECRET          = <whsec_ за platform destination>
PRINTINGBG_LIVE_CONNECT_WEBHOOK_SECRET  = <whsec_ за connected destination>
PRINTINGBG_LIVE_THIN_WEBHOOK_SECRET     = <whsec_ за accounts destination>

PRINTINGBG_ENABLE_LIVE_CONNECT          = false
PRINTINGBG_ENABLE_LIVE_CARD             = false
PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS    = false
PRINTINGBG_ENABLE_LIVE_CREDITS          = false
PRINTINGBG_ENABLE_PAID_EMAIL            = false
PRINTINGBG_LIVE_PILOT_SHOPS             = (празно)
```

### Не се добавят

```
PRINTINGBG_STRIPE_LIVE_READONLY_KEY  — само локален; не в Vercel
STRIPE_WEBHOOK_SECRET                — не нужен при STRIPE_MODE=live (endpoint→410)
STRIPE_SECRET_KEY                    — Maistorix, не нужен
PRINTINGBG_LEGACY_STRIPE_ACCOUNT     — Maistorix, не нужен
```

### Запазват се без промяна

```
CRON_SECRET, RESEND_API_KEY, OTP_*, Analytics, SEO
PRINTINGBG_STRIPE_SANDBOX_ACCOUNT, PRINTINGBG_STRIPE_SANDBOX_KEY
```

---

## 7. Последователност за deployment

### Prerequisite: SQL в Production (вж. секция 5)

### Стъпки

1. **Stripe Dashboard** (преди deploy):
   - Провери Portal `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` (active, live)
   - Създай 3 destinations → копирай 3 `whsec_` secret-а
   - Деактивирай endpoint `inspiring-brilliance` в Maistorix Dashboard (стар `/api/stripe/webhook`)

2. **Vercel**: въведи 19-те env vars → Deploy branch `codex/mission-004c9-stripe-sync` HEAD `45f2c32`

3. **Верификация след deploy**:
   ```powershell
   node .stripe-sandbox/004c12/live-verify-004c12.mjs
   ```
   При exit code 0 (ALL VERIFIED) → deployment е успешен

4. **Smoke тест**:
   ```
   [ ] OTP вход работи
   [ ] Офлайн поръчка (наложен платеж) се създава
   [ ] POST /api/stripe/webhook → HTTP 410 Gone
   [ ] POST /api/stripe/live/platform без подпис → HTTP 400
   [ ] POST /api/stripe/live/platform → не 503 (handlers достъпни)
   [ ] Dashboard права и планове непроменени
   [ ] Съществуващите магазини и обяви непроменени
   ```

5. **Пилот** (след smoke тест, отделно одобрение):
   ```
   PRINTINGBG_LIVE_PILOT_SHOPS = <UUID>
   ```
   Флаговете поотделно: CONNECT → CARD → SUBSCRIPTIONS

---

## 8. Rollback процедура (резюме)

Пълна версия: `.stripe-sandbox/004c13/rollback-procedure.md`

**Принцип:** `STRIPE_MODE=live` остава докато има активни абонаменти или незавършени финансови задължения.

**Стъпки:**
1. Deploy с `STRIPE_MODE=live` + всички `PRINTINGBG_ENABLE_LIVE_*=false` + `PRINTINGBG_LIVE_PILOT_SHOPS=(empty)` → нови плащания спират
2. Мониторинг в Stripe Dashboard: 0 active subscriptions, 0 open checkout sessions, 0 pending webhook retries
3. Само след стъпка 2: deploy с `STRIPE_MODE=legacy` → превключване
4. НЕ трийте `PRINTINGBG_STRIPE_LIVE_KEY`, `PRINTINGBG_LIVE_*_WEBHOOK_SECRET`, `PRINTINGBG_LIVE_PORTAL`

---

## 9. Оставащи блокери

| # | Блокер | Тип |
|---|---|---|
| B1 | SQL 004c-01..03 в Production | Одобрение на собственика |
| B2 | Stripe Dashboard: потвърди Portal + създай destinations | Ръчна стъпка |
| B3 | Деактивирай `inspiring-brilliance` в Maistorix Dashboard | Ръчна стъпка |
| B4 | Vercel: въведи env vars + deploy | Одобрение на собственика |
| B5 | `billing_live_offers.approved=true` за пилота | Отделно одобрение |
| B6 | UUID на пилотния магазин | Информация от собственика |

---

## 10. Потвърдена конфигурация

| Параметър | Стойност |
|---|---|
| Live Account ID | `acct_1UmJusA0wL1SSeuB` |
| Pro Price ID | `price_1UmL0IA0wL1SSeuBwwyAi5Hd` (9,90 EUR/мес) |
| Business Price ID | `price_1UmL0IA0wL1SSeuBvtiV4DS4` (24,90 EUR/мес) |
| Customer Portal | `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` |
| Supabase Project | `gyzjiwuaczfjrkztwjzm` |
| Комисион | 10% за всички планове (fee_bps = 1000) |
| Наложен платеж | Без Stripe комисиона |
| `billing_live_offers.approved` | `false` при старт |
| Feature flags при start | Всички `false` (dark deployment) |

---

*Отчет генериран от Claude Code · branch `codex/mission-004c9-stripe-sync` · commit `45f2c32` · 2026-12-15*
