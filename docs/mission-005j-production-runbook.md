# Production runbook: 005i-02, 005j-00…08, expand/contract и контролирано активиране (версия D37)

**Статус: ПЛАН. Нищо от него не е изпълнявано срещу Production.** Всяка стъпка с ⛔ иска отделно писмено одобрение. Собственикът влиза в таблата и въвежда 2FA; пароли/ключове не се пишат в чата. Live runtime ключът остава `rk_live_`; права не се разширяват. Изпълнение на SQL само през `scripts/production-migrate.ps1` (`printingbg.allow_production='yes'` само за тази сесия).

## 1. Модел expand → deploy → contract (решение на P1)
| Стъпка | Файл | Тип | Стар сайт (`main`) | Нов сайт |
|---|---|---|---|---|
| 0 | `005i-02-protect-featured.sql` | затяга 1 тригер | работи | работи |
| 1 | `005j-00 … 005j-07` | EXPAND: нови таблици/функции/изгледи, без отнети права | **работи** | работи |
| 2 | dark deployment → promote | код | — | работи |
| 3 | `005j-08-contract-shops-columns.sql` | CONTRACT: отнема четене на частни колони и `owner_id` | **НЕ работи** (5 страници 500/307 в Sandbox) | работи |
`005j-01` вече **не отнема права**, `005j-02` само пренаписва политики със същия смисъл; отнемането е изцяло в `005j-08`. Стъпка 3 се изпълнява **само след като** старата версия вече не се сервира (няма алиас/deployment към нея). Проверено в Sandbox: стар сайт срещу baseline, expand и след rollback = 0 грешки; срещу финалната схема = грешки (затова стъпка 3 е последна).

## 2. Предусловия
1. Backup + PITR (т. 3). 2. Пробно изпълнение на цялата верига на **копие/Sandbox** с `scripts/sandbox-migration-chain.mjs` (`apply forward`, `fingerprint`, `compare`) и `scripts/sandbox-compat-check.mjs` за стар и нов build. 3. Webhook тест (т. 7) подготвен. 4. Юридически/счетоводни отговори **не** блокират миграциите (всички правила са `DISABLED`), блокират активирането (т. 6).

## 3. Подготовка ⛔ (само четене и backup)
`scripts/production-launch-readonly.ps1 -Mode preflight` и `scripts/production-readonly-preflight.mjs`; backup (`-Mode backup`, шифрована папка извън репото) + потвърден Supabase backup/PITR; броячи на `shops/listings/orders/profiles/conversations/messages` (отпечатък преди/след); снимка на grants на `shops`; списък на текущите policies на `listings/shops/orders`.

## 4. Последователност (всяка ⛔, в отделна транзакция; спира при първа грешка)
1. `005i-02-protect-featured.sql` → тест: собственик не може да вдигне `is_featured` (403), админ може.
2. `005j-00`, `005j-01`, `005j-02`, `005j-03`, `005j-04`, `005j-05`, `005j-06`, `005j-07` (в този ред). След всяка: повторно изпълнение идемпотентно; броячите на основните таблици непроменени; `legal_rules` с `enabled=false`; нови таблици без grants за `anon/authenticated`; на `005j-02` — „0 policies четат shops.owner_id“.
3. **Dark deployment ⛔:** Vercel auto-deploy остава изключен; Production deployment **без promote** (както 004c19); нови `PRINTINGBG_*` ключове не се задават. Smoke върху dark URL: каталог, обява, магазин, вход, табло, `/admin`.
4. **Promote ⛔** на dark deployment-а (миграциите от стъпка 2 вече са там, старата версия продължава да работи до promote).
5. Наблюдение 24 ч. (логове, `financial-health`, грешки 5xx). Старият deployment остава достъпен за бърз rollback на код.
6. **Retire старата версия** (премахни алиаси/Preview към `main` build) → чак тогава **`005j-08-contract-shops-columns.sql` ⛔** + REST проверка (`scripts/sandbox-rest-access-check.mjs` адаптирана към Production само за четене) и smoke.

## 5. Rollback (тестван в Sandbox, без загуба на данни)
| Какво се е объркало | Действие |
|---|---|
| След стъпка 6 (contract) | `005j-08-rollback.sql` (връща table-level SELECT; без данни) |
| Нов код | Vercel „Promote previous“ — старият код работи при всеки етап (expand) |
| Схема 00…07 | 1) пусни предишния код; 2) `005j-08-rollback.sql`; 3) `005j-rollback.sql`: **премества** всички 31 нови таблици с редовете им в схема `rollback_archive_<час>`, маха изгледи, policies на новите таблици, функции и тригера на `shops`; основните таблици не се променят. Пази неизменяемите guard функции. 4) пази архива за срока на съхранение |
| `005i-02` | `005i-02-rollback.sql` |
| Крайна мярка | възстановяване от backup (губи записи след backup-а) ⛔ |
Sandbox резултат: след rollback 38 основни таблици с **идентично съдържание** (брой + хеш), 31 нови таблици архивирани с всички редове; повторен rollback и повторно „forward“ минават; стар сайт срещу rolled-back схема — 0 грешки.

