# Mission 005H — Subscription Lifecycle & Monetization Readiness

Статус: **имплементацията и реалният Sandbox E2E са завършени локално**. Webhook-ите са доставени реално от Stripe през Stripe CLI relay. E2E намери 6 грешки; всичките са поправени и проверени повторно. Production и Live Stripe не са пипани. Не е публикувано.

Дата: 16 декември 2026. Клон: `redesign/mission-005a-premium-minimal`.

## 1. Какво не е правено (ограничения на мисията)

Не е правено нищо от следните:

- SQL в Production и записи в Production.
- Промени в Live Stripe.
- Реални плащания.
- Включване на feature flags.
- Стартиране на гратисния период.
- Реални имейли.
- Push, merge, deployment, promotion.

Всички записи са в Sandbox (база `hyhy…`, Stripe акаунт `acct_1UhCsLPRwYpkvvAO`, test mode).

## 2. Архитектура

| Елемент | Решение |
|---|---|
| Връзка потребител–абонамент | Нова таблица `billing_subscriptions`: един текущ абонамент на потребител (unique index върху неприключените). Пази магазин, Stripe customer, subscription, item, текуща Stripe цена, **платен план и до кога**, реален период, upgrade, който чака плащане, насрочен downgrade, флагове за прекратяване и последна фактура. `billing_checkouts` остава непроменен исторически запис на покупката. |
| Права | Само от **платена фактура**: плановата линия с най-късен край на периода. Правото само се удължава. При същия край печели по-новата фактура, а в същата секунда по-високият план (в средата на период се плаща само upgrade). Redirect, неплатена фактура и pending update не дават права. |
| Единствен записващ | `apply_subscription_state()`. Сървърът винаги **препрочита** абонамента, платените фактури и schedule от Stripe; данните от webhook payload не се използват. Подредба по времето на прочитане (`observed_ms`), така че по-старо прочитане не презаписва по-ново. Дублирано събитие не прави нищо (`billing_events`). |
| Upgrade | `invoices.createPreview` (точна сума от Stripe), после `subscriptions.update` с `payment_behavior: pending_if_incomplete`, `proration_behavior: always_invoice` и същия `proration_date`. Idempotency key `plan-change-<id>`. При 3DS или отказана карта Stripe не прилага промяната; плащането се довършва на хостнатата страница на Stripe. |
| Downgrade | Subscription Schedule от текущия абонамент: фаза 1 е текущата цена до края на платения период, фаза 2 е по-ниската цена, `end_behavior: release`. Отказът на downgrade освобождава (release) schedule. Нищо не се плаща и не се възстановява. |
| Една промяна наведнъж | `billing_plan_changes` (quote → claim → result). Unique index позволява само една отворена промяна; повторно потвърждение връща състоянието, без нов Stripe call. Офертата важи 15 минути. |
| Лимити | Ползва съществуващата система за скриване по лимит (`hidden_reason='plan_limit'`) и keep-list (`plan_transition_choices`). Нищо не се трие. Модерацията се спазва: флагнатите обяви не се реактивират. |
| Наследени права / 005G | `shop_current_cap` = най-голямото от наследеното право и платения план. Правилата за 30-дневния преход са непроменени; гратисният период не е стартиран. |

## 3. SQL и rollback

Файлове:

- [005h-01-subscription-lifecycle.sql](../supabase/production/005h-01-subscription-lifecycle.sql)
- [005h-rollback.sql](../supabase/production/005h-rollback.sql)

Свойства на миграцията:

- Само добавя: нови таблици, функции, колона `stripe_live_customer_id` (`if not exists`) и 5 нови вида известия. Нищо не трие и не backfill-ва.
- Guard: върви само в проверения Production проект (`gyzjiwuaczfjrkztwjzm`) и спира, ако има Sandbox маркер.
- Post-check: таблиците са празни, гратисният период не е стартиран, правата са правилни.
- RLS е включен; anon и authenticated нямат достъп. Функциите се изпълняват само от `service_role`.
- Rollback е неразрушителен: маха само функциите. Таблиците и финансовата история остават.

