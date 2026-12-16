# Mission 005H — Subscription Lifecycle & Monetization Readiness

Статус: **Mission 005H е ЗАВЪРШЕН.** Кодът е promote-нат в Production (`dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`), SQL е приложен, GitHub `main` е синхронизиран (fast-forward), ръчните проверки на собственика са успешни. Монетизацията е изключена: всички платежни флагове са `false`, гратисният период не е започнал, scheduler-ът не е регистриран.

Дата: 16 декември 2026. Клон: `redesign/mission-005a-premium-minimal`.

## 1. Какво не е правено (ограничения на мисията)

Не е правено нищо от следните:

- Промени в Live Stripe (продукти, цени, ключове, webhook-и, Portal).
- Реални плащания.
- Включване на feature flags (всички остават `false`).
- Стартиране на гратисния период.
- Регистриране на cron, автоматични имейли и реални имейли.
- Push и merge.

Production записи има **само** от одобреното прилагане на `005h-01` (т. 17). Deployment е направен с `--skip-domain` и по-късно promote-нат с отделно одобрение (т. 18).

Всички тестове и записи на E2E са в Sandbox (база `hyhy…`, Stripe акаунт `acct_1UhCsLPRwYpkvvAO`, test mode).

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
| Напомняне за downgrade (PGlite, 005H) | 7 дни: няма напомняне 8 дни преди, има 6 дни преди, веднъж; downgrade, насрочен 5 дни напред, праща непосредствено напомняне веднага, а дневният цикъл не го повтаря |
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

**Допълнително проведени след окончателното одобрение (Sandbox, реален браузър и webhook relay):**

| # | Сценарий | Резултат |
|---|---|---|
| 31 | **Изтичане на неплатен upgrade.** Build Pro → Business, карта 0341 (отказана); Stripe държи `pending_update`. Test Clock +24 ч. | ✅ Stripe изпрати `pending_update_expired`; фактурата е `void`; абонаментът остава Build Pro 9,90 € без чакаща промяна. В базата: `pending_plan_id` е `null`, промяната е `failed`, правото остава Build Pro (лимит 25). Сверка Stripe ↔ база: съвпада. |
| 32 | **Изтичане на офертата.** Реална оферта от браузъра; възрастта ѝ е изместена с 16 минути директно в Sandbox базата (не чакам реално 15 минути); потвърждение от браузъра | ✅ отказ 409 „Офертата за смяна изтече. Прегледай я отново.“; в Stripe няма нов `pending_update`, няма нова фактура. Времето е симулирано със запис в Sandbox; проверката е на сървъра и базата. |

**Не са проведени в E2E:**

- Реално изпращане на имейли: в Sandbox няма изпращане, по изискване.
- Известието за downgrade, насрочен по-малко от 7 дни напред, не е проведено в браузъра (периодът на Sandbox абонаментите е 28–30 дни). Покрито е от PGlite теста.

**Особеност на Test Clock-а.** Базата сравнява платеното „до“ с реалното време. При изтичане в бъдещето на Test Clock-а `paid_until` се записва правилно, а правото отпада веднага, защото Stripe приключва абонамента.

**Разлика в Sandbox, коригирана само в Sandbox.** Sandbox базата имаше стар тригер `billing_limit` от `supabase/sandbox/004b.sql`. Той знае само наследения план и отказваше обяви над 3 при платен абонамент. В Production го няма (проверено само с четене), затова е премахнат само от Sandbox.

**Тестови суми в Sandbox (тестови пари):**

| Продавач | Плащания |
|---|---|
| Първи | 4,99 + 4,88 + 14,89 + 5,13 + 4,99 + 2,45 + 9,90 + 24,90 € |
| Втори | 9,90 € |

## 10а. Окончателно одобрение: целенасочен преглед на финансовата логика

Прегледан е само новият финансов код (`005h-01`, `src/lib/billing/*`, маршрутите). Не са повторени общите одити.

