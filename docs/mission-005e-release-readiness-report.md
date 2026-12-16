# Mission 005E — Release Candidate Preparation

**Дата:** 2026-12-16 · **Branch:** `redesign/mission-005a-premium-minimal` · **Production не е пипан.**
Само четене в Production (SQL SELECT, `vercel env ls/pull` за имена, публични HTTP GET). Няма Production SQL, записи, push, merge, deployment, реални плащания и допълнителни разходи.

| | |
|---|---|
| **Окончателен статус** | **УСЛОВНО GO** за контролирано публикуване — техническите блокери са 0. Публикуване само след отделно изрично одобрение и след 4 предусловия (секция 11). |
| Публикувано ли е нещо? | **Не.** Release не е изпълнен. |

---

## 1. Git и работно дърво

| | |
|---|---|
| HEAD в началото на 005E | `5db3dfb` (`docs(005D): fix list numbering`) |
| Production код | `origin/main` = `5dc68e7` (004C.20) — **предшественик на HEAD** → fast-forward е възможен |
| Разлика спрямо `origin/main` | 66 commits напред, 0 назад; 197 файла, +10 482 / −6 498 |
| 005E commit | един локален commit с този отчет, 10 нови Production SQL файла и 1 нов тест; **не е push-нат** |
| Работно дърво след commit | чисто |
| Бележка | В брифа е записан „последен код commit `c6e0fa5`“; реалният код след него е непроменен (`5db3dfb` е само документация), затова разликата няма значение. |

**Важно:** `supabase/migrations/` е в `.gitignore` (частна основа; само `017` е force-add-нат). Затова версионираният артефакт за Production са файловете `supabase/production/005e-*.sql` — всеки съдържа тялото на съответната миграция дословно. Локалните корекции в `016`, `018`, `021`, `023` (секция 3) са пренесени и там.

## 2. Резюме на проверките

| Област | Резултат |
|---|---|
| Миграции 016–023 срещу реалната Production схема | **PASS** — няма конфликт; 1 твърдо изискване за ред (021 преди кода) |
| Опасни кредитни функции през Supabase | **PASS** — недостъпни за `anon`/`authenticated`; тест 12/12 |
| Реклами | **PASS** — инфраструктурата е запазена, миграцията не създава кампании |
| Sandbox/Production изолация | **PASS** |
| Production env (само имена) | **PASS** — всички `PRINTINGBG_ENABLE_LIVE_*` = `false` |
| Тайни в Git diff | **PASS** — няма |
| Нова находка (преди 005E непозната) | **`categories` е без RLS и е пишема от анонимни** — поправка `005e-09` (секция 4) |

## 3. Миграции — анализ срещу реалната Production схема (read-only)

Production: PostgreSQL 17.6, база 32 MB. Най-големите таблици: shops 30, listings 73, orders 22, profiles 72, conversations 4, messages 0, requests 1, request_offers 1.

### 3.1 Ред и зависимости

Изпълнява се **по номер, един файл наведнъж**, всеки в собствена транзакция (`ON_ERROR_STOP`, `lock_timeout=5s`, `statement_timeout=2min`, проверка на проект, предварителни и крайни проверки):

| № | Файл | Миграция | Нова в Production | Зависи от |
|---|---|---|---|---|
| 01 | `005e-01-blog.sql` | 016 блог | таблица `blog_posts` + 6 начални статии | — |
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

**Страничен ефект на 01:** сайтът ще получи 6 публични статии (от seed). Те влизат в `sitemap.xml`; собственикът да ги прегледа преди пускане, ако не ги иска индексирани (изтриване от `/admin/blog` след release).

## 4. Нова находка — `categories` без RLS (Production)

Read-only заявка: `public.categories` има **RLS изключен**, а `anon` има `INSERT/UPDATE/DELETE`. Всеки с публичния anon ключ (той е във всеки браузър) може да редактира/изтрие 41-те категории, от които зависи каталогът. Политиката за четене вече съществува; приложението **не пише** в `categories` през API роли (проверено в кода). Поправка: `005e-09-categories-rls.sql` — `ENABLE ROW LEVEL SECURITY` + `REVOKE insert, update, delete, truncate FROM anon, authenticated`; четенето остава. Всички останали таблици в `public` имат RLS. **Препоръка: приложи в същия прозорец.** Не е блокер за кода, но е реален риск, независим от release-а; не е отваряна/тествана за злоупотреба в Production.

## 5. Кредитна система