Статус по среди:

- **Sandbox:** приложено.
- **Production:** НЕ е приложено.

## 4. Финансови правила (имплементирани)

- Права без платена фактура не се дават. Redirect от Stripe само кара сървъра да препрочете Stripe.
- При неуспешно подновяване вече платеният период остава. След изтичането му правото пада по дата; дневният цикъл скрива обявите над лимита.
- Прекратяване става само в края на периода, без автоматични възстановявания.
- Проверки на собственост: всяко действие търси абонамента по влезлия потребител, никога по id от браузъра. Сверява customer, metadata, livemode, item и цена в Stripe.
- Цени: от env (`PRINTINGBG_<MODE>_<PLAN>_PRICE`), всички различни. Сумата е равна на каталога; в Live се изисква и одобрена оферта.
- Ограничения в базата не са отслабени (check, unique и FK остават).
- Изоставен Checkout за друг план: старата сесия първо се затваря в Stripe (`expire`), после се създава новата.
- Покупка става само за съществуващ магазин. Новият продавач първо отваря Free магазин, после плаща. Така изоставено плащане не оставя „висящ“ магазин.

## 5. Сървърен код

| Файл | Роля |
|---|---|
| [subscription-state.ts](../src/lib/billing/subscription-state.ts) | препрочитане от Stripe и проверка; покритие от платена фактура |
| [lifecycle.ts](../src/lib/billing/lifecycle.ts) | preview, confirm, отказ на downgrade, cancel/resume, плащане на отворена фактура, refresh, фактури |
| [prices.ts](../src/lib/billing/prices.ts) | съответствие цена ↔ план |
| [overview.ts](../src/lib/billing/overview.ts) | данни за страницата (без Stripe, когато плащанията са изключени) |
| [scheduler.ts](../src/lib/billing/scheduler.ts) | reconcile / limits / notify |
| [webhook.ts](../src/lib/billing/webhook.ts) | всички събития за абонаменти отиват в `apply_subscription_state` |
| `api/billing/subscription/[action]` | preview, confirm, status, downgrade-cancel, cancel, resume, pay, refresh, keep |
| `api/cron/billing-lifecycle` | 404, освен ако `PRINTINGBG_BILLING_LIFECYCLE=true`; **не е в vercel.json** |

## 6. Интерфейс

Страницата `/dashboard/subscription` показва:

- текущ план, статус, месечна цена;
- следващо плащане и сума, използвани слотове, скрити обяви;
- фактури (хостнатите страници на Stripe);
- upgrade с точна сума от Stripe; downgrade с дата, нова цена, нов лимит и засегнати обяви;
- избор кои обяви остават; отказ на смяната;
- прекратяване, възстановяване, плащане на неплатена фактура;
- начин на плащане чрез Stripe Customer Portal.

Свързани промени:

- `/plans` и бутонът след отваряне на магазин водят към тази страница.
- В „Настройки → Абонамент“ остава само връзка към нея.
- В Live, докато флаговете са `false`, платените действия показват „Предстои“ и не викат Stripe.

## 7. Известия и scheduler

**Известия.** Нови видове: `purchase_ok`, `downgrade_scheduled`, `downgrade_reminder`, `payment_recovered`, `subscription_canceled`. Към тях са съществуващите `upgrade_ok`, `payment_failed`, `subscription_expiring` и `listings_hidden`.

- Дедупликация по ключ в същата транзакция като състоянието.
- Изпращане след всеки webhook (`after()`) и по график.
- Live изпраща само при `PRINTINGBG_PLAN_NOTIFICATIONS=true`. В Sandbox имейл не се изпраща.

**Предложен график (не е активиран).** По веднъж дневно на задача, съвместимо с Hobby:

| Задача | Час |
|---|---|
| reconcile | 03:15 |
| limits | 06:30 |
| notify | 07:00 |

## 8. Кеш

Синхронизацията на публичните страници е добавена при:

- платена, изтекла или неуспешна картова поръчка (наличност);
- скриване или връщане на обяви при смяна на абонамент;
- редакция, лого и банер на магазина (owner-only endpoint);
- нов отзив (рейтинг);
- значки от админ;
- админ смяна на план (единично и масово);
- деактивиране на акаунт (от потребителя или от админ);
- промяна на готовността за картови плащания (Connect).

Кешът не е изключен глобално и няма polling.

## 9. Тестове

| Проверка | Резултат |
|---|---|
| `node --test tests/*.test.mjs` | 97 минават, 0 неуспешни, 8 пропуснати. Пропуснатите са SEO тестовете, които искат работещ сървър; пуснати са отделно по-долу. |
| PGlite 005H (Production-faithful baseline 004c-01…005h-01) | минава: покупка, дубликат, късно събитие, грешна връзка, неплатен и отказан upgrade, конкурентна промяна, двоен клик, upgrade в същата секунда, downgrade с keep-list, отказ на downgrade, напомняне, подновяване със скриване, неуспешно подновяване и възстановяване, cancel/resume, край, късно „active“ след края, повторна покупка, модерацията, дневният цикъл, права и RLS, rollback |
| TypeScript, ESLint | без грешки |
| Sandbox production build | успешен |
| SEO (`tests/seo.test.mjs` срещу локалния Sandbox build) | 13 / 13 минават |
| UI desktop (1366 px) и mobile (475 px) | `/dashboard/subscription` и `/plans`: прегледани визуално, без счупена подредба. Единствената грешка в конзолата е регистрацията на service worker в браузъра на прегледа; тя е стара, не е от 005H и кодът я хваща. |

## 10. Реален E2E (браузър + Stripe Sandbox + реални webhook доставки)

**Как е проведен:**

- Реален браузър срещу локалния Sandbox build (`http://127.0.0.1:3300`).
- Stripe Sandbox, хостнати страници на Stripe (Checkout, Customer Portal, страница на фактура, 3D Secure), публичните тестови карти на Stripe.
- Stripe CLI 1.56.4: официалният архив от GitHub на Stripe, SHA-256 сверен с публикувания checksum. Пренасочва Sandbox събитията към локалния webhook.
- Test Clock за времето на абонамента.
- Двама нови тестови продавачи.
- Сверка Stripe ↔ база след всеки сценарий: статус, план, период, платени фактури, лимит.

**Какво не е използвано:** Production, Live Stripe и реални имейли. Sandbox транспортът маркира известията като `skipped`.