| Въпрос | Извод |
|---|---|
| Права само след потвърдено плащане | ✅ Правата се пишат единствено от `apply_subscription_state` и само когато има платена фактура (`paid`). Състоянието на абонамента и redirect-ът не дават права (проверено в E2E №2, №7–10). |
| Положителни и отрицателни proration редове | ✅ `paidCoverage` взема само редове със `amount > 0`, пропуска кредитите (отрицателни), изисква цената да е от каталога, сумата ≤ каталожната и валиден период. Фактурата трябва да е `paid`, EUR, без остатък, без още редове, за същия абонамент и клиент. |
| Конкурентни операции и повторени webhook-и | ✅ Една промяна в процес (уникален индекс), заключване на магазина и абонамента, дедупликация по `event id`, подреждане по `observed_ms`. E2E №11 и №15. |
| Прекъсване между Stripe и базата | ✅ Всяко потвърждение препрочита Stripe; пропуснат webhook се изравнява от `reconcile` (E2E №29). Idempotency ключове за Stripe заявките. |
| Повторно закупуване след прекратяване | ✅ E2E №25 и №27–28; завършеният абонамент не блокира нов. |
| Лимити при изтичане | ✅ Скриване с `plan_limit`, без триене; флагнатите не се връщат (E2E №16, №21, №24, №25). Дневният цикъл покрива случая без краен Stripe event. |
| Съвместимост на SQL със сегашния код | ✅ Миграцията е само добавяща: две нови таблици, нови функции, разширено ограничение за видове известия (старите видове са запазени). Не променя функции, които сегашният код вика. Проверено на живия сайт след прилагането (т. 17). |
| Изолация на пилота | ✅ Покупка (`checkout`), портал и всички действия върху абонамента (`own`) проверяват `livePilotAllows(…, 'SUBSCRIPTIONS', shopId)` в Live: нужни са `STRIPE_MODE=live`, `PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS=true` и магазинът в `PRINTINGBG_LIVE_PILOT_SHOPS`. Офертите в `billing_live_offers` са `approved=false` (4 от 4). Webhook-ът не може да създаде абонамент без предварително създадена покупка. |

Не са намерени нови блокери. Единствената промяна в логиката след прегледа е точка 10б.

## 10б. Напомняне за downgrade на 7 дни

- Дневният цикъл праща `downgrade_reminder` когато промяната е след най-много **7 дни** (беше 3).
- Ако downgrade се насрочи по-малко от 7 дни преди датата, непосредствено предупреждение се изпраща в същата транзакция, с общ ключ с цикъла (`down:remind:<покупка>:<дата>`): праща се веднъж.
- Известията остават зад `PRINTINGBG_PLAN_NOTIFICATIONS`. Не са изпращани реални имейли.
- Заглавието на имейла вече казва датата, а не „след 3 дни“.

**Scheduler (задължително условие преди Live монетизацията, не опция).** Нужни са три задачи през `/api/cron/billing-lifecycle?task=…` със `CRON_SECRET`:

| Задача | Какво прави | Препоръка |
|---|---|---|
| `reconcile` | Сверява абонаментите със Stripe (пропуснати webhook-и) | на час или най-малко дневно |
| `limits` | Прилага лимитите и праща напомнянията (7 дни, изтичане) | поне веднъж на ден |
| `notify` | Доставя известията през Resend | на 5–15 минути |

Локално са проверени: 401 без ключ и с грешен ключ, 200 с правилния ключ, и реално изравняване на пропуснат webhook. **В Production не е регистриран cron и `PRINTINGBG_BILLING_LIFECYCLE` не е включен.** Монетизацията не трябва да се включва, докато графикът не е регистриран и проверен.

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
10. **Задължително преди включване (стъпка 9):** график за `api/cron/billing-lifecycle` (`reconcile`, `limits`, `notify`, вж. т. 10б) със `PRINTINGBG_BILLING_LIFECYCLE=true`; за имейли и `PRINTINGBG_PLAN_NOTIFICATIONS=true`.

## 13. Условия за безопасно публикуване и за монетизация

**Публикуване на кода без включване:**

- ✅ Sandbox E2E с реални webhook доставки и сверка със Stripe.
- ✅ Целенасочен преглед, тестове, TypeScript, ESLint, SEO.
- ✅ Резервно копие и SQL в Production (т. 17).
- ✅ Dark deployment (т. 17).
- ✅ Promotion (т. 18), с отделно одобрение.
- ✅ GitHub синхронизация (т. 20), с отделно одобрение.

