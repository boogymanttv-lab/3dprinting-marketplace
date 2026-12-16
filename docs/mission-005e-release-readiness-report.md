# Mission 005E — Release Candidate Preparation и финални предусловия

**Дата:** 2026-12-16 · **Branch:** `redesign/mission-005a-premium-minimal` · **Production не е променян.**
Само четене в Production (SQL SELECT, read-only `pg_dump`, `vercel env ls/pull` за имена, публични HTTP GET). Няма Production SQL, записи, push, merge, deployment или promotion; нямаше реални плащания и допълнителни разходи. Всички `PRINTINGBG_ENABLE_LIVE_*` флагове остават `false`.

| | |
|---|---|
| **Окончателен статус** | **УСЛОВНО GO** за контролирано публикуване. Технически блокери: 0. Публикуване — само след отделно изрично одобрение на собственика (секция 11). |
| Какво е изпълнено в този кръг | Свежо криптирано резервно копие ✔ · legacy противоречие изяснено и legacy Stripe интеграцията премахната от кода ✔ · блогът е само чернови ✔ · rollback е неразрушителен и не връща правата върху `categories` ✔ · `005e-09` е подготвен за отделно прилагане ✔ · HEAD и 9-те SQL файла потвърдени ✔ |
| Публикувано ли е нещо? | **Не.** |

---

## 1. Git и работно дърво (потвърдено)

| | |
|---|---|
| Код HEAD | **`5a62f2f`** `feat(005E): remove the old Stripe account integration, draft-only blog seed, non-destructive rollback` |
| Преди него | `b08f0b4` (първи 005E отчет и SQL), `5db3dfb` (005D) |
| Production код | `origin/main` = `5dc68e7` (004C.20) — предшественик на HEAD → fast-forward е възможен; HEAD е **68 commits** пред `origin/main`, 0 назад |
| Работно дърво | чисто (след commit-а на този отчет); нищо не е push-нато |
| Билд | Sandbox production build след промените: **успешен** |

`supabase/migrations/` е в `.gitignore` (частна основа; само `017` е force-add-нат), затова версионираният артефакт за Production са `supabase/production/005e-*.sql` — всеки носи тялото на миграцията дословно. Резервното копие е направено при предишния commit (`b08f0b4`); промените след него са само код и SQL файлове, не данни.

## 2. Резюме на проверките

| Област | Резултат |
|---|---|
| Резервно копие на Production | **PASS** — секция 2а |
| Legacy вебхук ↔ 410 | **Изяснено**; legacy интеграцията **премахната** — секция 5 |
| Блог миграция | **PASS** — шестте статии са неопубликувани чернови; таблица и админ работят (9/9) — секция 3.5 |
| Миграции 016–023 срещу реалната схема | **PASS**, 9/9 файла в dry run; 1 твърдо изискване за ред (021 преди кода) |
| Rollback | **PASS** — неразрушителен; не връща анонимния запис в `categories` — секция 10 |
| `categories` | Реален проблем в Production; `005e-09` е готов за отделно прилагане, тест 8/8 — секция 4 |
| Кредитни функции през Supabase | **PASS**, 12/12 |
| Реклами | **PASS** — 0 кампании при първо публикуване |
| Sandbox/Production изолация, флагове, тайни в diff | **PASS** |

### 2а. Резервно копие (004C.19 процедурата: `production-launch-readonly.ps1 -Mode backup`)

Изпълнено без нов VM и без recovery процедури: read-only транзакция, `pg_dump` 18.7 с exported snapshot, TLS verify-full с официалния Supabase CA, в нова директория, криптирана с EFS.

