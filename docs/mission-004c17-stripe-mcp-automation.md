# Mission 004C.17 — Stripe MCP Automation

**Branch:** `codex/mission-004c9-stripe-sync` · **Базов commit:** `c8dbfe0`  
**Статус: БЛОКИРАНА — Stripe MCP не е наличен в тази Claude Code сесия. Не е изпълнена нито една Stripe операция.**

---

## 1. Резултат по стъпки

| # | Стъпка | Резултат |
|---|---|---|
| 1 | Потвърди, че MCP е достъпен и е само за 3DPrintingBG Sandbox | ❌ **Не е възможно.** Не е налично Stripe MCP. |
| 2 | Прочети `docs/mission-004c16-stripe-runtime-permissions.md` | ✅ Прочетен в предходната mission (commit `c8dbfe0`); таблицата с разрешения е непроменена. |
| 3 | Дали MCP позволява създаване на ограничени ключове | ⛔ Не може да се провери без достъп до сървъра. |
| 4 | Sandbox runtime ключ с минимални разрешения | ⛔ Не е изпълнено. Ръчни действия — секция 4. |
| 5 | Автоматизирани проверки (Accounts v2, Account Links, Direct Charges, Checkout, subscriptions, Portal) | ⛔ Не са изпълнени. |
| 6 | Разграничение OAuth тестове ↔ тестове с runtime ключ | ✅ Методологията е описана в секция 5 (важи за следващия опит). |

## 2. Какво е проверено реално

- `session_connectors_status` изброява свързаните конектори на сесията: `claude-artifacts`, Claude Docs, Higgsfield, Render, vidIQ, Railway, scheduled-tasks. `Netlify` е изключен, `ai-video-editor` чака авторизация. **Няма Stripe запис.**
- `ToolSearch` със заявка `stripe` върна „No matching deferred tools found“.
- Заключение: OAuth връзката, ако е направена, не е достигнала тази сесия. Вероятни причини (непотвърдени): конекторът е добавен след старта на сесията (конекторите се зареждат при старт), добавен е в друг акаунт/организация, или е в друг клиент (напр. claude.ai), а не в Claude Code desktop.

Не са предприети заобиколни пътища: не са използвани Stripe ключове от файлове, `curl` към Stripe API, Dashboard automation или Live операции. Без промени по Stripe, Vercel, Production или Maistorix.

## 3. Ограничения на MCP (какво се знае и какво не)

Не съм виждал инструментите на този сървър, затова следното е **общо знание, непотвърдено за връзката на собственика**:
- Официалният Stripe MCP обикновено излага ресурсни инструменти (клиенти, продукти, цени, плащания/линкове, фактури, абонаменти, баланс, спорове, възстановявания, търсене в документацията). Не помня инструмент за създаване на API ключове или за редакция на разрешенията им — вероятно **не** се поддържа, но това трябва да се провери от списъка с инструменти, когато сървърът е наличен.
- Вероятно няма покритие за Accounts v2, `POST /v2/core/account_links`, thin events и Customer Portal конфигурации. Тези проверки може да изискват тестови скрипт с ключа.
- **Принципно ограничение:** MCP работи с OAuth идентичност и нейните права. Успешна MCP операция **не доказва**, че ограничен `rk_` ключ има същите разрешения.

## 4. Оставащи ръчни действия (непроменени от 004C.16)

1. **Само Sandbox акаунтът на 3DPrintingBG:** Dashboard → Developers → API keys → Create restricted key (`rk_test_`) с разрешенията от секция 3 на 004C.16:
   - Write: Checkout Sessions (Account и Connected), Customers, Customer portal, Accounts v2 (`v2_account_storer_write`).
   - Read: Prices, Products, Subscriptions, Invoices, PaymentIntents (Account и Connected), Charges (Account и Connected), Balance (Account и Connected), Disputes (Connected), Application fees, `v2_account_read`, Events.
   - Всичко останало: None.
2. Запази ключа само в локалния конфигурационен файл извън repo (не в чата, не в Vercel).
3. Пусни Sandbox сценариите с този ключ: `GET /v1/account` + balance, onboarding на Account v2 + Account Link, абонамент Checkout, поръчка с Direct Charge и inline `price_data`/`product_data` (с `product_write`/`plan_write` = None), Customer Portal, thin event retrieve. Прегледай Request logs за откази. Така се затварят непотвърдените точки 1–3 и 6 от 004C.16.
4. Живият `rk_live_` ключ се създава по същия начин едва след успешния Sandbox тест.

## 5. Методология за следващия опит (когато MCP е наличен)

1. Първо `list tools` и проверка, че сесията е към акаунта на 3DPrintingBG Sandbox (сравнение на Account ID с `PRINTINGBG_STRIPE_SANDBOX_ACCOUNT`, `livemode=false`). При несъответствие — стоп.
2. Операции по запис (създаване на клиенти, сесии и пр.) — само с изрично потвърждение, върху съществуващите тестови ресурси, където е възможно.
3. Всеки резултат се маркира: **[OAuth/MCP]** или **[runtime rk_ ключ]**. Само вторият доказва разрешенията на runtime ключа; тестовете с ключа се пускат през локален скрипт, който чете ключа от файла, без да го отпечатва.

## 6. Git

- Промяна в тази mission: само този документ. Код, тестове и конфигурация — непроменени (`tsc`, 25/25 `tests/` и 16/16 от 004C.15 са от предходните mission; **не са пускани наново сега**).
- Без push, без deployment.

## 7. Как да се продължи

В Claude Code: `/mcp` (или Connectors) → потвърди, че Stripe е свързан и включен за тази сесия; стартирай **нова** сесия след това и повтори Mission 004C.17.

*Без секретни ключове и лични данни.*