| # | Сценарий | Резултат | Stripe ↔ база |
|---|---|---|---|
| 1 | Нов продавач отваря магазин с избран Build → Free магазин → Stripe Checkout 4,99 € | ✅ | съвпада |
| 2 | Само redirect от Stripe, без потвърдено плащане | ✅ правото не се сменя (`pending`, без план) | съвпада |
| 3 | Покупка Build: правото идва от платената фактура | ✅ Build, лимит 10 | съвпада |
| 4 | Upgrade Build → Build Pro: преглед от Stripe 4,88 €; двоен клик на „Плати“ | ✅ една промяна, едно плащане 4,88 € | съвпада |
| 5 | Upgrade в същата секунда като покупката (Test Clock) | ❌ → ✅ **грешка 1**: правото оставаше Build. Поправено: при еднакъв край печели по-новата фактура, а в същата секунда по-високият план. | съвпада |
| 6 | Webhook relay: подпис, само платформени събития; събитие от свързан акаунт → 400 | ✅ | — |
| 7 | Upgrade Build Pro → Business с **отказана карта** (0341, запазена през Customer Portal) | ✅ планът остава Build Pro; Stripe държи `pending_update`; фактура „Очаква плащане“ | съвпада |
| 8 | Страницата отваря плащането на Stripe | ❌ → ✅ **грешка 2**: `window.open` след заявка се блокира от браузъра. Сега продавачът сам натиска бутон-връзка. | — |
| 9 | Същата фактура с **3D Secure** (3184): първо „Fail“ | ✅ планът остава Build Pro (`invoice.payment_failed`, `payment_action_required`) | съвпада |
| 10 | 3D Secure „Complete“ | ✅ Business, без лимит. Правото е дадено **само от webhook** (`invoice.paid` → `pending_update_applied`), без отваряне на приложението. | съвпада |
| 11 | Дублирани и стари webhook-и (повторно изпратени от Stripe CLI: `invoice.paid`, старо `subscription.updated`, старо `payment_failed`, `payment_action_required`) | ✅ всички 200, нищо не се променя; без нови записи и известия | съвпада |
| 12 | Downgrade Business → Build: преглед (16.01.2027, 4,99 €, лимит 10, 3 засегнати обяви); двоен клик | ✅ един Subscription Schedule с 2 фази, `release`, без proration | съвпада |
| 13 | Избор кои обяви остават (10 от 13); флагнатата обява не се предлага | ✅ | — |
| 14 | Отказ на downgrade | ✅ schedule `released`, промяната е `canceled` | съвпада |
| 15 | Две различни промени, потвърдени едновременно (паралелни заявки) | ❌ → ✅ **грешка 3**: базата пусна само едната (правилно), но втората получаваше 503. Сега е 409 „Вече има смяна на плана в процес.“ | съвпада |
| 16 | Подновяване с насрочен downgrade (Test Clock → 16.01.2027) | ✅ Build, платено до 16.02, 3 обяви скрити с `plan_limit` (не изтрити), флагнатата не е пипната, известие `listings_hidden` | съвпада |
| 17 | Състояние на промяната при смяната на фазата | ❌ → ✅ **грешка 4**: Stripe сменя цената преди фактурата да е платена и промяната се маркираше `canceled`. Сега е `applied`; добавен е тест. Правата не бяха засегнати. | — |
| 18 | Сума на подновяването | ❌ → ✅ **грешка 5 (само Sandbox)**: 5,13 € вместо 4,99 €. Датата на преизчисляване беше реалното време, а не времето на Test Clock-а. Сега в Sandbox е времето на часовника; в Live няма Test Clock. Следващите фактури са точни (4,99 €, 2,45 €, 9,90 €). | — |
| 19 | **Неуспешно подновяване** (карта 0341, 16.02.2027) | ✅ `past_due`; правото остава Build до платения 16.02; известие `payment_failed`; страницата показва „Плати фактурата“ | съвпада |
| 20 | **Възстановяване**: продавачът плаща фактурата от страницата (хостната страница на Stripe, 4242) | ✅ `active`, платено до 16.03, известие `payment_recovered` | съвпада |
| 21 | Upgrade **в средата на периода** (14 от 28 дни): Build → Build Pro | ✅ Stripe: 2,45 € = (9,90 − 4,99) × 14/28. Скритите 3 обяви се връщат; флагнатата остава скрита. | съвпада |
| 22 | Прекратяване в края на периода → възстановяване | ✅ | съвпада |
| 23 | Повторно прекратяване след възстановяване в същия период | ❌ → ✅ **грешка 6**: Stripe връщаше кеширания отговор на първото прекратяване (същият idempotency key) и абонаментът се поднови (9,90 € в Sandbox). Ключът вече носи версията на състоянието. Проверено: cancel → resume → cancel = `cancel_at_period_end: true`. | съвпада |
| 24 | **Изтичане** (Test Clock след края) | ✅ Stripe `canceled`; в базата абонаментът и покупката са `canceled`; магазинът е Free (лимит 3); 10 обяви скрити (не изтрити); известия `subscription_canceled` и `listings_hidden` | съвпада |
| 25 | **Повторна покупка** Business през Checkout | ✅ нов ред за абонамента; Business; 13 обяви се връщат, флагнатата не; `purchase_ok`; старата история остава | съвпада |
| 26 | Съобщение след покупка | ❌ → ✅ дребна грешка: оставаше „Проверяваме плащането“, въпреки че планът е активен. Поправено. | — |
| 27 | Втори продавач: **прекъсната покупка** (Build Checkout → „Назад“) | ✅ планът остава Free; съобщение „Плащането не е завършено“ | — |
| 28 | Същият продавач избира Build Pro | ✅ старата Build сесия е затворена в Stripe (`expired`), без двойно плащане; Build Pro активен, лимит 25 | съвпада |
| 29 | Пропуснат webhook: relay спрян, абонаментът е прекратен директно в Stripe; редът в базата е остарен; scheduler `reconcile` | ✅ базата се изравнява (`cancel_at_period_end: true`), известие `subscription_expiring` | съвпада |
| 30 | Scheduler `/api/cron/billing-lifecycle` (флагът е включен само локално) | ✅ без ключ или с грешен ключ: 401; с ключа: 200 за `reconcile`, `limits` и `notify` | — |