| Проверка | Резултат |
|---|---|
| Папка | `D:\printingbg-recovery\backups\pre-005e-20261216-085954` — EFS (`Encrypted`), само текущият потребител; три файла: `database.dump`, `database-manifest.json`, `storage-snapshot.json`, всички `Encrypted` |
| Идентичност | проект `gyzjiwuaczfjrkztwjzm`, PostgreSQL 17.6, транзакцията `read_only=on`, няма Sandbox маркер |
| Размер | `database.dump` = 2 217 962 bytes |
| **SHA-256** | `fef85ecfed36bab889a3d42a0db3ffb004e82463b9cdc613891c9e38111c743d` — **независимо преизчислен и съвпада** с манифеста |
| **TOC** | 1 076 записа (преди release-а 004C.19: 960); всички критични таблици присъстват с данни: auth users, profiles, shops, listings, orders, order_items, messages, credit_transactions, credit_balances, requests, request_offers, conversations, categories, storage objects/buckets; 46 политики, 262 функции, 45 тригера |
| **Пълно декодиране** | `pg_restore -f -` върху целия архив: код 0, 0 грешки, ≈15,9 млн. SQL знака, 74 `COPY` блока. Съдържанието не е записвано никъде (поточно, без данни на диска) |
| Не е направено | реален restore (приет риск от 004C.4); Storage файловете не са изтегляни наново (запазена е само metadata снимка: 317 обекта; последното пълно копие на файловете е от 004C.19, 316 обекта) — миграциите не променят съществуващи обекти |

**Базови агрегати за сравнение (след release-а трябва да са идентични освен посочените промени):**

| | |
|---|---|
| Auth потребители / профили | 72 / 72 |
| Магазини / обяви (активни) | 30 / 73 (55) |
| Поръчки (new / shipped / completed / cancelled) | 22 (4 / 1 / 13 / 4) · order_items 24 |
| Заявки / оферти / разговори / съобщения | 1 / 1 / 4 / 0 |
| Категории | 41 |
| Кредитни транзакции / баланси / сума на баланса / service_orders | 2 / 1 / 1 / 1 |
| `billing_checkouts` / `billing_events` / магазини с платен Live план | 0 / 0 / 0 |
| Общо наличност (обяви) | 367 |
| Storage обекти / buckets | 317 / 2 |
| Очаквана разлика след SQL | `requests.offer_count` 0 → 1 на 1 ред; нови таблици `blog_posts` (6 чернови), `order_status_notifications` (0), `ad_campaigns` (0), `ad_daily_stats` (0); bucket `ad-images`; колони `shops.verified_at/top_at` (null) |

## 3. Миграции — анализ срещу реалната Production схема (read-only)

Production: PostgreSQL 17.6, база 32 MB. Най-големите таблици: shops 30, listings 73, orders 22, profiles 72, conversations 4, messages 0, requests 1, request_offers 1.

### 3.1 Ред и зависимости

Изпълнява се **по номер, един файл наведнъж**, всеки в собствена транзакция (`ON_ERROR_STOP`, `lock_timeout=5s`, `statement_timeout=2min`, проверка на проект, предварителни и крайни проверки):

| № | Файл | Миграция | Нова в Production | Зависи от |
|---|---|---|---|---|
| 01 | `005e-01-blog.sql` | 016 блог | таблица `blog_posts` + 6 начални статии **като чернови** | — |
| 02 | `005e-02-offer-count-security-definer.sql` | 017 брояч оферти | trigger `on_offer_changed` (заменя `on_offer_created`) | съществуваща `increment_request_offer_count()` |
| 03 | `005e-03-protect-listing-moderation.sql` | 018 модерация | trigger `guard_listing_moderation` | колони `moderation_*` (налични) |
| 04 | `005e-04-conversation-unread-counters.sql` | 019 непрочетени | trigger `on_message_created_unread` | `conversations.buyer_unread/seller_unread` (налични) |
| 05 | `005e-05-order-status-notifications.sql` | 020 известия за статус | таблица `order_status_notifications` + trigger | enum `order_status` (налично) |
| 06 | `005e-06-shop-trust-badges.sql` | 021 значки | `shops.verified_at`, `shops.top_at` + trigger | — |
| 07 | `005e-07-own-ads.sql` | 022 реклами | `ad_campaigns`, `ad_daily_stats`, `record_ad_event`, bucket `ad-images` | — |
| 08 | `005e-08-protect-conversation-counters.sql` | 023 защита на броячи | trigger `protect_conversation_counters` | **след 04** |
| 09 | `005e-09-categories-rls.sql` | (нова, 005E) | RLS върху `categories` | — |

