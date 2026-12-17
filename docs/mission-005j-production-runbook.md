# Production runbook: миграции 005j-00…07 и контролирано активиране

**Статус: ПЛАН. Нищо от него не е изпълнявано срещу Production.** Всяка стъпка с ⛔ иска отделно писмено одобрение на собственика. Собственикът влиза в таблата и въвежда 2FA; никой пароли/ключове не се пишат в чата. Live runtime ключът остава `rk_live_`; права не се разширяват (без Refunds/Transfers/Payouts).

## 0. Предусловия (блокират старта)
1. Юридически/счетоводни отговори **не** блокират миграциите (всички правила са `DISABLED`), но блокират активирането (т. 8).
2. **P1 (отворено, препоръчано):** 005j-01 едновременно създава `shops_public`/`my_shop` (нужни на новия код) и **отнема `select` върху `shops`** от `anon/authenticated`; 005j-02 отнема `owner_id`. Старият код (`main`) не използва `shops_public`/`my_shop` (0 препратки срещу 39 в новия) и чете `shops` на много места (79 срещу 57), затова **старият сайт може да се счупи след 005j-01/02**. Решение преди старта: (а) разделяне на 005j-01 на „01a добавящо“ (изгледи, политики, GPSR) и „01b отнемане“, или (б) 01+02 само в прозореца на превключване (т. 5). Съвместимостта със стария код **не е тествана автоматично** (REST проверката `scripts/sandbox-rest-access-check.mjs` е срещу новия код) — да се провери с build от `main` срещу Sandbox със същите миграции.
3. Липсват rollback скриптове за 00–06 (има за 07, 005i, 005h…): възстановяването е „флагове изключени + backup“, а за 01/02 — възстановяване на grants от снимката в т. 2.4.
4. Direct Stripe webhook delivery тест (т. 7) е подготвен и **задължителен**.

## 1. Съвместимост стара ↔ нова версия
| Миграция | Характер | Старият сайт работи? | Новият без нея? |
|---|---|---|---|
| 00 foundation (правила, декларации, `seller_profiles`, одит) | само добавя | да | не |
| 01 public-access | добавя изгледи/политики **и отнема grants** | **риск (P1)** | не |
| 02 owner-id-protection | пренаписва политики, отнема `owner_id` | **риск (P1)** | не |
| 03 ledger, 04 invoicing, 05 phase4, 06 privacy, 07 connect | нови таблици/функции/колони; без достъп за браузърни роли | да | функциите, които ги викат, са зад изключени ключове |
Всички нови env ключове по подразбиране **липсват = изключено**. Новият код чете `legal_rules` при грешка = изключено.

## 2. Подготовка ⛔ (само четене и backup)
1. `scripts/production-launch-readonly.ps1 -Mode preflight` + `scripts/production-readonly-preflight.mjs` — схема, политики, 2 Connect акаунта, брой редове.
2. Backup: `production-launch-readonly.ps1 -Mode backup` (шифрована папка извън репото) + проверка на Supabase PITR/backup в таблото. Запиши час и размер.
3. `node scripts/connect-migration-check.mjs report` и `snapshot` (за Production: отделно одобрение; скриптът в момента отказва Production и е за Sandbox — за Production се ползва `preflight-readonly.sql` с броячи).
4. Снимка на grants: `select * from information_schema.role_table_grants where table_name in ('shops','listings','orders')` и `column_privileges` за `shops` → файл (база за rollback на 01/02).
5. Пробно изпълнение на пълната верига върху **копие/Sandbox от backup** (`apply` 00→07, после тестове `npm test` целеви, REST проверка 127/127).

## 3. Dark deployment (без публичен трафик) ⛔
1. Vercel auto-deploy остава изключен. Създай Production **deployment без promote** (както 004c19) с новия код; всички `PRINTINGBG_*` ключове за нови функции — **не се задават**.
2. Преди миграциите новият код трябва да работи със старата схема за публичните страници? **Не** (изисква `shops_public`/`my_shop`): затова deployment-ът се тества само след 00 и 01a (или в Sandbox).

## 4. Миграции ⛔ (всяка в отделна транзакция; спира при първа грешка)
Приложение през `scripts/production-migrate.ps1` с `printingbg.allow_production='yes'` **само за тази сесия**. Ред:
1. `005j-00` → проверка: 6 правила `enabled=false`, без промяна в `shops/listings/orders` (броячи преди/след).
2. `005j-03`, `005j-04`, `005j-05`, `005j-06`, `005j-07` (само добавящи) → за всеки: идемпотентно повторно изпълнение; проверка „нови таблици без grants за anon/authenticated“; 07: backfill на `stripe_state` (2 акаунта).
3. `005j-01` (или 01a) → `shops_public`, `my_shop` съществуват; публичният каталог от dark deployment работи.
4. `005j-01b` + `005j-02` — **само в прозореца на превключване** (т. 5).
След всяка: `preflight-readonly.sql`, броячи на `shops/listings/orders/profiles` (трябва да са равни), одит записи.