**Покупки:** и трите плана са купени директно през Checkout: Build (#1), Business (#25), Build Pro (#28).

**Не са проведени в E2E** (покрити само от PGlite теста):

- Изтичане на неплатен upgrade след 23 часа (`pending_update_expired`).
- Изтичане на офертата след 15 минути.
- Напомняне 3 дни преди downgrade.
- Реално изпращане на имейли: в Sandbox няма изпращане, по изискване.

**Особеност на Test Clock-а.** Базата сравнява платеното „до“ с реалното време. При изтичане в бъдещето на Test Clock-а `paid_until` се записва правилно, а правото отпада веднага, защото Stripe приключва абонамента.

**Разлика в Sandbox, коригирана само в Sandbox.** Sandbox базата имаше стар тригер `billing_limit` от `supabase/sandbox/004b.sql`. Той знае само наследения план и отказваше обяви над 3 при платен абонамент. В Production го няма (проверено само с четене), затова е премахнат само от Sandbox.

**Тестови суми в Sandbox (тестови пари):**

| Продавач | Плащания |
|---|---|
| Първи | 4,99 + 4,88 + 14,89 + 5,13 + 4,99 + 2,45 + 9,90 + 24,90 € |
| Втори | 9,90 € |

## 11. Live Stripe (само четене, read-only ключ)

Какво има:

- Акаунт `acct_1UmJusA0wL1SSeuB`, livemode потвърден.
- Продукти:
  - „3DPrintingBG Pro“ `prod_Vnvux1oMGY90Xk`: цена `price_1UmL0IA0wL1SSeuBwwyAi5Hd`, 9,90 €/мес.
  - „3DPrintingBG Business“ `prod_VnvvrfbtsKWEFx`: цена `price_1UmL0IA0wL1SSeuBvtiV4DS4`, 24,90 €/мес.
  - **Няма Build.**
- Webhook `…/api/stripe/live/platform` (API `2026-11-18.endive`). Има: `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated/deleted`, checkout събитията.
- Customer Portal `bpc_1UmwaTA0wL1SSeuBeX1E0eXu`:
  - отказ в края на периода, без proration;
  - смяна на план е изключена;
  - смяна на картата и фактурите са включени;
  - default return URL е `/dashboard/settings` (сесията подава `/dashboard/subscription`).

Ограничения на проверката:

- Read-only ключът няма достъп до абонаменти и schedules (403).
- Runtime `rk_live_` ключът е само във Vercel и не е проверен локално.

**Нужни права за runtime ключа** (restricted, никога `sk_live_`):

| Право | Ниво |
|---|---|
| Account, Balance | Read |
| Products, Prices | Read |
| Customers | Write |
| Checkout Sessions | Write |
| Subscriptions | Write |
| Subscription Schedules | Write |
| Invoices | Write (preview, list, retrieve) |
| Customer portal | Write |
| Webhook Endpoints | Read |

Плюс съществуващите права за Connect и картови плащания.

## 12. Точни бъдещи стъпки за Live (не са изпълнени)

1. Stripe → Products: създай „3DPrintingBG Build“ с месечна цена 4,99 € EUR. Запиши id-то в Vercel като `PRINTINGBG_LIVE_BUILD_PRICE`.
2. Преименувай „3DPrintingBG Pro“ на „3DPrintingBG Build Pro“ (същият product и price id). Кодът приема и двете имена.
3. Провери Business: 24,90 €, месечна, активна. Вече е така.
4. Към платформения webhook добави събитията:
   - `invoice.payment_action_required`
   - `customer.subscription.created`
   - `customer.subscription.pending_update_applied`
   - `customer.subscription.pending_update_expired`
   - `subscription_schedule.updated`, `subscription_schedule.released`, `subscription_schedule.canceled`, `subscription_schedule.completed`
5. Portal: по желание смени default return URL на `/dashboard/subscription`.
6. Провери и допълни правата на runtime ключа по т. 11.
7. Приложи `005h-01` в Production (отделно одобрение, backup, `scripts/production-migrate.mjs`).
8. Одобри офертите в `billing_live_offers` (`approved=true`), само след стъпки 1–7.
9. Контролирано включване: `PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS=true` само за пилотните магазини (`PRINTINGBG_LIVE_PILOT_SHOPS`). Connect и картовите плащания се включват **отделно**.
10. По желание: график за `api/cron/billing-lifecycle` с `PRINTINGBG_BILLING_LIFECYCLE=true`, а за имейли и `PRINTINGBG_PLAN_NOTIFICATIONS=true`.

## 13. Условия за безопасно публикуване и за монетизация

**Публикуване (код без включване):**

Вече изпълнено:

- Пълният Sandbox E2E с реални webhook доставки (т. 10).
- SEO, TypeScript, ESLint и тестовете.

Остава (изисква одобрение):

- Code review на клона.
- Backup и прилагане на `005h-01` в Production.
- Deploy с всички флагове `false`.

**Включване на монетизация (допълнително):**

- Стъпки 1–6 и 8 от т. 12 са изпълнени.
- Пилот с един магазин и реално плащане от собственика.
- Сверка Stripe ↔ база след пилота.

## 14. Git и локална среда

**Commits** (всички локални, нищо не е push-нато):

| Commit | Съдържание |
|---|---|
| `e4d448b` | SQL |
| `2da2d28` | сървър, webhook, интерфейс, кеш |
| `c413eeb` | грешка 1 (upgrade в същата секунда) |
| `df4252c`, `a33c4d3` | отчет |
| `4b17d32` | грешка 2 (плащането се отваря с клик на продавача); логове за отказани billing заявки без секрети |
| `59b0376` | грешки 3, 4, 5 |
| `bdadb57` | грешка 6 (повторно прекратяване) |
| `3b5d978` | съобщение след покупка |
| (следващ) | този отчет |

**Работно дърво:** чисто след commit-а на отчета. Старата отметка „променен“ на `src/lib/stripe.ts` беше само от края на редовете; commit `4b17d32` съдържа единствено логовете от 005H.

**Локални процеси:**

- Sandbox сървър `http://127.0.0.1:3300`, мой процес. Флагът на scheduler-а е включен само в този локален процес.
- Stripe CLI relay е спрян.
- Тестовите данни в Sandbox остават: двама продавачи, 14 тестови обяви, абонаменти, Test Clock.

## 15. Блокери

Няма блокер за кода.

Решения на собственика:

- Одобрение за Production SQL, deploy и стъпките за Live от т. 12.
- Правата на runtime `rk_live_` ключа: не могат да се проверят с ключа само за четене.