**Включване на монетизацията (допълнително, нищо от това не е направено):**

- Стъпки 1–6 и 8 от т. 12.
- **Регистриран и проверен scheduler** (`reconcile`, `limits`, `notify`) с `CRON_SECRET`, `PRINTINGBG_BILLING_LIFECYCLE=true` и (за имейли) `PRINTINGBG_PLAN_NOTIFICATIONS=true`.
- Пилот с един магазин и реално плащане от собственика.
- Сверка Stripe ↔ база след пилота.

## 14. Git и локална среда

**Commits** (публикувани в GitHub `main`, т. 20):

| Commit | Съдържание |
|---|---|
| `e4d448b` | SQL |
| `2da2d28` | сървър, webhook, интерфейс, кеш |
| `c413eeb` | грешка 1 (upgrade в същата секунда) |
| `df4252c`, `a33c4d3` | отчет |
| `4b17d32` | грешка 2 (плащането се отваря с клик на продавача); логове за отказани billing заявки |
| `59b0376` | грешки 3, 4, 5 |
| `bdadb57` | грешка 6 (повторно прекратяване) |
| `3b5d978` | съобщение след покупка |
| `6b8a79f` | пълният Sandbox E2E в отчета |
| `b535e60` | напомняне за downgrade на 7 дни и непосредствено предупреждение (**Git HEAD на deployment-а**) |
| `fa71387` | отчет: Production SQL, копие, dark deployment |
| `138cb1f` | отчет: promotion и Production проверки |
| (последен) | финален отчет (само документация) |

**Работно дърво:** чисто след commit-ите.

**Локални процеси:** Sandbox сървърът (порт 3300) и Stripe CLI relay са спрени. Тестовите данни остават в Sandbox.

## 15. Оставащи ограничения

- GitHub `main` е синхронизиран (т. 20); автоматичното Vercel публикуване остава изключено.
- Преди promotion dark deployment-ът беше зад Vercel SSO и не е отварян; след promotion публичните му страници са проверени (т. 18).
- Страницата `/dashboard/subscription` изисква вход; в Production няма влизане от моя страна, затова авторизираният ѝ изглед е проверен само в Sandbox (т. 10).
- Правата на runtime `rk_live_` ключа и стойностите на тайните във Vercel не могат да се прочетат локално (чувствителни са); не са проверявани.
- Live Stripe: няма цена Build, не са добавени новите webhook събития, Portal return URL не е сменен (т. 12). Нищо в Live Stripe не е променяно.
- Scheduler не е регистриран (т. 10б).
- Sandbox: известие 7 дни напред и реалните имейли не са тествани в браузър.

## 17. Production: резервно копие, SQL и dark deployment (одобрено от собственика)

Одобрение: прилагане на `005h-01-subscription-lifecycle.sql` и `vercel deploy --prod --skip-domain`. **Без promotion.**

**Резервно копие** (само четене от Production, през `scripts/production-launch-readonly.ps1 -Mode backup`):

- `D:\printingbg-recovery\backups\pre-005h-sql-20261216-190009` (EFS криптирана папка).
- SHA-256 на архива: `83237e21fd66d497a0a4955bbbad1842f160b4b16c82e17a6337ebe2d2d646c6`; 1193 записа; политики, функции и тригери включени; `pg_dump` 18.7; Git `b535e60`.
- Броячи: 72 потребители, 72 профила, 30 магазина, 72 обяви, 21 поръчки / 23 реда, 0 съобщения, 2 кредитни транзакции, 319 обекта в storage.

**Състояние преди промяната:**

- Production www = `dpl_9vQFs5jeCKhSGPZzMGuYYbvuWFsV` (Ready). **Rollback на кода:** непосредственият предишен deployment е `dpl_9vQFs5jeCKhSGPZzMGuYYbvuWFsV` (Ready, потвърдено преди promotion): `vercel promote dpl_9vQFs5jeCKhSGPZzMGuYYbvuWFsV`. (По-ранната версия на отчета грешно сочеше `dpl_8BBt6RudEQzmbEfsYQDAmNsxv5th`; това е по-стар deployment.)
- Таблици: `billing_subscriptions` и `billing_plan_changes` не съществуваха. Прагът на гратисния период: `started_at = null`. Оферти: free 0/3, build 499/10, pro 990/25, business 2490/∞, **всички `approved=false`**. 55 активни обяви.