**Твърдо изискване:** `005e-06` (021) трябва да е приложена **преди** новият код. Новият код избира `shops.verified_at/top_at`; без колоните заявките за магазини и обяви връщат грешка. Всички 9 файла се прилагат **преди** deployment-а; старият код работи нормално върху новата схема (секция 3.4), така че няма прозорец на несъвместимост.

### 3.2 Права и RLS

Production има различни default privileges от Sandbox: новите таблици в `public` получават `arwdDxtm` за `anon`, `authenticated` и `service_role`. Затова:
- `016` — **добавено в 005E:** `revoke all … from anon, authenticated; grant select … to anon, authenticated; grant … to service_role`. Преди това само RLS пазеше таблицата от запис.
- `018`, `023` — **добавено в 005E:** `revoke all on function … from public, anon, authenticated` за trigger функциите (сега са като `guard_listing_entitlements`).
- `020`, `022` — вече имаха изрични `revoke`/минимални `grant`; `record_ad_event` е `EXECUTE` само за `service_role`.
- `017`, `019` — SECURITY DEFINER trigger функции; проверено, че `anon`/`authenticated` нямат `EXECUTE` (крайна проверка във файловете).
- `021` — коментарът вече не твърди, че Stripe Connect дава „Verified“; значката се дава само от администрацията.

### 3.3 Заключвания и данни

| | |
|---|---|
| Таблични заключвания | Всички таблици са < 500 kB. `ADD COLUMN` без default е само метаданни. `CREATE TRIGGER` взема `SHARE ROW EXCLUSIVE`, `DROP TRIGGER` — миг `ACCESS EXCLUSIVE`. Измерено в Sandbox (мирна база): 62–276 ms на файл. |
| Защита | `lock_timeout=5s` във файловете: при заетост файлът пада чисто, без частичен ефект — повторете. Прилагайте в тих час. |
| Съществуващи данни | Нищо не се изтрива/променя, освен: `017` поправя `requests.offer_count` на **точно 1 ред** (0 → 1, реално 1 оферта). Флагнатата неактивна обява остава флагната. Потребители, магазини, обяви, поръчки, финанси, права — непроменени. |
| Dry run | Всички 9 файла + rollback изпълнени в **rolled-back** Sandbox транзакция, след пресъздаване на Production състоянието (без campaigns/значки, стар `on_offer_created`): 9/9 OK заедно с крайните проверки. Файловете са валидни и идемпотентни. |

### 3.4 Съвместимост със стария (текущия Production) код

| Миграция | Стар код върху нова схема |
|---|---|
| 016 | **Поправя** Production: `main` вече чете `blog_posts` (admin/blog, sitemap), а таблицата липсва. |
| 017 | Старият код вмъква оферти → новият trigger поддържа броя. OK. |
| 018 | Блокира само промяна на `moderation_*` от `authenticated`; старият код не пише тях. OK. |
| 019/023 | Старият код само чете/нулира броячите. OK. |
| 020 | Trigger в базата; не зависи от кода. OK. |
| 021 | Нови колони и trigger; старият код не ги пише. OK. |
| 022 | Нови таблици; старият код не ги ползва. OK. |

### 3.5 Блог (`005e-01`) — само чернови

Шестте начални статии се вмъкват с `is_published = false`; публичният блог и `sitemap.xml` филтрират по `is_published = true`, затова **нищо не става публично и не влиза в индекса**, докато собственикът не ги прегледа и публикува от `/admin/blog`. Крайната проверка във файла прекъсва миграцията, ако след нея има публикувана статия.

Тест `test/005e-blog-sandbox.mjs` (Sandbox, rolled-back транзакция върху наново създадена `blog_posts`, т.е. като в Production): **9/9** — 6 статии, 0 публикувани; `anon` не вижда чернови, не може да вмъква/публикува; `authenticated` не може да трие; администраторът (service role — така работят `/admin/blog` и `/api/admin/blog`) създава, редактира, публикува и трие; `anon` вижда точно публикуваната. Таблицата остава със същите права и RLS (`select` публично само за публикувани). Проверено и в кода: `src/lib/blog.ts` и `sitemap.ts` четат само публикувани.