## 5. Превключване (promote) ⛔
1. Прозорец с ниско натоварване; мониторинг на логовете.
2. Приложи `01b` + `02` → веднага promote на dark deployment-а (минути между двете = риск за стария код).
3. Smoke: начална, каталог, обява, магазин, вход, поръчка с наложен платеж (тест акаунт), табло на производителя, `/admin`, `/api/stripe/webhook` връща 400 без подпис (не 404/500).
4. Rollback на код: Vercel „Promote previous“ (старият deployment остава жив). Rollback на схема: 07 → `005j-07-rollback.sql`; 01/02 → върни grants от снимката в т. 2.4 (старите политики остават функционално същите по дизайн); останалото е добавящо и се оставя (изключено). Пълно възстановяване от backup — крайна мярка, ⛔ с одобрение, губи записи след backup-а.

## 6. Feature flags — контролирано активиране (по една, с наблюдение 24 ч., ⛔ на всяка)
Редът е от най-нисък към най-висок риск; всяка се връща чрез изключване на реда `legal_rules.enabled=false` или липсващ env.
1. Cron ключове за четене: `PRINTINGBG_CONNECT_SYNC`, `PRINTINGBG_FINANCIAL_HEALTH` (само четене).
2. `PRINTINGBG_UNSUBSCRIBE_SECRET`, `PRINTINGBG_LEGAL_MAIL` + `PRINTINGBG_ENABLE_LEGAL_EMAIL` (първо с `PRINTINGBG_EMAIL_ALLOWLIST`).
3. Правила за декларации/значки/GPSR (`require_seller_declaration`, `show_seller_badge`, `gpsr_listing_fields`, `seller_type_form`) — **след Ю3/Ю5**.
4. `commission_ledger` → `commission_invoicing` + `PRINTINGBG_COMMISSION_INVOICING` — **след С1–С3**; първо dry-run период.
5. `card_requires_confirmed_seller` — **след Ю3/Ю4**; преди включване `connect-migration-check report` да покаже колко магазина ще бъдат блокирани (сега 0 допустими).
6. `PRINTINGBG_RETENTION_CLEANUP` — последно, **след Ю6**; първо `dry_run`.
7. `dac7_reporting` — само след Ю2 (вж. D36.1).
8. Live картови плащания/абонаменти — съществуващите ключове `PRINTINGBG_ENABLE_LIVE_*`, пилотен списък `PRINTINGBG_LIVE_PILOT_SHOPS`; само с отделно решение на собственика.

## 7. Директен Stripe webhook delivery тест (ЗАДЪЛЖИТЕЛЕН преди т. 6.8 и преди всяко активиране, свързано с плащания) ⛔
Stripe CLI не е инсталиран (инсталация = сваляне, иска одобрение); локалните проверки подписват реални Sandbox събития сами и **не заместват** този тест.
1. В Stripe (Live) endpoint-ите `/api/stripe/webhook`, `/api/stripe/connect/webhook`, `/api/stripe/connect/thin-webhook` са създадени от собственика; секретите са във Vercel (никога в чата).
2. Изпрати **тестово събитие от таблото на Stripe** към всеки endpoint (Live без движение на пари) и провери: 2xx, запис в `billing_events`, повторна доставка → идемпотентно, грешен подпис → 400.
3. Запиши резултат, час, event id в единния доклад. Без този запис → NO-GO.

## 8. Проверки след активиране и спиране
- След всяка стъпка: `financial-health` (броячи/възраст), `legal_mail_outbox` без натрупване, grep на логовете за грешки, одит записи за промяна на правилата.
- **Спиране (kill switch):** `update legal_rules set enabled=false …` или премахване на env ключа + redeploy; Live Connect: `PRINTINGBG_ENABLE_LIVE_CONNECT=false`.
- Закъснели финансови събития остават обработваеми при всяка стъпка (вж. D36.4).

## 9. Критерии GO / NO-GO
GO: backup + PITR потвърдени; пробно изпълнение на копие минава; P1 решен и стар код тестван; webhook тест записан; собственикът одобрил писмено всяка ⛔ стъпка. NO-GO: каквото и да е различие в броячите, грешка в миграция, липсващ rollback за стъпката, непотвърден правен въпрос за включваната функция.