| Проверка | Резултат |
|---|---|
| Topup, purchase, grant | Блокирани: `/api/credits/topup` и `/purchase` → **410**; grant маршрутите са изтрити; `/dashboard/credits` пренасочва. |
| `add_credits`, `spend_credits` (Production) | SECURITY DEFINER; `EXECUTE` само за `postgres` и `service_role`. `has_function_privilege`: anon = false, authenticated = false. |
| Таблици `credit_balances`, `credit_transactions`, `service_orders`, `services` | RLS включен; единствените политики са SELECT. **Няма** политика за запис. Таблиците държат широки права по default, но RLS ги отказва. |
| Поведенчески тест като реални роли | `test/005e-credit-security-sandbox.mjs` — **12/12 PASS** (отказани: `add_credits`, `spend_credits`, запис в баланс, insert/update на транзакции, insert на service order). |
| Исторически записи и остатъци | Запазени: 2 кредитни транзакции, 1 `service_orders` (изтекъл промо), 0 Stripe сесии. Нищо не се изтрива. |
| Legacy webhook | **Запазен** (`legacy-webhook.ts` — `credits_topup`), за закъснели платени операции. |

**Опционално втвърдяване (не е в release-а):** `REVOKE INSERT, UPDATE, DELETE, TRUNCATE` върху четирите таблици за `anon`/`authenticated`. Днес RLS е единствената бариера; това добавя втора. Не е сложено, защото не е нужно за безопасността и не е тествано върху Production.

### Отворени Checkout сесии — как да ги провериш (без нови ключове)

Read-only ключът връща **403** за Checkout sessions, затова проверката е ръчна в Stripe Dashboard на **стария (legacy) акаунт**, чийто ключ е в `STRIPE_SECRET_KEY` — не в новия Live акаунт на 3DPrintingBG.

1. Влез в Dashboard на legacy акаунта (Live режим). Менюто се казва различно по версии; търси **Payments** (Плащания) и филтър по дата от последния ден преди release.
2. Търси плащания с позиция „… кредита — 3DPrintingBG“. Незавършените (Incomplete/Unpaid) сесии изтичат автоматично до 24 часа.
3. Във **Developers → Webhooks** (legacy destination към `/api/stripe/webhook`) прегледай доставките на `checkout.session.completed`: неуспешни доставки означават платена, но неотразена операция.

В Production днес `credit_transactions` със Stripe сесия = **0**, `billing_events` = 0, `billing_checkouts` = 0 → няма регистрирани незавършени кредитни операции. Забележка: **до публикуването** Production кодът още позволява topup на влязъл потребител (анонимен POST → 401, не 410). Нова сесия отпада чак след promotion; тази, започната малко преди това, е валидна до 24 ч — legacy webhook-ът я обработва, затова остава.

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
| Production env (само имена; стойностите са маскирани от Vercel) | Налични: Supabase (URL, anon, service role), Stripe Live (ключ, акаунт, цени, портал, 3 webhook secret-а), legacy Stripe (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), `RESEND_API_KEY`, GA4 (ID + `STREAM_VERIFIED`), Turnstile, `CRON_SECRET`, `NEXT_PUBLIC_APP_URL`. **Няма нито една `SANDBOX` променлива.** |
| Платежни флагове | `STRIPE_MODE=live`; `PRINTINGBG_ENABLE_LIVE_CONNECT/CARD/SUBSCRIPTIONS/CREDITS` и `…PAID_EMAIL` = **false**; `PRINTINGBG_LIVE_PILOT_SHOPS` липсва. Новият код не променя никой флаг. |
| Sandbox ↔ Production | Публичният бъндъл на www сочи само към Production проекта; `hyhy…` (Sandbox) — **0 срещания**. Кодът в `src` няма Sandbox идентификатори, тестови имейли или пароли. Sandbox пътищата изискват `PRINTINGBG_SANDBOX_*` и локален/staging хост (`sandbox-db.ts`, `policy.ts`). |
| Тестови акаунти в билда | Няма. Тестовите потребители/магазин съществуват само в Sandbox базата; `scripts/sandbox-review-accounts.mjs` е скрипт и не влиза в билда. |
| SEO | `robots.txt` → `Sitemap: https://www.3dprintingbg.com/sitemap.xml`; canonical на началната е `https://www.3dprintingbg.com`; нов `sitemap.ts` добавя `/listings`, `/custom`, `/how-it-works`, `/help`. Production сега: 114 URL. SEO тестове срещу локалния билд: **13/13**. |
| GA4, Resend, Auth, Stripe | Код-промените по тях са минимални: `layout.tsx` (стил), `proxy.ts` (само цветове на страницата за грешка), `email.ts` (1 текст: „отзив“), Stripe — `availability.ts` (чисто, нищо не включва), премахнат `legacyTopup`. Env променливите на интеграциите са налични. |
| Тайни в Git diff | `git diff origin/main...HEAD` (21 540 реда): няма `sk_/rk_live`, `whsec_`, JWT, private key, connection string с парола, Resend ключ. Няма `.env`/`.pem` във version control. Публичен имейл за контакт е в страниците (както в `main`). `example.com` адресите са тестови в скрипта за Sandbox. |
| Лични данни/тайни в този отчет | Няма. |