## 4. Нова находка — `categories` без RLS (Production)

Read-only заявка: `public.categories` има **RLS изключен**, а `anon` има `INSERT/UPDATE/DELETE`. Всеки с публичния anon ключ (той е във всеки браузър) може да редактира/изтрие 41-те категории, от които зависи каталогът. Политиката за четене вече съществува; приложението **не пише** в `categories` през API роли (проверено в кода). Поправка: `005e-09-categories-rls.sql` — `ENABLE ROW LEVEL SECURITY` + `REVOKE insert, update, delete, truncate FROM anon, authenticated`; четенето остава. Всички останали таблици в `public` имат RLS. **Препоръка: приложи в същия прозорец или по-рано — файлът е независим от release-а.** Не е блокер за кода, но е реален риск, независим от release-а; не е отваряна/тествана за злоупотреба в Production.


### Контролирано прилагане на `005e-09` (отделно, при необходимост)

Не зависи от останалите файлове и от новия код: приложението не пише в `categories` през API роли, затова е съвместим и със сегашния Production код; прилага се по всяко време (дори преди release-а). Само след отделно одобрение:

1. Read-only проверка преди: `relrowsecurity=false`, `anon` има INSERT/UPDATE/DELETE, 41 реда, политика „Categories are viewable by everyone“ (`polcmd='r'`).
2. `node scripts/production-migrate.mjs supabase/production/005e-09-categories-rls.sql <config> <ca>` (проект и `billing_sandbox` guard, `lock_timeout=5s`; файлът включва крайна проверка и прекъсва при грешка). Заключването е миг.
3. Read-only проверка след: RLS включен; `anon` без INSERT/UPDATE/DELETE/TRUNCATE; SELECT остава; 41 реда; `GET /` и `/listings` връщат 200 с категориите.
4. Откат: **няма** — умишлено. Ако някога се налага писане в `categories`, то е през service role (админ инструмент), не чрез връщане на правото на анонимните.

Тест `test/005e-categories-sandbox.mjs` (**8/8**, Production състоянието е пресъздадено в rolled-back транзакция): преди — `anon` може да пише; след — `anon`/`authenticated` четат и не могат да вмъкват/променят/трият, service role пише.
## 5. Кредитна система и legacy Stripe инфраструктура

### 5.1 Противоречието и отговорът

**Установено (код + реален Production отговор):** в `STRIPE_MODE=live` пътят `/api/stripe/webhook` връщаше **410 преди да прочете събитието** (`legacySignatureOnly` — без проверка на подпис). `legacyWebhook`/`add_credits` се изпълняваха само при `STRIPE_MODE=legacy`, а Production е `live`. Тоест „запазената legacy webhook логика“ в Production **никога не се е изпълнявала** — формулировката в 005D и в първия вариант на този отчет беше невярна и е поправена (бележки в 005D отчета и в коментарите на маршрутите). Реален Production отговор сега: `POST /api/stripe/webhook` → **410**.

**Можеха ли старите кредитни Checkout операции да бъдат завършени и обработени?**
- *Създаване:* от dark deployment-а (004C.19) — не; legacy пътят изискваше `PRINTINGBG_LEGACY_STRIPE_ACCOUNT`, който **не е зададен** във Vercel (→ 503).
- *Обработка:* не — 410 във всеки случай. Платена, но необработена сесия би останала некредитирана.
- *Данни:* `credit_transactions` със Stripe сесия = 0; `billing_checkouts` = 0; `billing_events` = 0; единственият баланс е 1 кредит.
- **Собственикът потвърди след ръчна проверка на Stripe Dashboard, че в Maistorix няма Checkout сесии, продажби, плащания, абонаменти или неуредени финансови операции. Въпросът е затворен.**