## 6. Feature flags — контролирано активиране (по една, наблюдение 24 ч., ⛔ на всяка)
Връщане: `update legal_rules set enabled=false …` или премахване на env + redeploy.
1. Само четене: `PRINTINGBG_CONNECT_SYNC`, `PRINTINGBG_FINANCIAL_HEALTH`.
2. `PRINTINGBG_UNSUBSCRIBE_SECRET`; правна поща `PRINTINGBG_LEGAL_MAIL` + `PRINTINGBG_ENABLE_LEGAL_EMAIL` (първо `PRINTINGBG_EMAIL_ALLOWLIST`).
3. Декларации/значки/GPSR: `require_seller_declaration`, `show_seller_badge`, `gpsr_listing_fields`, `seller_type_form` — **след Ю3/Ю5**.
4. `commission_ledger` → `commission_invoicing` + `PRINTINGBG_COMMISSION_INVOICING` — **след С1–С3**; първо без издаване (dry-run период).
5. `card_requires_confirmed_seller` — **след Ю3/Ю4**; преди това `connect-migration-check report`.
6. `PRINTINGBG_RETENTION_CLEANUP` — **след Ю6**, първо dry-run.
7. `dac7_reporting` — само след Ю2.
8. Live карти/абонаменти: `PRINTINGBG_ENABLE_LIVE_*`, `PRINTINGBG_LIVE_PILOT_SHOPS` — отделно решение на собственика.

## 7. Webhook endpoints (действителни) и ЗАДЪЛЖИТЕЛЕН директен delivery тест ⛔
| Среда | Endpoint | Събития | Секрет (env) |
|---|---|---|---|
| **Live** | `/api/stripe/live/platform` (snapshot, `@self`) | платформени: checkout, subscription, invoice, … | live platform secret |
| **Live** | `/api/stripe/live/connected` (snapshot, `@accounts`) | Connect: charge, refund, dispute, application_fee, checkout | live connect secret |
| **Live** | `/api/stripe/live/accounts` (**thin**, `@self`) | `v2.core.account*` | live thin secret |
| Sandbox | `/api/stripe/webhook`, `/api/stripe/connect/webhook`, `/api/stripe/connect/thin-webhook` | същите | `PRINTINGBG_SANDBOX_{WEBHOOK,CONNECT_WEBHOOK,THIN_WEBHOOK}_SECRET` |
Допълнително: старият `/api/stripe/webhook` в Live връща **410**, Sandbox пътищата в Live — **404** (проверено в 004c19). Трите секрета трябва да са **различни** (приложението отказва равни).
**Тест (Sandbox, преди всяка Live активация, свързана с плащания):** `scripts/sandbox-webhook-delivery-test.mjs` с официалното безплатно Stripe CLI (`stripe listen/trigger`): 3 рунда (platform, connect, thin), всеки доставен от Stripe с реален подпис → 2xx; променено тяло → 400. **Sandbox тестът е изпълнен (PASS, 3/3 рунда; CLI v1.56.4 със сверена контролна сума — виж D37.6).** При повторение: `stripe.exe` в PATH и `STRIPE_API_KEY` само в средата. **Live:** еднократно „Send test event“ от таблото на Stripe към трите destination-а (без движение на пари) → 2xx, запис в `billing_events`, повторна доставка идемпотентна. Резултатите се записват в единния доклад; без тях = NO-GO.

## 8. Cron-ове (Vercel; всички по подразбиране изключени → 404 без ключа)
`expire-plans` 06:00 · `paid-order-email` */5 · `billing-lifecycle?task=notify|reconcile|limits` */15 · `financial-health` 05:23 · `commission-invoices` 06:41 · `legal-mail` */15 · `retention` вс 03:27 · `connect-sync` 04:53. Включването им следва т. 6.

## 9. Проверки след активиране, спиране, GO/NO-GO
Проверки: `financial-health`, опашката `legal_mail_outbox` без натрупване, 5xx в логовете, одит записи за промяна на правилата. **Kill switch:** правило `enabled=false` / премахване на env + redeploy; `PRINTINGBG_ENABLE_LIVE_CONNECT=false`. **GO:** backup+PITR потвърдени; пробно изпълнение на копие минава; стар/нов сайт проверени срещу expand и final; rollback тестван; webhook тест записан; писмено одобрение за всяка ⛔. **NO-GO:** различие в броячите, грешка в миграция, неизпълнен webhook тест, непотвърден правен въпрос за включваната функция.
