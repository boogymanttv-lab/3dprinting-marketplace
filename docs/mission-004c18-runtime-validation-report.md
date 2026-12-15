# Mission 004C.18 — Restricted Runtime Key Validation

**Branch:** `codex/mission-004c9-stripe-sync` · **Базов commit:** `d272a2e`  
**Ключ:** Sandbox `rk_test_` runtime ключ от локален файл извън repo (стойността никога не е извеждана; съобщенията на Stripe са прочистени от частичния му край).  
**Акаунт:** Sandbox платформа `acct_1UhCsLPRwYpkvvAO`, `livemode=false`. Преди **всеки запис** скриптът проверява `GET /v1/account` (точен ID) и `balance.livemode === false`; при разлика спира.  
**Използвано:** само ограниченият ключ, през същия Stripe SDK и кодовите пътища на проекта (`createSeller`, `createOnboardingLink`, `checkoutParams`). Без OAuth/MCP и без стандартния Sandbox ключ.

## Резюме (финално)

- Основен прогон: **29 PASS, 1 FAIL** (липсваше `dispute_read` в Account).
- След добавяне на **Payment Disputes → Read** (In your account) допълнителният прогон (`extra`) е **4/4 PASS**, вкл. **X1 = PASS**. Основните 30 теста не са повторени.
- Резултатът в резюме: всички изпълнени проверки са PASS; единствената открита липса е затворена.
- Всички отворени въпроси от 004C.16 са затворени, с една уговорка за `GET /v1/account` (секция 3).
- Негативните контроли потвърждават, че ключът е наистина ограничен.
- Причина за `dispute_read` в Account: събития за спорове по платформените абонаментни плащания идват без `event.account`, а `webhook.ts` вика `disputes.retrieve` без Stripe-Account.

### Повторен `extra` прогон (след добавянето на правото)

| Рез. | ID | Операция | Детайл |
|---|---|---|---|
| PASS | X0 | идентичност (`GET /v1/account`) | Sandbox ID потвърден |
| **PASS** | **X1** | `GET /v1/disputes` list (+ retrieve) в Account | успешно, **0 спора** — разрешението е доказано от успешния list (същото разрешение като retrieve); retrieve на конкретен спор не е упражнен, защото платформата няма спорове |
| PASS | X2 | платформени `charges` (expand `balance_transaction`) + `payment_intents/{id}` | PI `succeeded` |
| PASS | X3 | платформена Checkout сесия + expand `payment_intent` | `complete` |

## 1. Действителни API тестове

Колони: резултат · тест · очаквано разрешение · детайл. A = Account, C = connected (Stripe-Account хедър).

### Основен прогон (`test/004c18-runtime-validation.ts`)

