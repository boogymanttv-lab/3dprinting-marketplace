# Mission 004C.14 — Single Stripe Account Cutover: Финален отчет

**Дата:** 15 декември 2026 г.  
**Branch:** `codex/mission-004c9-stripe-sync` · HEAD `bddd40a`  
**Git статус:** clean (всички промени са uncommitted — без push/merge/deployment)  
**NO-GO за deployment до одобренията в секция 10.**

---

## 1. Контекст и архитектурно решение

Собственикът потвърди, че старият Maistorix Stripe акаунт няма плащания, покупки, абонаменти, свързани производители или незавършени операции за 3DPrintingBG. Вместо двуфазен Dark Deployment (legacy → live), системата стартира директно с `STRIPE_MODE=live` и всички платежни feature flags на `false`.

**Отпадат:**
- `PRINTINGBG_LEGACY_STRIPE_ACCOUNT` (Maistorix Account ID)
- `STRIPE_SECRET_KEY` (стар live ключ)
- `STRIPE_WEBHOOK_SECRET` (стар webhook secret — незадължителен)
- SQL миграция `004c-04` (`apply_legacy_card_order`)
- `legacy_platform` колона в `billing_live_configuration`
- Фаза A (`STRIPE_MODE=legacy`) на deployment

---

## 2. Направени код промени

### 2.1 TypeScript — 4 файла

#### `src/lib/billing/policy.ts` — `liveSettings()`

**Преди:**
```typescript
platform !== 'acct_1UhCsLPRwYpkvvAO' && platform !== env.PRINTINGBG_LEGACY_STRIPE_ACCOUNT &&
/^acct_[a-zA-Z0-9]+$/.test(env.PRINTINGBG_LEGACY_STRIPE_ACCOUNT ?? ''),
```

**След:**
```typescript
platform !== 'acct_1UhCsLPRwYpkvvAO',
```

`liveSettings()` вече не изисква `PRINTINGBG_LEGACY_STRIPE_ACCOUNT`.

---

#### `src/lib/stripe.ts` — `billing()`

**Преди:**
```typescript
const { data } = await admin.from('billing_live_configuration').select('platform')
  .eq('platform', platform).eq('project_ref', ref)
  .eq('legacy_platform', process.env.PRINTINGBG_LEGACY_STRIPE_ACCOUNT!).single()
```

**След:**
```typescript
const { data } = await admin.from('billing_live_configuration').select('platform')
  .eq('platform', platform).eq('project_ref', ref).single()
```

DB заявката вече не филтрира по `legacy_platform`.

---

#### `src/app/api/stripe/webhook/route.ts`

**Преди:**
```typescript
import { productionBilling } from '@/lib/billing/legacy'
import { legacyWebhook } from '@/lib/billing/legacy-webhook'
import { webhook } from '@/lib/billing/webhook'

export function POST(request: Request) {
  return productionBilling() ? legacyWebhook(request) : webhook(request, false)
}
```

**След:**
```typescript
import { legacyWebhook, legacySignatureOnly } from '@/lib/billing/legacy-webhook'
import { webhook } from '@/lib/billing/webhook'

export function POST(request: Request) {
  if (process.env.STRIPE_MODE === 'live') return legacySignatureOnly(request)
  if (process.env.STRIPE_MODE === 'legacy') return legacyWebhook(request)
  return webhook(request, false)
}
```

При `STRIPE_MODE=live` старият webhook route проверява подпис, но не обработва събития.

---

#### `src/lib/billing/legacy-webhook.ts` — нова функция `legacySignatureOnly()`

Добавен runtime import на `Stripe` (не само тип) и нова експортирана функция:

```typescript
export function legacySignatureOnly(request: Request) {
  return billingResponse(async () => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET
    check(secret?.startsWith('whsec_'), 400, 'Невалиден подпис.')
    const raw = await request.text()
    try { Stripe.webhooks.constructEvent(raw, request.headers.get('stripe-signature') ?? '', secret!) }
    catch { check(false, 400, 'Невалиден подпис.') }
    return { received: true }
  })
}
```

---

### 2.2 SQL миграции — 4 файла

#### `supabase/production/004c-01-live-billing.sql`

Таблицата `billing_live_configuration` вече съдържа само `platform` и `project_ref` (без `legacy_platform`).

**Guard преди:**
```sql
or coalesce(current_setting('printingbg.legacy_account',true),'') !~ '^acct_[A-Za-z0-9]+$'
or current_setting('printingbg.live_account') in (current_setting('printingbg.legacy_account'),'acct_1UhCsLPRwYpkvvAO')
```

**Guard след:**
```sql
or current_setting('printingbg.live_account',true) = 'acct_1UhCsLPRwYpkvvAO'
```

