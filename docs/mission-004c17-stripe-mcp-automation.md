# Mission 004C.17 — Stripe MCP Automation

**Branch:** `codex/mission-004c9-stripe-sync` · **Базов commit:** `c8dbfe0`  
**Резултат:** MCP е достъпен и е ограничен до 3DPrintingBG Sandbox. **Създаване на ограничени API ключове не се поддържа** — Sandbox runtime ключът остава ръчно действие. Изпълнени са само четения (без записи) върху съществуващи тестови ресурси.

> Предишен опит в същата mission (Stripe MCP липсваше в сесията) е заменен от този отчет.

---

## 1. Потвърждение за MCP и обхват

| Проверка | Резултат |
|---|---|
| `list_available_accounts_or_orgs` | Точно **един** акаунт: `acct_1UhCsLPRwYpkvvAO`, `livemode:false`, име "3DPrintingBG sandbox" |
| `GET /v1/account` през MCP | Същият ID, `country:BG`, валута `eur`, `charges_enabled`/`payouts_enabled`/`card_payments`/`transfers` активни |
| `GET /v1/balance` | `livemode:false` |
| Live/Maistorix достъп | Няма: MCP предлага само горния акаунт; всички заявки са с `livemode:false` |

Този акаунт е същият, който `liveSettings()` изрично отхвърля като Live платформа — т.е. не може да се използва погрешно като Live.

## 2. Прочетена документация

`docs/mission-004c16-stripe-runtime-permissions.md` (commit `c8dbfe0`) — таблицата с минимални разрешения е непроменена и е основата за секция 4.

## 3. Може ли MCP да създава ограничени ключове?

**Не (по наличното).** Търсенията за "restricted API key", "api keys manage/create/revoke" върнаха само операции за Approval Requests и Provisioning Executions — нищо за API ключове или техните разрешения. `manage_stripe_accounts` само връща линк към Dashboard за промяна на достъпа на **сесията**, не за ключове.

Следствие: стъпка 4 (подготовка на Sandbox runtime ключ) не е автоматизируема.

## 4. Оставащо ръчно действие: Sandbox runtime ключ

Dashboard (Sandbox 3DPrintingBG) → Developers → API keys → Create restricted key. Права според 004C.16, секция 3:

- **Write:** Checkout Sessions (Account + Connected), Customers, Customer portal, Accounts v2 (`v2_account_storer_write`).
- **Read:** Prices, Products, Subscriptions, Invoices, PaymentIntents (Account + Connected), Charges (Account + Connected), Balance (Account + Connected), Disputes (Connected), Application fees, `v2_account_read`, Events.
- Всичко останало: None. По-специално `product_write` и `plan_write` = None (за теста на inline `price_data`/`product_data`).

Ключът се записва само в локален файл извън repo — не в чата, не във Vercel.

## 5. Изпълнени операции (всички през OAuth/MCP, всички четения)

| # | Операция | Резултат |
|---|---|---|
| 1 | `GetAccount` | OK — вж. секция 1 |
| 2 | `GetBalance` | OK, testmode |
| 3 | `GetV2CoreAccounts` (list, limit 10) | 5 съществуващи Accounts v2 акаунта, `livemode:false`; най-новите три имат `applied_configurations:["merchant"]`, `dashboard:"full"`, `fees_collector/losses_collector/requirements_collector = stripe`, метаданни `printingbg_shop` — точно формата, която изискват `accountParams()` и `sellerReadiness()` |
| 4 | `GetBillingPortalConfigurations` | 1 активна конфигурация, `is_default:true`: `subscription_cancel.enabled` с `mode:"at_period_end"`, `subscription_update.enabled:false` — съответства на проверките в `api/stripe/portal` |
| 5 | `GetSubscriptions` (limit 5) | 2 активни абонамента (990 и 2490 евроцента/месец, `per_unit`, `licensed`, `interval:month`, метаданни `printingbg_ref`) — отговарят на `priceMatches()` |
| 6 | `GetCheckoutSessions` (limit 5) | Сесии `mode:subscription`, `livemode:false`, `cs_test_` префикс, `metadata.printingbg_ref`, `adaptive_pricing` изключено, `payment_method_types:["card"]`, статуси `complete`/`expired` |
| 7 | `stripe_search` (документация/операции) | Само търсене |

**Записи:** не са извършвани. Не са създавани клиенти, акаунти, сесии, линкове или конфигурации. Не са извиквани `stripe_api_write` и операции със скриващи одобрение.

## 6. OAuth срещу runtime ключ — какво доказват резултатите

Всичко в секция 5 е **[OAuth/MCP]**. То доказва:
- Sandbox ресурсите от предишните mission съществуват и имат очакваната форма (Accounts v2 Merchant, портал, абонаменти, Checkout).
- OAuth идентичността може да чете `GET /v1/account`.

То **не доказва**:
- че ограничен `rk_` ключ може да вика `GET /v1/account` (викан при всяка billing заявка);
- че `checkout_session_write` е достатъчно за Direct Charge с inline `price_data`/`product_data` без `product_write`/`plan_write`;
- че Account Link (`POST /v2/core/account_links`) работи с `v2_account_storer_write`;
- права върху **connected** акаунти (Stripe-Account хедър): MCP има един `stripe_context` и не е ясно да може да подава connected контекст.

**[runtime rk_test_ ключ]: нито една проверка не е изпълнена** (ключ няма).

## 7. Ограничения на MCP

- Няма операции за API ключове и техните разрешения.
- Един акаунт в сесията; записите изискват човешко одобрение на отделна страница (`human_confirmation`).
- Не се демонстрира Direct Charge/Connect заявка с Stripe-Account; Account Links и thin events не са тествани (не са четения на съществуващ ресурс).
- Проверките са върху вече съществуващи данни, не нов сценарий.

## 8. Оставащи ръчни действия

1. Създай Sandbox `rk_test_` ключ (секция 4) и го запази локално.
2. Пусни целеви скрипт **с този ключ** (чете го от файла, не го печата): `GET /v1/account` + `balance`; създаване на Account v2 + Account Link; Checkout абонамент; Direct Charge с inline `price_data`/`product_data`; Customer Portal сесия; `v2.core.events.retrieve`. Прегледай Request logs за откази и подай резултата за допълване на 004C.16.
3. Ако всичко мине — същото разрешение за Live `rk_live_` (отделна Live стъпка след одобрение).
4. Решено: само `rk_live_` (кодът вече отхвърля `sk_live_`).
5. Блокерите от 004C.15 (Production SQL, destinations, Vercel deploy) са непроменени.

## 9. Git

- Променен е само този документ. Код и тестове — без промени; `tsc` и тестовете не са пускани наново.
- Без push, без deployment, без Live, Maistorix, Production SQL и разходи.

*Без секретни ключове, пароли и лични данни (личните данни в отговорите на Sandbox акаунта са пропуснати).*