**SQL** (`scripts/production-migrate.mjs`: проверен проект `gyzjiwuaczfjrkztwjzm`, TLS `verify-full`, една транзакция). SHA-256 на файла `9701ec3ecb9f3a3e4d17e357a9707c7a6b497b37b5977671a14363566b05cdb4`. Резултат: `COMMIT`, вградените post-проверки минаха (няма създадени абонаменти, гратисният период не е стартиран, няма права за `anon`/`authenticated`, платформеният акаунт е наличен). Единственото съобщение: безвредно „column stripe_live_customer_id already exists, skipping“.

**Проверка след прилагането:**

| Проверка | Резултат |
|---|---|
| Таблици `billing_subscriptions`, `billing_plan_changes` | създадени, RLS включен, 0 политики (достъп само през service role), 0 редове |
| Функции | всичките 11 съществуват; `anon` и `authenticated` нямат EXECUTE и нямат достъп до таблиците; `service_role` има |
| Ограничение за видове известия | пресъздадено с новите видове |
| Данни | отпечатък (брой редове и MD5 на всеки ред): `profiles` 72, `shops` 30, `listings` 72, `orders` 21, `order_items` 23, `conversations` 4, `credit_transactions` 2 — **идентични преди и след**; `billing_checkouts` 0 |
| Загубени или променени данни | няма |
| Оферти | непроменени, всички `approved=false` |
| Гратисен период | не е започнал (`started_at = null`) |
| Публичен сайт (сегашният deployment) | `/`, `/listings`, `/plans`, `/stores`, `/sitemap.xml` връщат 200 |

**Dark deployment:** `vercel deploy --prod --skip-domain`, Git `b535e60`.

- Deployment ID: **`dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`**
- URL: `https://3dprinting-marketplace-ojs87qipx-boogy1.vercel.app` (зад Vercel SSO защита)
- Build: успешен (компилация, 96/96 статични страници), статус Ready.
- Към момента на създаването: не е promote-нат, www е на `dpl_9vQFs5jeCKhSGPZzMGuYYbvuWFsV`. Promotion: т. 18.
- Production среда: `STRIPE_MODE=live`; Live акаунтът е `acct_1UmJusA0wL1SSeuB`; цени за Pro и Business са зададени (**няма цена за Build**: стъпка 1 от т. 12); `PRINTINGBG_ENABLE_LIVE_CARD`, `_CONNECT`, `_CREDITS`, `_SUBSCRIPTIONS` и `PRINTINGBG_ENABLE_PAID_EMAIL` са `false`; `PRINTINGBG_LIVE_PILOT_SHOPS`, `PRINTINGBG_BILLING_LIFECYCLE` и `PRINTINGBG_PLAN_NOTIFICATIONS` не са зададени.
- Не са проверени (вж. т. 15): стойностите на чувствителните тайни.

**Rollback на SQL:** `supabase/production/005h-rollback.sql` (не-разрушителен). Не е изпълняван.


## 18. Promotion и Production проверки (одобрено от собственика)

**Преди promotion:** `dpl_9vQFs5jeCKhSGPZzMGuYYbvuWFsV` (предишният публичен deployment) е Ready и е сочен от `www`. Той е непосредственият rollback.

**Promotion:** `vercel promote dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T` — успешен. `vercel inspect www.3dprintingbg.com` → `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`, Ready. Не е променян Live Stripe, не са пускани SQL, не е правен push.