## 8. Тестове — реални резултати

| Тест | Резултат |
|---|---|
| `tsc --noEmit` | чисто |
| ESLint (`src test tests scripts`) | **0 грешки, 0 предупреждения** |
| `node --test tests/*.test.mjs` | 87 теста: **79 pass, 0 fail, 8 skipped** |
| SEO тестове срещу локален билд | **13/13 pass** (включва горните 8) |
| `test/005e-credit-security-sandbox.mjs` (нов) | 12/12 |
| `test/005d-migrations-sandbox.mjs` | 37/37 |
| `test/005c-moderation-sandbox.mjs` | 15/15 |
| Dry run на 016–023 (Sandbox, rollback) | 8/8 OK |
| Dry run на `005e-01…09` + `005e-rollback.sql` (Sandbox, rollback) | 9/9 OK + rollback OK; след него: 0 нови trigger-и, `ad_*` и `order_status_notifications` отсъстват, `on_offer_created` възстановен, `blog_posts` запазена |
| Smoke на локален билд | `/`, `/listings`, `/stores`, `/plans`, `/blog`, `/help`, `/sitemap.xml`, `/robots.txt` 200; `/dashboard/credits`, `/admin/ads` 307; `/api/credits/purchase` 410 |

**Не повторени (без причина):** Stripe тестовете, `004c18-runtime-validation.ts`, пълни Lighthouse, Sandbox плащания и Production билд (кодът не се е променил след `5db3dfb`).

### 8 пропуснати теста

Всичките са SEO тестове в `tests/seo.test.mjs`, които се пропускат, когато не е зададен `SEO_TEST_ORIGIN` (изискват работещ сървър): неправилни публични записи → 404, остатъчна подкатегория, заглавия/canonical на приоритетни страници, град на публични обяви, пренасочване на стария каталог, страница 2 на каталога, utility маршрути и sitemap/structured data. Пуснах ги срещу локалния билд: **13/13**. Нямат нужда от Production данни. **Задължителни ли са преди release?** Не — минаха срещу кода. **Задължителни след promotion:** повторете ги срещу `https://www.3dprintingbg.com` (както 10/10 в 004C.19), защото защитеният deployment URL не се тества от външен клиент.

## 9. Процедура за публикуване (по съществуващия контролиран Vercel процес)

Съобразена с 004C.19: Git deployment от `main` е изключен (`git.deploymentEnabled.main=false`), билд с `--skip-domain`, promotion на ръка, push на `main` след това.

**Текущ Production deployment (за rollback):** `3dprinting-marketplace-94n1oa9ll` (`dpl_8qPkFa3MJXX3qpDyDvuytnFMwL4G`, 15.12 19:37). Предишен: `…-dfro63b89`.