| Рез. | ID | Операция | Разрешение | Детайл |
|---|---|---|---|---|
| PASS | A1 | `GET /v1/account` | не е документирано | ID съвпада със Sandbox платформата |
| PASS | A2 | `GET /v1/balance` | `balance_read` (A) | `livemode=false` |
| PASS | B1 | `POST /v2/core/accounts` (`createSeller`) | `v2_account_storer_write` | създаден Account v2, Merchant, `livemode=false` |
| PASS | B2 | `GET /v2/core/accounts/{id}` с `include` merchant/defaults/requirements/identity | `v2_account_read` | `merchant.applied=true`, метаданните съвпадат |
| PASS | B3 | `POST /v2/core/account_links` (`createOnboardingLink`) | `v2_account_storer_write` | URL към `connect.stripe.com` |
| PASS | B4 | `GET /v2/core/accounts` (list) | `v2_account_read` | 6 акаунта |
| PASS | C1 | `POST /v1/customers` | `customer_write` | създаден, `livemode=false` |
| PASS | C2 | `GET /v1/customers/{id}` | `customer_read` (покрит от write) | ok |
| PASS | C3 | `GET /v1/prices/{id}` + expand `product` | `plan_read` + `product_read` | 990, product expanded |
| PASS | C4 | `GET /v1/subscriptions` (list, status=all) | `subscription_read` | ok |
| PASS | C5 | `GET /v1/subscriptions/{id}` + expand `latest_invoice` | `subscription_read` + `invoice_read` | active, invoice expanded |
| PASS | C6 | `GET /v1/invoices/{id}` + `GET /v1/invoice_payments` | `invoice_read` | paid, 1 плащане |
| PASS | D1 | Checkout `mode=subscription`, съществуваща Pro цена (A) | `checkout_session_write` | open, 990 |
| PASS | D2 | `GET /v1/checkout/sessions/{id}` | read (покрит от write) | `open` |
| PASS | D3 | `POST …/expire` | `checkout_session_write` | `expired` |
| PASS | D4 | Checkout `mode=payment` с **inline `price_data`/`product_data`** (A, кредити) | само `checkout_session_write` | 500, прието без product/price write |
| PASS | D5 | `POST …/expire` | `checkout_session_write` | `expired` |
| PASS | E1 | **Direct Charge**: Checkout с inline `price_data` + `application_fee_amount` + `Stripe-Account` (C) | `checkout_session_write` в C | open сесия на connected акаунт |
| PASS | F1 | `GET /v1/billing_portal/configurations` (+ retrieve) | `customer_portal_read` | cancel=`at_period_end`, update=false |
| PASS | F2 | `POST /v1/billing_portal/sessions` | `customer_portal_write` | URL към `billing.stripe.com` |
| PASS | G1 | `GET /v1/application_fees` (list + retrieve) | `application_fee_read` | 3 |
| PASS | G2 | `GET /v1/refunds` (A) | `charge_read` | 3 |
| **FAIL** | G3 | `GET /v1/disputes` (A) | `dispute_read` (A) | **403 `more_permissions_required`: Payment Disputes Read** |
| PASS | G4 | `GET /v1/balance` + Stripe-Account | `balance_read` (C) | ok |
| PASS | G5 | `charges` list/retrieve (expand `balance_transaction`) + `payment_intents/{id}` + Stripe-Account | `charge_read` + `payment_intent_read` (C) | balance_transaction expanded, PI `succeeded` |
| PASS | G6 | `disputes` + `refunds` list + Stripe-Account | `dispute_read` + `charge_read` (C) | 1 спор, 2 възстановявания |
| PASS | H1 | `GET /v2/core/events` list + retrieve | `event_read` | 5 събития, retrieve ok |
| PASS | N1 | `POST /v1/products` (**трябва да е отказано**) | `product_write`=None | отказан (403) |
| PASS | N2 | `GET /v1/webhook_endpoints` (**отказан**) | `webhook_read`=None | отказан (403) |
| PASS | N3 | `POST /v1/transfers` (**отказан**) | `transfer_write`=None | отказан (403) |

### Допълнителен прогон (`… extra`) — първи, преди добавянето на `dispute_read` (финалният е в резюмето)

| Рез. | ID | Операция | Разрешение | Детайл |
|---|---|---|---|---|
| PASS | X0 | идентичност | — | Sandbox ID потвърден |
| **FAIL** | X1 | `disputes` list + retrieve (A) | `dispute_read` (A) | 403, същата липса |
| PASS | X2 | `charges` list/retrieve (expand `balance_transaction`) + `payment_intents/{id}` (A) | `charge_read` + `payment_intent_read` (A) | PI `succeeded` |
| PASS | X3 | `GET checkout/sessions/{id}` + expand `payment_intent` (A, завършена сесия) | `checkout_session_read` (A) | `complete` |

## 2. Записи в Sandbox (всички с guard)

1 Account v2 (Merchant, метаданни само за теста), 1 Account Link, 1 клиент, 3 Checkout сесии (2 изтекли; **Direct Charge сесията остава open до автоматично изтичане ≤24 ч**), 1 портал сесия. Без плащания и такси, без Live.

## 3. Какво затвориха тестовете (спрямо 004C.16)

| Отворена точка | Резултат |
|---|---|
| `GET /v1/account` с ограничен ключ | работи, **но** не е доказано дали се дължи на допълнително право: ако 16-ата категория на Sandbox ключа е Accounts v1 Read (вероятно), тя може да е причината. Затова за Live **включи Accounts v1 Read** (runtime вика този endpoint при всяка billing заявка) или го провери, като временно го махнеш от Sandbox ключа |
| inline `price_data`/`product_data` изискват ли `product_write`/`plan_write` | **не** — достатъчно е `checkout_session_write` (платформа и connected) |
| `expand balance_transaction` на charge | работи с `charge_read` |
| Account Link с `v2_account_storer_write` | работи (и създаване на Account v2) |
| права за connected (Stripe-Account) | потвърдени за Checkout write и четене на balance/charges/PI/disputes/refunds |
| thin events retrieve | работи с `event_read` |
| `dispute_read` в Account | **нужно** (кореcция) |

## 4. Окончателна таблица за Live Runtime ключа (`rk_live_`) — 16 категории

„Account“ = In your account; „Connected“ = In connected accounts.