| Проверка | Резултат |
|---|---|
| Deployment и Production Stripe акаунт | ✅ www = `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`; `STRIPE_MODE=live`, `PRINTINGBG_STRIPE_LIVE_ACCOUNT=acct_1UmJusA0wL1SSeuB` |
| Начална, каталог, производители, `/plans`, sitemap, robots | ✅ всички 200; sitemap с 118 адреса |
| SEO тестове срещу `https://www.3dprintingbg.com` | ✅ 13 / 13 минават, 0 пропуснати |
| `/dashboard/subscription` | ✅ маршрутът съществува: без вход връща 307 към вход. **Авторизираният изглед не е проверен в Production** (няма вход); проверен е в Sandbox. |
| Четирите плана на `/plans` | ✅ Free 0 € до 3 обяви; Build 4,99 € до 10; Build Pro 9,90 € до 25; Business 24,90 € неограничен; 10% комисиона при карта, 0% при наложен платеж |
| „Предстои“ при платените планове | ✅ 3 от 3 (Build, Build Pro, Business); Free е „Започни безплатно“ |
| Наследеният лимит | ✅ 30 магазина на `free`, 55 активни обяви, оферти free 0/3, build 499/10, pro 990/25, business 2490/∞ — непроменени |
| Live платежни флагове | ✅ `CARD`, `CONNECT`, `CREDITS`, `SUBSCRIPTIONS` и `PAID_EMAIL` са `false`; `PILOT_SHOPS`, `BILLING_LIFECYCLE` и `PLAN_NOTIFICATIONS` не са зададени |
| Нови финансови таблици | ✅ `billing_subscriptions` 0, `billing_plan_changes` 0, `billing_checkouts` 0 |
| Одобрени платени оферти | ✅ 0 |
| Гратисен период | ✅ не е започнал (`started_at = null`) |
| Scheduler маршрути | ✅ `/api/cron/billing-lifecycle` връща 404 (изключен); `vercel.json` не го регистрира. Съществуващият от по-рано дневен `/api/cron/expire-plans` (регистриран от 005G) изисква ключ (401) и не е част от 005H. |
| Плащания и имейли | ✅ няма: нула покупки и абонаменти, 0 известия; платежните маршрути без вход връщат 401, webhook-ът 405 при GET |

Не е открит блокиращ проблем; връщане на предишния deployment не е правено.

## 19. Ръчен преглед от собственика

1. Отвори `https://www.3dprintingbg.com/plans`: четири плана, Build / Build Pro / Business с „Предстои“, без бутони за плащане.
2. Влез като продавач и отвори `/dashboard/subscription`: виждаш текущия план и лимит; платените планове не могат да се купят (флагът е изключен).
3. Прегледай `/`, `/listings`, `/stores` на телефон и компютър.
4. Увери се, че лимитът на магазина и броят активни обяви са същите като преди.
5. Не включвай флаговете. Монетизацията е отделна стъпка по т. 12–13.
6. За връщане: `vercel promote dpl_9vQFs5jeCKhSGPZzMGuYYbvuWFsV`.

## 20. Окончателна GitHub синхронизация и финализиране (одобрено от собственика)

Собственикът потвърди, че всички 6 ръчни Production проверки са успешни.

| Проверка | Резултат |
|---|---|
| Чувствителни данни в предстоящите 13 commits (36 файла) | ✅ няма. Проверени са шаблони за Stripe и Supabase ключове, webhook тайни, JWT, връзки към бази, API ключове, пароли и имейли, имена на файлове (`.env`, ключове, дъмпове), и точните стойности на паролите на Sandbox акаунтите. Единственото съвпадение е името на продукта „3DPrintingBG“. |
| Fast-forward | ✅ `origin/main` (`3d31d6e`) е предшественик на `138cb1f`; push без `--force` |
| Публикуван код и deployment | ✅ Deployment-ът е от `b535e60`; следващите commits (`fa71387`, `138cb1f`) променят само този отчет (`git diff --stat b535e60..HEAD`: 1 файл) |
| Съвпадение на локалния и отдалечения main | ✅ `138cb1f7818225db91dd17ed69b4872e5ecd7a17` на двете места (`git ls-remote`) |
| Автоматично Vercel публикуване | ✅ изключено (`vercel.json`: `git.deploymentEnabled.main = false`); няма нов deployment, `www` остава на `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T` |
| Платежни флагове, гратисен период | ✅ непроменени: всички `false`; гратисният период не е започнал |
| Локални процеси | ✅ спрени: Sandbox сървър и Stripe CLI relay |

Не е правен нов deployment, SQL миграция или промяна в Live Stripe. Mission 005I не е започнат.

**Какво остава преди монетизация** (не е част от 005H): стъпките 1–6 и 8–10 от т. 12 и условията от т. 13 (Build цена, нови webhook събития, права на ключа, scheduler, пилот).