**Таблица преди:**
```sql
create table public.billing_live_configuration (
  singleton boolean primary key default true check(singleton),
  platform text not null, legacy_platform text not null,
  project_ref text not null check(project_ref='gyzjiwuaczfjrkztwjzm'),
  check(platform<>legacy_platform)
);
insert into public.billing_live_configuration(platform,legacy_platform,project_ref)
values(current_setting('printingbg.live_account'),current_setting('printingbg.legacy_account'), ...);
```

**Таблица след:**
```sql
create table public.billing_live_configuration (
  singleton boolean primary key default true check(singleton),
  platform text not null,
  project_ref text not null check(project_ref='gyzjiwuaczfjrkztwjzm')
);
insert into public.billing_live_configuration(platform,project_ref)
values(current_setting('printingbg.live_account'), current_setting('printingbg.supabase_project_ref'));
```

---

#### `supabase/production/004c-02-stock-and-notifications.sql`

Guard: премахната проверка за `legacy_platform`.

**Преди:**
```sql
platform=current_setting('printingbg.live_account',true) and
legacy_platform=current_setting('printingbg.legacy_account',true)
```
**След:**
```sql
platform=current_setting('printingbg.live_account',true)
```

---

#### `supabase/production/004c-03-email-and-finance.sql`

Идентична промяна на guard-а (същата като 004c-02).

---

#### `supabase/production/004c-04-legacy-card-continuity.sql`

**Не се изпълнява.** Добавен header коментар:
```sql
-- SUPERSEDED by Mission 004C.14 (single-account cutover). The old Maistorix account has no
-- 3DPrintingBG payments, so apply_legacy_card_order is never called. Skip this migration.
```

`apply_legacy_card_order` се вика само от `legacyWebhook`, която при `STRIPE_MODE=live` вече не се достига. Функцията не е необходима.

---

## 3. Поведение на `/api/stripe/webhook` при `STRIPE_MODE=live`

| Условие | HTTP | Поведение |
|---|---|---|
| `STRIPE_WEBHOOK_SECRET` не е зададен | 400 | Reject — не може да се провери подпис |
| `STRIPE_WEBHOOK_SECRET` зададен, невалиден подпис | 400 | Reject — `constructEvent` хвърля |
| `STRIPE_WEBHOOK_SECRET` зададен, валиден подпис | 200 | Acknowledge — събитието **не** се обработва |
| Без Maistorix ключ/акаунт | — | Не се изисква |

Препоръка: `STRIPE_WEBHOOK_SECRET` може изобщо да не се задава в Vercel. При `live` режим старият endpoint се самоблокира с 400 за всяка заявка.

---

## 4. Верификационен скрипт

Файл: `E:\Сайтове\3dprinting_marketplace\.stripe-sandbox\004c12\live-verify-004c12.mjs`

Версия: 004C.13 → 004C.14 (само коментар в заглавния ред, логиката е от 004C.13).

**Корекции от 004C.13 (остават валидни):**
- Чете `PRINTINGBG_STRIPE_LIVE_READONLY_KEY` (не `LIVE_KEY`)
- Проверява `PRINTINGBG_LIVE_PORTAL` env var срещу намерения Portal ID
- Проверява `connect: true` за connected webhook
- Пагинирано четене (`has_more`) за всички v1 list endpoints
- Exit code: 0 = all verified, 1 = FAIL, 2 = UNVERIFIED или липсващ ключ
- Проверява `STRIPE_MODE` и при `live` — наличие на `PRINTINGBG_LIVE_PORTAL`

**Потвърден Portal ID:** `bpc_1UmwaTA0wL1SSeuBeX1E0eXu`

---

## 5. Извършени проверки

| Проверка | Статус | Метод |
|---|---|---|
| TypeScript компилация (`tsc --noEmit`) | ✅ Чиста | Автоматична |
| `git diff --stat` — 8 файла, очаквани промени | ✅ Верифициран | Прегледан diff |
| `liveSettings()` без `PRINTINGBG_LEGACY_STRIPE_ACCOUNT` → не 503 | ✅ Логически | Code trace |
| `billing()` без `legacy_platform` в DB query | ✅ Логически | Code trace |
| `legacySignatureOnly()` без secret → 400 | ✅ Логически | Code trace |
| `legacySignatureOnly()` с невалиден подпис → 400 | ✅ Логически | Code trace |
| SQL guard-ове без `printingbg.legacy_account` → не raise | ✅ Логически | SQL trace |
| `004c-04` маркиран, не се изпълнява | ✅ Документирано | — |