**Имена в Dashboard:** точно потвърдени са само етикетите, цитирани в отговорите на Stripe при отказ (маркирани ✔) и тези, които ти назова. Останалите етикети са най-вероятните и **трябва да се сверят визуално** при създаването на ключа; API идентификаторът е еднозначен.

| # | Категория в Dashboard | API идентификатор | Account | Connected | Доказано от |
|---|---|---|---|---|---|
| 1 | Checkout Sessions *(етикет за сверка)* | `checkout_session_write` | **Write** | **Write** | D1–D5, E1, X3 |
| 2 | Customers *(за сверка)* | `customer_write` | **Write** | None | C1, C2 |
| 3 | Prices *(за сверка)* | `plan_read` | **Read** | None | C3 |
| 4 | Products ✔ (етикет „Products Write“ от грешката) — тук **Read** | `product_read` | **Read** | None | C3; N1 (Write отказан) |
| 5 | Subscriptions *(за сверка)* | `subscription_read` | **Read** | None | C4, C5 |
| 6 | Invoices *(за сверка)* | `invoice_read` | **Read** | None | C5, C6 |
| 7 | Customer portal *(за сверка)* | `customer_portal_write` | **Write** | None | F1, F2 |
| 8 | PaymentIntents *(за сверка)* | `payment_intent_read` | **Read** | **Read** | X2, G5 |
| 9 | Charges and Refunds *(за сверка)* | `charge_read` | **Read** | **Read** | G2, X2, G5, G6 |
| 10 | **Payment Disputes** ✔ | `dispute_read` | **Read** | **Read** | X1 (A, след добавянето), G6 (C) |
| 11 | Application Fees *(за сверка)* | `application_fee_read` | **Read** | None | G1 |
| 12 | Balance *(за сверка)* | `balance_read` | **Read** | **Read** | A2, G4 |
| 13 | **Accounts v2 — Read** *(етикет по твое съобщение)* | `v2_account_read` | **Read** | **Read** *(копира се автоматично от Account)* | B2, B4 |
| 14 | Accounts v2 — създаване/Account Links *(етикет за сверка)* | `v2_account_storer_write` | **Write** | None | B1, B3 |
| 15 | Events *(за сверка)* | `event_read` | **Read** | None | H1 |
| 16 | **Accounts v1 — Read** *(вероятната 16-а категория, по твое съобщение)* | `connected_account_read` (Direct) | **Read** | None | не е доказана поотделно — вж. уговорката |

**Уговорка за №16:** runtime вика `GET /v1/account` при всяка billing заявка. Тестът A1 мина, но ключът вероятно съдържа Accounts v1 Read, така че не е доказано, че без него щеше да мине. Затова е в таблицата за Live (дребно, само четене). Ако искаш строг минимум, махни го от Sandbox ключа и пусни `extra` (X0 е тестът за това).

**Потвърдено None (негативни контроли N1–N3):** Products Write (`product_write`), Webhook Endpoints/Event Destinations (`webhook_read`), Transfers Write (`transfer_write`) — всички отказани. Нивата в „Connected“ са доказани като *достатъчни*; не е тествано дали по-ниско ниво би било отказано.


## 5. Направени промени

- Нов `test/004c18-runtime-validation.ts` (локален валидатор: чете ключа от файл, прочиства изхода, guard преди всеки запис, режим `extra`).
- `docs/mission-004c16-stripe-runtime-permissions.md`: `dispute_read` в Account е коригиран на **Read**.
- Няма промени в продукционния код.

## 6. Git

- Commit: вж. последния commit на branch `codex/mission-004c9-stripe-sync` (след `d272a2e`). Без push, без deployment.
- `tsc --noEmit`: чисто.


## 7. Оставащи действия

1. Създай Live `rk_live_` ключ с таблицата от секция 4 (16 категории), задай го като `PRINTINGBG_STRIPE_LIVE_KEY` във Vercel; `PRINTINGBG_STRIPE_LIVE_READONLY_KEY` остава само в локалния файл. Сверка на етикетите в Dashboard (колона „за сверка“).
2. Тестове с Live ключа — само четения и само след отделно одобрение (без плащания, без Live записи).
3. По желание: провери минималността на №16 (махни Accounts v1 Read от Sandbox ключа → `extra`).
4. Непокрито: подпис/доставка на реален thin event към webhook (проверява се локално с `parseEventNotification`), отказ при по-ниско ниво в „Connected“, реален браузърен Checkout/Portal flow, retrieve на конкретен спор (платформата няма спорове).
5. Блокерите от 004C.15 (Production SQL, destinations, Vercel deploy) остават.

*Без секретни ключове, пароли и лични данни.*