### 5.2 Премахване на legacy интеграцията (направено в кода, commit `5a62f2f`)

3DPrintingBG има **един** Stripe акаунт — новият 3DPrintingBG.

| Премахнато | |
|---|---|
| `lib/billing/legacy.ts`, `legacy-actions.ts`, `legacy-webhook.ts`, `legacy-settings.ts`, `legacy-analytics.ts` | изтрити (−426 реда) |
| `STRIPE_MODE=legacy` | вече не съществува (`next.config.ts`, webhook, analytics, portal) |
| Legacy клонове в `checkout`, `order-checkout`, `portal`, `connect/onboard`, `connect/dashboard` | премахнати; всеки маршрут ползва само новия път |
| Кредитно кредитиране (`add_credits` от кода) | **0 извиквания в `src`** (тестът го гарантира) |
| Checkout за кредити (`credits_topup` в `checkout.ts`, `webhook.ts`, analytics) | премахнат; такъв binding вече връща 404 |
| `legacy-continuity` тест | изтрит (тестваше изтритото); `admin-roles`, `analytics`, `billing`, `004c15` — приведени към новото състояние |

**Запазено:** историческите записи (2 кредитни транзакции, 1 баланс, 1 `service_orders`, колоните `shops.stripe_customer_id/stripe_subscription_id/stripe_connect_account_id`), самите функции `add_credits`/`spend_credits` в базата (недостъпни за `anon`/`authenticated`), 410 на `/api/stripe/webhook` в Live (старият URL остава „gone“, за да спре Stripe повторенията), и защитните проверки, които **отхвърлят** старата платформа като Live акаунт (`policy.ts`, build guard, SQL guards) — те не са legacy логика, а предпазна мрежа.

**Платежни флагове:** непроменени; всички остават `false`, `livePilotAllows` връща `false` → картови поръчки, абонаменти и Connect в Production връщат 403.

### 5.3 Какво остава за контролирания Production Launch (подготвено, НЕ изпълнено)

| Стъпка | Кой | Кога |
|---|---|---|
| Премахване на `STRIPE_SECRET_KEY` и `STRIPE_WEBHOOK_SECRET` (Production и Preview) — `vercel env rm STRIPE_SECRET_KEY production` / `preview`, същото за `STRIPE_WEBHOOK_SECRET`. Новият код не чете тези променливи; нито една не е нужна на Live пътя. (`PRINTINGBG_LEGACY_STRIPE_ACCOUNT` вече не е във Vercel.) | оператор, с одобрение | **след** promotion и smoke; не преди (старият deployment пази своя snapshot, така че rollback не зависи от тях) |
| Деактивиране на webhook destination `inspiring-brilliance` в Maistorix, който сочи **само** към `…/api/stripe/webhook` на 3DPrintingBG: в Dashboard на Maistorix → Developers → Webhooks → този destination → *Disable* (не *Delete*, докато не мине период на наблюдение) | **собственикът** (не съм докосвал Stripe) | след promotion; без други промени в Maistorix |
| Незадължително: премахване на отдавна неизползваната `PRINTINGBG_ENABLE_LIVE_CREDITS` (стойност `false`) | оператор | по желание |
| Други проекти, ключове и настройки в Maistorix | — | **не се засягат** |

### 5.4 Защита на кредитните обекти (непроменена)

`add_credits`/`spend_credits`: `EXECUTE` само за `postgres` и `service_role` (`anon`/`authenticated` = false); кредитните таблици с RLS и само SELECT политики; поведенчески тест `test/005e-credit-security-sandbox.mjs` — **12/12**. Опционално втвърдяване (не е в release-а): `REVOKE INSERT, UPDATE, DELETE, TRUNCATE` върху `credit_*`/`service_*` за `anon`/`authenticated` — RLS е единствената бариера днес.

## 6. Реклами

