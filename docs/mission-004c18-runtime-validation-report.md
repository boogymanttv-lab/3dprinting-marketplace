# Mission 004C.18 — Restricted Runtime Key Validation

**Branch:** `codex/mission-004c9-stripe-sync` · **Базов commit:** `d272a2e`  
**Ключ:** Sandbox `rk_test_` runtime ключ от локален файл извън repo (стойността никога не е извеждана; съобщенията на Stripe са прочистени от частичния му край).  
**Акаунт:** Sandbox платформа `acct_1UhCsLPRwYpkvvAO`, `livemode=false`. Преди **всеки запис** скриптът проверява `GET /v1/account` (точен ID) и `balance.livemode === false`; при разлика спира.  
**Използвано:** само ограниченият ключ, през същия Stripe SDK и кодовите пътища на проекта (`createSeller`, `createOnboardingLink`, `checkoutParams`). Без OAuth/MCP и без стандартния Sandbox ключ.

## Резюме

- **29 от 30** проверки в основния прогон са PASS; **1 FAIL**: липсва `dispute_read` за собствения акаунт (Account).
- Допълнителен прогон: 3 PASS, същото FAIL (потвърждава грешката).
- **Единствена нужна корекция:** добави `dispute_read` = **Read** в „In your account“ (за connected вече работи). Причина: събития за спорове по платформените абонаментни плащания идват без `event.account`, а `webhook.ts` вика `disputes.retrieve` без Stripe-Account.
- Всички отворени въпроси от 004C.16 са затворени (секция 3).
- Негативните контроли потвърждават, че ключът е наистина ограничен.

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

### Допълнителен прогон (`… extra`)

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
| `GET /v1/account` с ограничен ключ | работи без отделно разрешение |
| inline `price_data`/`product_data` изискват ли `product_write`/`plan_write` | **не** — достатъчно е `checkout_session_write` (платформа и connected) |
| `expand balance_transaction` на charge | работи с `charge_read` |
| Account Link с `v2_account_storer_write` | работи (и създаване на Account v2) |
| права за connected (Stripe-Account) | потвърдени за Checkout write и четене на balance/charges/PI/disputes/refunds |
| thin events retrieve | работи с `event_read` |
| `dispute_read` в Account | **нужно** (кореcция) |

## 4. Окончателна таблица с разрешенията

„Account“ = In your account; „Connected“ = In connected accounts. Нивата за **Connected** са доказани като *достатъчни*, но не е тествано дали по-ниско ниво би било отказано (няма негативен контрол за тях).

| Разрешение | Account | Connected | Доказано от |
|---|---|---|---|
| `checkout_session_write` | **Write** | **Write** | D1–D5, E1, X3 |
| `customer_write` | **Write** | None | C1, C2 |
| `plan_read` (Prices) | **Read** | None | C3 |
| `product_read` | **Read** | None | C3 |
| `subscription_read` | **Read** | None | C4, C5 |
| `invoice_read` | **Read** | None | C5, C6 |
| `customer_portal_write` (+read) | **Write** | None | F1, F2 |
| `payment_intent_read` | **Read** | **Read** | X2, G5 |
| `charge_read` (вкл. refunds) | **Read** | **Read** | G2, X2, G5, G6 |
| `dispute_read` | **Read** ← *липсва в ключа* | **Read** | G6 (C), G3/X1 (A, FAIL) |
| `application_fee_read` | **Read** | None | G1 |
| `balance_read` | **Read** | **Read** | A2, G4 |
| `v2_account_read` | **Read** | None | B2, B4 |
| `v2_account_storer_write` | **Write** | None | B1, B3 |
| `event_read` | **Read** | None | H1 |

**Потвърдено None:** `product_write`, `webhook_read/write`, `transfer_write` (N1–N3). Другите отказани/ненужни права не са тествани отделно.

Забележка: потребителят съобщава 16 категории в ключа; в таблицата са 15. Конфигурацията на самия ключ не е достъпна на скрипта, затова не мога да кажа коя е допълнителната (ако има излишна — премахни я).

## 5. Направени промени

- Нов `test/004c18-runtime-validation.ts` (локален валидатор: чете ключа от файл, прочиства изхода, guard преди всеки запис, режим `extra`).
- `docs/mission-004c16-stripe-runtime-permissions.md`: `dispute_read` в Account е коригиран на **Read**.
- Няма промени в продукционния код.

## 6. Git

- Commit: вж. последния commit на branch `codex/mission-004c9-stripe-sync` (след `d272a2e`). Без push, без deployment.
- `tsc --noEmit`: чисто.

## 7. Оставащи действия

1. Dashboard (Sandbox): добави на runtime ключа `dispute_read` = **Read** в „In your account“. После пусни: `npx tsx test/004c18-runtime-validation.ts <results.json> extra` — очаквано X1 PASS.
2. Провери кой е 16-ият набор разрешения в ключа и махни всичко, което не е в таблицата в секция 4.
3. Създай Live `rk_live_` ключ със **същата** таблица (вкл. `dispute_read`), задай го като `PRINTINGBG_STRIPE_LIVE_KEY` във Vercel; `PRINTINGBG_STRIPE_LIVE_READONLY_KEY` остава само локално. Тестове с Live ключа — само след отделно одобрение (без плащания).
4. Непокрито от тези тестове: доставка/подпис на реален thin event към webhook (проверява се локално с `parseEventNotification`), отказ при по-ниско ниво за „Connected“ колоните, реално плащане/Portal flow през браузър.
5. Блокерите от 004C.15 (Production SQL, destinations, Vercel deploy) остават.

*Без секретни ключове, пароли и лични данни.*
