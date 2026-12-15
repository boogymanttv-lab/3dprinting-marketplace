# Mission 004C.16 — Restricted Stripe Runtime Key

**Branch:** `codex/mission-004c9-stripe-sync` · **Предишен commit:** `b3f6629`  
**Обхват:** само Stripe API операциите на Live пътя (`STRIPE_MODE=live`, не-legacy код). Без Production операции, deployment или промени в Stripe/Vercel.

---

## 1. Важно за надеждността на таблицата

- Имената на разрешенията по-долу са **API идентификаторите от официалната справка** на Stripe ([API permissions reference](https://docs.stripe.com/keys/permissions-reference)), прочетена в тази mission.
- Справката **не съдържа** Dashboard етикетите и **не разграничава** "In your account" / "In connected accounts". Колоната "Connected" е изведена от кода (има ли `stripeAccount` хедър) и от бележката на Stripe, че разрешения, означени "(Direct)", **не могат да авторизират Connect заявки**.
- Затова таблицата е **изведена от кода + документацията**, а не потвърдена срещу Dashboard. Преди Production ключът трябва да се провери с Sandbox rk_test_ ключ със същите настройки (вж. секция 6).
- Write включва Read (Stripe).

## 2. Операции в Live пътя (от кода)

| Операция | Файл | Акаунт |
|---|---|---|
| `accounts.retrieveCurrent`, `balance.retrieve` (проверка на акаунт/режим при всяка заявка) | `src/lib/stripe.ts` | платформа |
| `customers.create/retrieve` | `api/stripe/checkout`, `portal` | платформа |
| `prices.retrieve` (expand `product`) | `api/stripe/checkout` | платформа |
| `subscriptions.list/retrieve` (expand `latest_invoice`) | checkout, webhook, analytics | платформа |
| `checkout.sessions.create` (абонамент, кредити — платформа; поръчки с `price_data`/`product_data` и `application_fee_amount` — **connected, Direct Charge**) | `billing/checkout.ts` | платформа + connected |
| `checkout.sessions.retrieve` (expand `payment_intent`) | checkout, webhook, analytics | платформа + connected |
| `billingPortal.configurations.retrieve`, `billingPortal.sessions.create` | `api/stripe/portal` | платформа |
| `invoices.retrieve`, `invoicePayments.list` | `billing/webhook.ts` | платформа |
| `charges.retrieve` (expand `balance_transaction` в seller-finance), `paymentIntents.retrieve` | webhook, seller-finance | платформа + connected |
| `disputes.retrieve` | webhook | connected |
| `applicationFees.retrieve` | webhook | платформа |
| `balance.retrieve` със `stripeAccount` | seller-finance | connected |
| `v2.core.accounts.create/retrieve` (Accounts v2, Merchant Configuration) | `billing/connect.ts` | платформа |
| `POST /v2/core/account_links` (rawRequest) | `billing/connect.ts` | платформа |
| `v2.core.events.retrieve` (thin events) | `billing/connect-events.ts` | платформа |
| `parseEventNotification`, `webhooks.constructEvent` | webhook routes | локално, без API извикване |

**Не се извършват от runtime:** refunds (създаване), създаване/промяна на disputes, управление на webhook endpoints/destinations, създаване на Products/Prices, transfers, payouts. Възстановяванията и споровете се правят от продавача в Full Dashboard; кодът ги само **чете** при `charge.refunded`/`charge.dispute.*`.

## 3. Минимална таблица с разрешения

Идентификатор = име в официалната справка. "Account" = In your account; "Connected" = In connected accounts.

| Разрешение (идентификатор) | Покрива | Account | Connected |
|---|---|---|---|
| `checkout_session_write` | create Checkout Session (вкл. Direct Charge, `price_data`/`product_data`, `application_fee_amount`); retrieve | **Write** | **Write** |
| `customer_write` | create Customer; retrieve | **Write** | None |
| `plan_read` (Prices) | `prices.retrieve` | **Read** | None |
| `product_read` | expand `product` на Price | **Read** | None |
| `subscription_read` | list/retrieve Subscription | **Read** | None |
| `invoice_read` | `invoices.retrieve`, `invoicePayments.list`, expand `latest_invoice` | **Read** | None |
| `customer_portal_write` | `billingPortal.sessions.create` (+ configurations retrieve) | **Write** | None |
| `payment_intent_read` | retrieve PaymentIntent, expand `payment_intent` | **Read** | **Read** |
| `charge_read` | retrieve Charge; refunds (само четене) | **Read** | **Read** |
| `dispute_read` | retrieve Dispute | **Read** *(коригирано в 004C.18: реален тест показа 403 без него в Account)* | **Read** |
| `application_fee_read` *(Direct)* | retrieve Application Fee | **Read** | None |
| `balance_read` | `balance.retrieve` | **Read** | **Read** |
| `v2_account_read` | `v2.core.accounts.retrieve` | **Read** | **Read** *(копира се автоматично в Dashboard; вж. 004C.18)* |
| `v2_account_storer_write` *(според справката покрива и POST `/v2/core/accounts`, и POST `/v2/core/account_links`)* | create Account v2; Account Links v2 | **Write** | None |
| `event_read` | `v2.core.events.retrieve` (thin events) | **Read** | None |

**Изрично None (не са нужни на runtime):** `charge_write` (refunds), `dispute_write`, `product_write`, `plan_write`, `subscription_write`, `webhook_read/write`, `connected_account_read/write`, `account_link_write` (v1, Direct), `account_session_write`, `transfer_write`, всякакви API key / IAM разрешения.

### Неясни или непотвърдени точки (честно)

1. **`GET /v1/account` (`accounts.retrieveCurrent`)** — не е в таблицата на справката. Извиква се при **всяка** billing заявка (`stripe.ts`). Предишните read-only проверки (`production-launch-readonly.mjs`) го викат с `rk_live_` ключ, но без документиран идентификатор. **Трябва да се провери със Sandbox rk_test_ ключ**; ако е отказано, runtime няма да стартира (503).
2. **Inline `price_data` / `product_data`** — документацията **не казва** изискват ли `product_write`/`plan_write`. Кодът не създава Product/Price обекти; Checkout ги създава имплицитно в рамките на сесията, затова очакването е достатъчно `checkout_session_write` (на connected акаунт, понеже поръчките са Direct Charges). **Не е потвърдено** — тествай със Sandbox ключ с `product_write`/`plan_write` = None.
3. **`expand: balance_transaction`** на charge (seller-finance) — справката не го споменава; може да изисква допълнително четене (balance transaction). Грешката в seller-finance се поглъща (`catch → null`), т.е. деградира до празни суми, не чупи плащанията.
4. **Dashboard етикетите** (напр. "Checkout Sessions", "Customers") не са в документацията; идентификаторите горе са еднозначни, но етикетите трябва да се сверят визуално.
5. **Connect "In connected accounts" нива** — изведени от кода; Stripe не публикува тези колони в справката.
6. `v2_account_storer_write` за създаване на Accounts v2 е прочетено буквално от справката; името изглежда необичайно и е добре да се потвърди от Dashboard/Sandbox.

## 4. Направени промени

### `src/lib/billing/policy.ts` — `liveSettings()`

```diff
-    key && /^sk_live_[a-zA-Z0-9]+$/.test(key) && platform && /^acct_[a-zA-Z0-9]+$/.test(platform) &&
+    key && /^(sk|rk)_live_[a-zA-Z0-9]+$/.test(key) && key !== env.PRINTINGBG_STRIPE_LIVE_READONLY_KEY &&
+    platform && /^acct_[a-zA-Z0-9]+$/.test(platform) &&
```

Запазено: `STRIPE_MODE=live`, `VERCEL_ENV=production`, Production URL и Supabase project, валидни Supabase ключове, `acct_` ≠ Sandbox акаунт и ≠ стария акаунт; в `billing()` — съвпадение на `account.id` с очаквания и `livemode === true`, плюс ред в `billing_live_configuration` за Production проекта.

**Ограничение на защитата срещу Preflight ключа:** и двата ключа са `rk_live_…`, затова префиксът не ги различава. Блокира се само **точно съвпадение** с `PRINTINGBG_STRIPE_LIVE_READONLY_KEY`, ако тази променлива присъства в средата. Тя по правило **не е във Vercel**, така че проверката е допълнителна. Реалната защита: read-only ключ ще получи отказ при първата write операция (Checkout create) — системата отказва, не плаща грешно; но не пада при старта.

### Тестове (обновени/добавени)

- `tests/billing.test.mjs`: `liveSettings` приема `sk_live_` и `rk_live_`; отхвърля `rk_live_`, равен на readonly ключа; отхвърля `sk_test_`/`rk_test_`/липсващ ключ, стария акаунт, Sandbox акаунта, Preview/localhost/чужд Supabase. Премахнати остарели твърдения за `PRINTINGBG_LEGACY_STRIPE_ACCOUNT`.
- `tests/legacy-continuity.test.mjs`: маршрутът на стария webhook — `legacy`→legacy, `live`→410 (decommissioned), `sandbox`→sandbox.
- `tests/production-billing-postgres.test.mjs`: SQL 01–03 без `legacy_account`/004c-04; guard отхвърля стария акаунт; потвърждава, че `apply_legacy_card_order` не съществува.

## 5. Резултати от тестовете (реално изпълнени)

| Проверка | Резултат |
|---|---|
| `node --test tests/billing.test.mjs tests/legacy-continuity.test.mjs tests/production-billing-postgres.test.mjs` | **25/25 pass**, 0 fail, 0 skipped (вкл. PGlite тестът за SQL 01–03 + security миграции, офлайн поръчки и резервации на наличност) |
| `npx tsx test/004c15-functional.ts` | 10/10 pass |
| `node test/004c15-sql-guards.mjs` | 6/6 pass |
| `npx tsc --noEmit` | чисто (exit 0) |
| `next build` | **не е изпълнен** (изисква Live/Sandbox env — както в 004C.15) |
| Реални Stripe извиквания с rk_ ключ | **не са изпълнявани** |

**Корекция спрямо 004C.15:** тогава не бяха пуснати съществуващите тестове в `tests/`. При пускането им сега се оказаха **два остарели теста** (стар webhook; SQL guard с `legacy_account` + 004c-04), счупени от промените в 004C.14. Тестовете са поправени (виж по-горе); кодът не е променян заради тях. Предишното твърдение, че 004C.15 тестовете покриват SQL/offline сценариите, важеше само за малките нови проверки — пълното покритие е това на `tests/`.

## 6. Оставащи действия

1. В **Stripe Sandbox** създай `rk_test_` ключ с точно разрешенията от секция 3 и пусни сценарии: onboarding (Accounts v2 + Account Link), абонамент Checkout, поръчка с Direct Charge и `price_data`/`product_data`, Customer Portal, thin event retrieve, `GET /v1/account` + `balance`. Провери в Request logs за откази. Така се затварят точки 1–3, 6 от секция 3. (Промяна в Stripe Dashboard — прави собственикът.)
2. Създай Live `rk_live_` ключ със същите разрешения и го задай като `PRINTINGBG_STRIPE_LIVE_KEY` във Vercel. `PRINTINGBG_STRIPE_LIVE_READONLY_KEY` остава само в локалния файл.
3. Преди включване на флаговете: пусни verify скрипта и един Production smoke (без реално плащане) след одобрение.
4. ~~Решение за `sk_live_`~~ **Решено от собственика: само `rk_live_`.** `liveSettings()` вече приема единствено `^rk_live_[a-zA-Z0-9]+$`; `sk_live_` се отхвърля (тест в `tests/billing.test.mjs`). Това отменя на няколко места по-горе и в 004C.15 твърденията, че `sk_live_` е допустим.
5. Всички блокери от 004C.15 (Production SQL, destinations, Vercel deploy) остават непроменени.

## 7. Git

- Промени: `src/lib/billing/policy.ts`, `tests/billing.test.mjs`, `tests/legacy-continuity.test.mjs`, `tests/production-billing-postgres.test.mjs`, този документ.
- Commit: виж последния commit на branch `codex/mission-004c9-stripe-sync` (след `b3f6629`). Без push, без deployment.

*Без секретни ключове и лични данни.*