| Проверка | Резултат |
|---|---|
| Инфраструктура | Запазена (таблици, `record_ad_event`, bucket, админ екрани, `AdSlot`/`HomeAdFrame`). |
| Кампании при първо публикуване | **0.** `022` не вмъква кампании; крайната проверка във файла **изисква `count(*)=0`** и прекъсва, ако има. Sandbox реклами („SANDBOX ТЕСТ“, 2 бр.) и тестови изображения **не се пренасят** — те са само в Sandbox, а bucket-ът в Production се създава празен. |
| Липсващ Production bucket | Кодът има `try/catch` и при липса на кампании не показва нищо. |
| Консент „отказано“ в реален браузър | **Не може да бъде изпълнено** — и това е умишлено. `sandbox-db.ts` отхвърля Sandbox конфигурация, ако `NEXT_PUBLIC_GA4_STREAM_VERIFIED='true'`; без включена аналитика банерът за съгласие не се показва. Не го заобиколих, нито пращах данни към Production GA4. Покритие: модулният тест на решението `adMeasurementAllowed` (analytics + consent) и фактът, че при първо публикуване няма кампании → няма какво да се измерва. |
| Smoke тест при първата реална кампания | Преди кампанията: в реален браузър на Production откажи бисквитките → отвори началната страница → в Network няма `record_ad_event`/`/api/ads/event` и няма заявка към `google-analytics`. След „приемам“ → има. |
| Известен компромис | При екрани ≥1560 px и **наличие** на реклама LCP е по-лош (измерено в 005D). При 0 кампании не важи. |

## 7. Безопасност на release-а

| Проверка | Резултат |
|---|---|
| Production env (само имена; стойностите са маскирани от Vercel) | Налични: Supabase (URL, anon, service role), Stripe Live (ключ, акаунт, цени, портал, 3 webhook secret-а), старите `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (вече не се четат от кода; подготвени за премахване, секция 5.3), `RESEND_API_KEY`, GA4 (ID + `STREAM_VERIFIED`), Turnstile, `CRON_SECRET`, `NEXT_PUBLIC_APP_URL`. **Няма нито една `SANDBOX` променлива.** |
| Платежни флагове | `STRIPE_MODE=live`; `PRINTINGBG_ENABLE_LIVE_CONNECT/CARD/SUBSCRIPTIONS/CREDITS` и `…PAID_EMAIL` = **false**; `PRINTINGBG_LIVE_PILOT_SHOPS` липсва. Новият код не променя никой флаг. |
| Sandbox ↔ Production | Публичният бъндъл на www сочи само към Production проекта; `hyhy…` (Sandbox) — **0 срещания**. Кодът в `src` няма Sandbox идентификатори, тестови имейли или пароли. Sandbox пътищата изискват `PRINTINGBG_SANDBOX_*` и локален/staging хост (`sandbox-db.ts`, `policy.ts`). |
| Тестови акаунти в билда | Няма. Тестовите потребители/магазин съществуват само в Sandbox базата; `scripts/sandbox-review-accounts.mjs` е скрипт и не влиза в билда. |
| SEO | `robots.txt` → `Sitemap: https://www.3dprintingbg.com/sitemap.xml`; canonical на началната е `https://www.3dprintingbg.com`; нов `sitemap.ts` добавя `/listings`, `/custom`, `/how-it-works`, `/help`. Production сега: 114 URL. SEO тестове срещу локалния билд: **13/13**. |
| GA4, Resend, Auth, Stripe | Код-промените по тях са минимални: `layout.tsx` (стил), `proxy.ts` (само цветове на страницата за грешка), `email.ts` (1 текст: „отзив“), Stripe — `availability.ts` (чисто, нищо не включва), премахната legacy интеграцията (секция 5.2). Env променливите на интеграциите са налични. |
| Тайни в Git diff | `git diff origin/main...HEAD` (21 540 реда): няма `sk_/rk_live`, `whsec_`, JWT, private key, connection string с парола, Resend ключ. Няма `.env`/`.pem` във version control. Публичен имейл за контакт е в страниците (както в `main`). `example.com` адресите са тестови в скрипта за Sandbox. |
| Лични данни/тайни в този отчет | Няма. |

## 8. Тестове — реални резултати