**Предстоят (не са изпълнявани):**
- Функционален тест на `/api/stripe/webhook` с реален `whsec_` и Stripe payload
- Интеграционен тест на `/api/stripe/live/platform` с реален webhook event
- Изпълнение на `live-verify-004c12.mjs` с Production readonly key
- SQL в Production (изисква одобрение)
- E2E тест на OTP вход и офлайн поръчка след deployment
- Пилотен тест на Connect onboarding, карта и абонамент

---

## 6. Git статус на branch `codex/mission-004c9-stripe-sync`

```
HEAD:   bddd40a  docs: record recovery VM synthetic acceptance
Статус: uncommitted изменения в 8 файла (tsc: чиста)
Commits ahead of main: 129
```

Промените от 004C.14 **не са commit-нати.** Изчакват одобрение за SQL и deployment.

---

## 7. SQL миграции — точни команди

**Изисква:** `psql` с connection string за Production Project `gyzjiwuaczfjrkztwjzm`.  
**Ред:** 01 → 02 → 03. 004c-04 се пропуска.

```powershell
# 004c-01: billing_live_configuration, billing_live_offers, billing_checkouts, grants
psql "$DB_URL" `
  -v ON_ERROR_STOP=1 `
  -v "printingbg.supabase_project_ref=gyzjiwuaczfjrkztwjzm" `
  -v "printingbg.live_account=acct_1UmJusA0wL1SSeuB" `
  -f "supabase\production\004c-01-live-billing.sql"

# 004c-02: billing_stock_reserved, protect_stock trigger, consume_offline_stock trigger
psql "$DB_URL" `
  -v ON_ERROR_STOP=1 `
  -v "printingbg.supabase_project_ref=gyzjiwuaczfjrkztwjzm" `
  -v "printingbg.live_account=acct_1UmJusA0wL1SSeuB" `
  -f "supabase\production\004c-02-stock-and-notifications.sql"

# 004c-03: billing_email_queue, finance functions
psql "$DB_URL" `
  -v ON_ERROR_STOP=1 `
  -v "printingbg.supabase_project_ref=gyzjiwuaczfjrkztwjzm" `
  -v "printingbg.live_account=acct_1UmJusA0wL1SSeuB" `
  -f "supabase\production\004c-03-email-and-finance.sql"
```

### Сверка след SQL (задължителна, преди deployment)

```sql
-- Конфигурация (само platform и project_ref — без legacy_platform)
select platform, project_ref from public.billing_live_configuration;
-- Очаквано: platform='acct_1UmJusA0wL1SSeuB', project_ref='gyzjiwuaczfjrkztwjzm'

-- Offers каталог (approved=false до одобрение на собственика)
select id, amount, max_listings, approved from public.billing_live_offers order by amount;
-- Очаквано: free/0/3/false, pro/990/25/false, business/2490/null/false

-- RLS включена на всички billing таблици
select tablename, rowsecurity from pg_tables
where schemaname='public' and tablename like 'billing%';

-- Stock writers (не трябва два на listings)
select tgname, tgrelid::regclass from pg_trigger
where tgname in ('billing_protect_stock','billing_consume_offline_stock');

-- apply_legacy_card_order НЕ трябва да съществува (004c-04 е пропуснат)
select proname from pg_proc where proname='apply_legacy_card_order';
-- Очаквано: 0 реда
```

---

## 8. Vercel Production — минимален env var списък

> Секретите се въвеждат само в Vercel Dashboard. Не се записват тук.

### Задължителни