1. **Предусловия** — виж секция 11. Изрично одобрение от собственика.
2. **Резервно копие.** Свеж `pg_dump` към `D:\printingbg-recovery\backups\pre-005e-<дата>` по процедурата от 004C.4/004C.19 (verify-full TLS, EFS, SHA-256, проверка на TOC). Последният пълен dump е от `pre-004c19` (15.12 16:52) — **не е актуален**. Потвърди във Supabase Dashboard кой автоматичен backup/PITR има планът ти. Запиши read-only базови агрегати (users 72, shops 30, listings 73, orders 22, requests 1, offers 1, conversations 4) за сравнение.
3. **Миграции** — `node scripts/production-migrate.mjs <файл> <config> [ca]` за `005e-01 … 005e-09` по ред, един по един. PowerShell обвивката `production-migrate.ps1` приема само `004c-01/02/03` (`ValidateSet`) — не е променяна; ползвай `.mjs` директно или разшири списъка като отделна малка промяна. Файловете прекъсват при грешка. Ако `lock_timeout` удари — повтори същия файл. След всички: read-only проверка (брой таблици/trigger-и, RLS, `categories`, `ad_campaigns=0`, агрегатите от т. 2 непроменени, `offer_count` без разминаване).
4. **Dark deployment:** `vercel deploy --prod --skip-domain` от чисто дърво на този commit. Build guard-ът проверява Live Stripe акаунта; билдът изисква достъпен Stripe API. Спри при грешка — текущата версия остава.
5. **Promotion:** `vercel promote <deployment-url>`.
6. **Smoke (без плащания):** `/`, `/listings`, `/stores`, `/plans` (показва „Предстои“ за картови плащания), `/help`, `/blog`, `/login`, `/register`, `/sitemap.xml`, `/robots.txt` → 200; `/dashboard`, `/dashboard/credits`, `/admin` без вход → 307; `/api/credits/topup` и `/purchase` → **410**; `/api/stripe/live/*` с невалиден подпис → 400; стар `/api/stripe/webhook` → 410 (legacy поведение както в 004C.19); `tests/seo.test.mjs` срещу www; браузър: банер за бисквитки, отказ → без GA заявки; **ръчно от собственика:** вход с OTP, поръчка с наложен платеж, статус на поръчка → известие при купувача, admin вход, имейл (Resend), началната без реклама.
7. **Допълнителна проверка след promotion:** read-only агрегатите; `ad_campaigns=0`; Vercel логове за 500 по заявки към `shops`/`listings`.
8. **Push на `main`** (fast-forward, без force) — **отделно одобрение**; не стартира автоматичен deployment.
9. Legacy Maistorix променливите и destination остават (нужни за закъснели операции); премахване — отделно решение.

## 10. Rollback

Миграциите са адитивни и съвместими със стария код, затова rollback на кода **не изисква** rollback на базата.

| Проблем | Действие |
|---|---|
| Грешка в кода след promotion | `vercel promote 3dprinting-marketplace-94n1oa9ll` (мигновено, без нов билд). Базата остава. |
| Един SQL файл е проблемен | Прилага се съответният блок от `supabase/production/005e-rollback.sql` (в обратен ред; всеки блок е независим). Данни не се изтриват: `blog_posts` и колоните `verified_at/top_at` се **запазват**; bucket `ad-images` се трие от Dashboard при нужда. `017` се връща към оригинала: `on_offer_created AFTER INSERT … EXECUTE FUNCTION increment_request_offer_count()` (функцията никога не е премахвана). |
| Неочаквана загуба/повреда на данни | Restore от `pre-005e` dump. **Реален restore не е тестван** (прието от собственика в 004C.4); затова dump-ът преди миграциите е задължителен. |
| Проблем с плащания | Флаговете са `false`; няма действия. При започнати Live финансови операции `STRIPE_MODE` остава `live`. |

Файлът `005e-rollback.sql` е изпълнен успешно в rolled-back Sandbox транзакция (секция 8).

## 11. Блокиращи проблеми, рискове и предусловия

**Блокиращи за кода/SQL: няма.**

Предусловия преди „Старт“:
1. **Изрично одобрение** на собственика за release (SQL + deployment + promotion + push — отделни стъпки).
2. **Свеж backup** (т. 9.2) и записани базови агрегати.
3. **Ръчна проверка на отворени Checkout сесии** в legacy Stripe акаунта (секция 5).
4. **Решение за `005e-09`** (категории без RLS) — препоръка: да.

Остатъчни рискове (приети/отворени): реален restore не е тестван; Live webhook доставка не е проверима без финансова операция; 6 seed статии стават публични; защитеният deployment URL не се тества отвън (smoke е след promotion); build-ът зависи от достъпност на Stripe API; `wsrv.nl` като външен image proxy (съществуващо поведение, засяга политиката за поверителност); Sandbox тестовите реклами „SANDBOX ТЕСТ“ остават активни само в Sandbox; ръчният smoke на собственика (OTP, наложен платеж, admin, имейл) още не е правен.

## 12. Окончателен статус

**УСЛОВНО GO.** Кодът и SQL са технически готови (всички изпълнени тестове — зелени, 0 блокера). Production не е променян. Публикуването започва само след отделно изрично одобрение и изпълнени предусловия 1–4 по-горе.

*Без секретни ключове, пароли и лични данни.*