| Тест | Резултат |
|---|---|
| `tsc --noEmit` | чисто |
| ESLint (`src test tests scripts`) | 0 грешки, 0 предупреждения |
| `node --test tests/*.test.mjs` (след премахване на legacy) | 81 теста: **73 pass, 0 fail, 8 skipped** (SEO, виж долу) |
| `test/004c19-build-guard.ts` (tsx) | 9/9 |
| `test/004c15-functional.ts` (tsx) | 8/8 (вкл. `/api/stripe/webhook` в live → 410) |
| Sandbox production build | успешен |
| `test/005e-blog-sandbox.mjs` | 9/9 |
| `test/005e-categories-sandbox.mjs` | 8/8 |
| `test/005e-credit-security-sandbox.mjs` | 12/12 |
| Dry run `005e-01…09` + `005e-rollback.sql` (Sandbox, rolled-back) | 9/9 OK + rollback OK; след rollback: таблиците `ad_campaigns`, `order_status_notifications`, `blog_posts` са налични, 0 нови тригера, `on_offer_created` възстановен, `categories` остава защитена |
| Резервно копие | SHA-256, TOC, пълно декодиране — PASS (секция 2а) |

**Не са повторени (без причина):** пълният SEO набор (13/13 от първия кръг; промените засягат само платежни маршрути, не рендиране и метаданни), Stripe тестове, Lighthouse, `004c18-runtime-validation.ts`, `005d`/`005c` Sandbox тестове (миграциите 016–023 не са променяни освен 016 — само seed редовете).

### 8 пропуснати теста
Това са SEO тестовете в `tests/seo.test.mjs`, които се пропускат без `SEO_TEST_ORIGIN` (изискват работещ сървър). Минаха 13/13 срещу локалния билд в първия кръг. Не са задължителни преди release; **задължително след promotion** — повторете ги срещу `https://www.3dprintingbg.com` (в 004C.19: 10/10).

## 9. Процедура за публикуване (по контролирания Vercel процес от 004C.19)

**Текущ Production deployment (за rollback):** `3dprinting-marketplace-94n1oa9ll` (`dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G`, 15.12 19:37); предишен: `…-dfro63b89`.