```
STRIPE_MODE                             = live
NEXT_PUBLIC_APP_URL                     = https://www.3dprintingbg.com
NEXT_PUBLIC_SUPABASE_URL                = https://gyzjiwuaczfjrkztwjzm.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY           = <съществуващ>
SUPABASE_SERVICE_ROLE_KEY               = <съществуващ>

PRINTINGBG_STRIPE_LIVE_ACCOUNT          = acct_1UmJusA0wL1SSeuB
PRINTINGBG_STRIPE_LIVE_KEY              = <новия sk_live_ или rk_live_>
PRINTINGBG_STRIPE_LIVE_READONLY_KEY     = <ограничен readonly ключ — за verify скрипта>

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

### Незадължителни (Maistorix)

```
STRIPE_WEBHOOK_SECRET    = <whsec_ на стария /api/stripe/webhook, ако се запазва>
```

Ако не се зададе: `/api/stripe/webhook` → 400 за всяка заявка при `STRIPE_MODE=live`.  
`PRINTINGBG_LEGACY_STRIPE_ACCOUNT` и `STRIPE_SECRET_KEY` **вече не са нужни.**

### Запазват се без промяна

```
CRON_SECRET, RESEND_API_KEY, OTP_*, Analytics, SEO
PRINTINGBG_STRIPE_SANDBOX_ACCOUNT, PRINTINGBG_STRIPE_SANDBOX_KEY
```

---

## 9. Rollback процедура

> Пълна версия: `E:\Сайтове\3dprinting_marketplace\.stripe-sandbox\004c13\rollback-procedure.md`

**Принцип:** `STRIPE_MODE` остава `live` докато има активни абонаменти, плащания или незавършени финансови задължения. 24 часа не са достатъчна гаранция.

### Стъпки

1. **Незабавно — спиране на нови плащания** (Vercel, без redeploy):
   ```
   PRINTINGBG_ENABLE_LIVE_CONNECT        = false
   PRINTINGBG_ENABLE_LIVE_CARD           = false
   PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS  = false
   PRINTINGBG_ENABLE_LIVE_CREDITS        = false
   PRINTINGBG_LIVE_PILOT_SHOPS           = (празно)
   ```
   `STRIPE_MODE` остава `live`. Webhook handlers продължават да работят.

2. **Мониторинг — нулеви задължения** (Stripe Dashboard):
   - Subscriptions: 0 active/trialing
   - Checkout: 0 open sessions
   - Webhooks: 0 pending/retrying за трите destinations
   - 0 incomplete/past_due subscriptions, 0 open disputes

3. **Превключване** (само след стъпка 2):
   ```
   STRIPE_MODE = legacy
   ```
   Нов Vercel deploy.

4. **Не трийте** `PRINTINGBG_LIVE_WEBHOOK_SECRET`, `PRINTINGBG_LIVE_CONNECT_WEBHOOK_SECRET`, `PRINTINGBG_LIVE_THIN_WEBHOOK_SECRET`, `PRINTINGBG_LIVE_PORTAL`, `PRINTINGBG_STRIPE_LIVE_KEY` до пълно изчистване.

5. **Destinations** — не деактивирайте ръчно. Stripe ги маркира след изчерпване на retries.

6. **SQL rollback** — не е необходим при нормален rollback. При критичен проблем:
   ```sql
   begin;
   update public.billing_live_offers set approved = false;
   commit;
   ```

---

## 10. Оставащи блокери и последователност за активиране

### Ръчни действия (собственика)

1. **Stripe Live Dashboard:**
   - Потвърди Portal `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` (active, live, cancel at period end, no plan change).
   - Създай 3 destinations (вж. 004C.12 отчет) → копирай 3 `whsec_`.

2. **Supabase Production — SQL:**
   - Изпълни 004c-01, 004c-02, 004c-03 (командите в секция 7).
   - Провери сверката.

3. **Vercel:**
   - Въведи всички env vars от секция 8.
   - Deploy на branch `codex/mission-004c9-stripe-sync` (HEAD `bddd40a`).

4. **Верификация:**
   - Пусни `node .stripe-sandbox/004c12/live-verify-004c12.mjs` → прати изхода.
   - Smoke тест (вж. секция 10.2).

5. **Пилот:**
   - Задай `PRINTINGBG_LIVE_PILOT_SHOPS = <UUID>`.
   - Включвай флаговете поотделно: CONNECT → CARD → SUBSCRIPTIONS.

### Smoke тест (след deployment)

```
[ ] OTP вход работи
[ ] Офлайн поръчка (наложен платеж / лично вземане) се създава успешно
[ ] POST /api/stripe/webhook без подпис → HTTP 400
[ ] POST /api/stripe/live/platform без подпис → HTTP 400
[ ] POST /api/stripe/live/platform → не 503 (handlers са достъпни)
[ ] Dashboard права и планове непроменени
[ ] Съществуващите магазини и обяви непроменени
```

### Решения за одобрение (все още отворени)

| # | Решение |
|---|---|
| A | SQL 004c-01..03 в Production **без тестван restore** — приемаш ли риска? |
| B | Каталог `billing_live_offers` с `approved=true` за пилота (Free 3 обяви / Pro 25 / Business ∞)? |
| C | UUID на пилотния магазин |
| D | CREDITS и PAID_EMAIL флагове — само след отделно одобрение |

---

## 11. Потвърдена конфигурация

| Параметър | Стойност |
|---|---|
| Live Account ID | `acct_1UmJusA0wL1SSeuB` |
| Pro Price ID | `price_1UmL0IA0wL1SSeuBwwyAi5Hd` (9,90 EUR/месец) |
| Business Price ID | `price_1UmL0IA0wL1SSeuBvtiV4DS4` (24,90 EUR/месец) |
| Customer Portal | `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` |
| Supabase Project | `gyzjiwuaczfjrkztwjzm` |
| Комисион | 10% за всички планове (fee\_bps = 1000) |
| Наложен платеж | Без Stripe комисиона |
| `billing_live_offers.approved` | `false` при старт (промяна само с одобрение) |

---

*Отчет генериран от Claude Code · branch `codex/mission-004c9-stripe-sync` · 2026-12-15*