1. **Одобрение.** Изрично от собственика; всяка Production стъпка (SQL, deployment, promotion, push, премахване на променливи) — отделно.
2. **Резервно копие — готово** (секция 2а). Повтаря се само ако SQL започне по-късно от ~24 часа или има съществена активност; по същата процедура.
3. **SQL** — `node scripts/production-migrate.mjs <файл> <config> <ca>` за `005e-01 … 005e-08` по ред, по един; `005e-09` — отделно (секция 4). `production-migrate.ps1` приема само `004c-01/02/03` (`ValidateSet`) — ползвайте `.mjs` директно. При `lock_timeout` — повторете файла. След всички: read-only сравнение с базовите агрегати (секция 2а), `ad_campaigns=0`, 0 публикувани статии, `offer_count` без разминаване.
4. **Dark deployment:** `vercel deploy --prod --skip-domain` от чисто дърво на HEAD. Build guard-ът проверява Live Stripe акаунта; билдът изисква достъпен Stripe API. При грешка текущата версия остава.
5. **Promotion:** `vercel promote <deployment-url>`.
6. **Smoke (без плащания):** `/`, `/listings`, `/stores`, `/plans` („Предстои“ за картови плащания), `/help`, `/blog` (без статии), `/login`, `/register`, `/sitemap.xml`, `/robots.txt` → 200; `/dashboard`, `/dashboard/credits`, `/admin` без вход → 307; `POST /api/credits/topup`, `/purchase` → 410; `/api/stripe/live/*` с невалиден подпис → 400; `/api/stripe/webhook` → 410; `/api/stripe/checkout`, `/order-checkout`, `/portal`, `/connect/*` без вход → 401; `tests/seo.test.mjs` срещу www; браузър: банер за бисквитки, отказ → без GA заявки. **Ръчно от собственика:** OTP вход, поръчка с наложен платеж, известие за статус при купувача, admin вход и `/admin/blog` (6 чернови), имейл през Resend.
7. **Допълнителна проверка:** read-only агрегатите; Vercel логове за 5xx към `shops`/`listings`.
8. **След успешен smoke:** премахване на `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (секция 5.3) и деактивиране на destination-а в Maistorix от собственика.
9. **Push на `main`** (fast-forward, без force) — отделно одобрение; не стартира автоматичен deployment.

## 10. Rollback

**Принцип: rollback на кода не пипа базата.** Миграциите са адитивни и съвместими със стария код (секция 3.4); новосъздадените потребители, магазини, обяви, поръчки, известия, финансови записи и статии остават непроменени.

| Проблем | Действие |
|---|---|
| Грешка в кода след promotion | `vercel promote 3dprinting-marketplace-94n1oa9ll` (мигновено). **Базата не се пипа.** Създадените след release-а данни се запазват и старият код ги чете (поръчките, потребителите, магазините са в непроменени таблици; новите таблици просто не се използват). |
| Един SQL файл е проблемен | `supabase/production/005e-rollback.sql` — **неразрушителен**: само `DROP TRIGGER/FUNCTION` и възстановяване на оригиналния `on_offer_created`. **Няма** `DROP TABLE`/`DELETE`/`TRUNCATE`: `blog_posts`, `order_status_notifications`, `ad_*`, колоните `verified_at/top_at` и bucket-ът `ad-images` остават с данните си. Всеки блок е независим. |
| `categories` | **Никога не се връща към отворен запис.** `005e-09` няма rollback; файлът за rollback умишлено не го докосва и завършва с проверка, че RLS е включен и `anon` няма INSERT. |
| Неочаквана повреда на данни | Restore от `pre-005e-20261216-085954` — само като крайна мярка, след изрично решение: би изтрил всичко, създадено след копието. Реален restore не е тестван (приет риск от 004C.4). |
| Проблем с плащания | Флаговете са `false` — няма Live плащания за връщане. |

Rollback файлът е изпълнен в rolled-back Sandbox транзакция след всичките 9 файла (секция 8).

## 11. Оставащи условия за публикуване

**Блокиращи технически проблеми: няма.**

Изпълнено: свежо резервно копие (SHA-256, TOC, пълно декодиране) · legacy Stripe интеграцията премахната от кода, собственикът потвърди чиста Maistorix ситуация · блог само чернови · rollback неразрушителен · `005e-09` готов · HEAD и SQL файлове потвърдени.

**Остава (всичко изисква отделно изрично одобрение и се изпълнява от оператор/собственик):**
1. **Одобрение на release-а** и изпълнение на секция 9 по ред: SQL 01–08 → `005e-09` (може и по-рано) → dark deployment → promotion → smoke.
2. **Ръчен smoke на собственика:** OTP вход, поръчка с наложен платеж, admin вход + `/admin/blog`, имейл (Resend) — още не е правен.
3. **След smoke:** премахване на `STRIPE_SECRET_KEY`/`STRIPE_WEBHOOK_SECRET` от Vercel и деактивиране на destination-а за 3DPrintingBG в Maistorix (само той).
4. **Преглед и публикуване на шестте статии** от собственика — по желание, след release.
5. SEO тестовете срещу www след promotion.

Приети остатъчни рискове: реален restore не е тестван; Live webhook доставка не е проверима без финансова операция; защитеният deployment URL не се тества отвън (smoke е след promotion); build зависи от достъпността на Stripe API; `wsrv.nl` като външен image proxy (съществуващо); LCP при ≥1560 px е по-лош само когато има реклама (при 0 кампании не важи); Sandbox реклами „SANDBOX ТЕСТ“ и тестови акаунти остават само в Sandbox.

## 12. Окончателен статус

**УСЛОВНО GO.** Кодът и SQL са технически готови, тестовете са зелени, резервното копие е проверено, а legacy Stripe интеграцията е изцяло премахната от кода. Production не е променян. Публикуването започва само след отделно изрично одобрение (секция 11).

*Без секретни ключове, пароли и лични данни.*
