# Mission 005I — Monetization Launch (единен отчет)

**ТЕКУЩ СТАТУС — 005I + 005J, 2026-12-18. Подготовката е публикувана. Реалната монетизация остава изключена до потвържденията и пилота.** Код `94f021074d7796a66da2d23500372353d2060e2e`, Vercel `dpl_8qUFxo7cq3uRBdF7fNxGgnbanTZr` Ready, промотиран към www. GitHub main е обновен с fast-forward push. Предходните секции са исторически.

## 005I + 005J — Full Monetization Launch

### Резултат

- Публикувани са административен HTML преглед на предизвестието с desktop/mobile изглед, редакция на въведението, тестово изпращане само до потвърдения главен администратор, агрегатен брой засегнати и история на тестовите доставки.
- Един тестов имейл е приет от Resend и отчетен като `delivered` в локално проверения регистър на подписаните събития. Изпратен е само до потвърдения административен адрес. Примерните дати са 01.01.2030–31.01.2030. След изпращането към шаблона са добавени изрично обяснение за 30 дни и връзка за избор на обяви. Окончателният преглед подлежи на одобрение. Не е изпращано второ писмо.
- По текущия read-only преглед на `plan_transition_preview` са засегнати 6 магазина с 6 собственици. Това е моментна стойност, не списък за изпращане. Гратисният период не е започнат.
- Подготвени са отделни публични разрешения за Connect, карта, абонаменти и реклами. Те изискват и съответния Live флаг; пилотният списък продължава да работи. Всички нови публични разрешения са изключени по подразбиране.
- Каталогът остава Free 0 €/3, Build 4,99 €/10, Build Pro 9,90 €/25 и Business 24,90 €/без лимит. Лимитите на наследените права се запазват до валиден преход. Не са променяни планове, кредити или обяви.
- Седемте рекламни позиции имат публикувани цени в базата и `sales_enabled=true`. Проверени дневни цени в евроцентове — home_listings 79, catalog_listings 29, home_shops 99, stores_shops 39, catalog_banner 99, home_left 199, home_right 199. Запазени са ръчните настройки и сроковете 7–30 дни. Реалната продажба остава зад платежните флагове.
- Live Stripe read-only проверката потвърди отделния акаунт, активните месечни цени 4,99/9,90/24,90 €, Customer Portal с прекратяване в края на периода и активните три webhook дестинации. Не са създавани продукти или цени. Реална Live транзакция не е извършвана.
- Финансовият регистър и подготовката на PDF/чернови остават налични. Официални фактури, кредитни известия и имейл доставка на финансови документи не са активирани. В Production не е потвърден конфигуриран издател или активен данъчен режим.

### Защити и оставащ технически блокер

Съществуващата `plan_transition_start` задава глобално `started_at` преди потвърдена доставка и създава известия след това. Това не изпълнява изискването за проверена доставка. **Не извиквай функцията и не включвай `PRINTINGBG_PLAN_TRANSITION` за ограничаване**, докато не бъде внедрен и проверен защитен процес. Нужни са одобрен неизменяем текст и списък получатели, уникални ключове за изпращане, свързване с Resend delivery събитията и блокиране при липсваща, неуспешна или спорна доставка. Началната и крайната дата трябва да са съгласувани с одобрения критерий. При късно противоречиво събитие ограничаването се задържа за преглед. Съществуващата логика за избор, най-стари обяви и възстановяване се запазва. Не се изтриват обяви.

### Решения преди активиране

1. Потвърди юридическия оператор и издателя на документите, необходимите регистрационни данни, приложимия ДДС режим и основанието за фактуриране на абонаменти, реклама и комисиони. Потвърди процедурата за кредитни известия и възстановявания със счетоводителя.
2. Потвърди изискванията към производителите и процедурата за проверката им. Stripe верификацията сама по себе си не установява правен статус.
3. Одобри конкретен пилотен магазин и точна сума за реалното тестово таксуване. След успешен пилот потвърди публичното активиране.
4. Прегледай окончателния HTML и потвърди критерия за уведомяване, началната дата и официалното изпращане. Изисква се отделно изрично одобрение след отстраняване на техническия блокер по-горе.

### Активиране след потвържденията

Първо се включват само необходимите `PRINTINGBG_ENABLE_LIVE_CONNECT`, `PRINTINGBG_ENABLE_LIVE_CARD`, `PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS` и при нужда `PRINTINGBG_ENABLE_LIVE_ADS`, с конкретни UUID в `PRINTINGBG_LIVE_PILOT_SHOPS`. Потвърждават се плащане, подписани webhooks, комисиона 10% върху продуктите без доставка, 0% COD, такси на продавача и пропорционално възстановяване на комисионата. Проверяват се последващото сверяване и payouts. За публичен достъп отделно се включват `PRINTINGBG_ENABLE_PUBLIC_CONNECT`, `PRINTINGBG_ENABLE_PUBLIC_CARD`, `PRINTINGBG_ENABLE_PUBLIC_SUBSCRIPTIONS`, `PRINTINGBG_ENABLE_PUBLIC_ADS` според одобрения обхват. За реклами е нужен и `PRINTINGBG_ADS=on`, както и публикувана цена, разрешени продажби, капацитет и модерация. За финансови документи се изискват потвърдена конфигурация и отделни флагове за invoicing/email. При проблем се затварят новите покупки, като webhooks и сверяването продължават да работят.

В тази публикация не са променяни Vercel флагове, Stripe конфигурация или правни настройки. Не са активирани Live покупки, официално фактуриране, гратисен период или маркетингово изпращане. Не са променяни маркетингови съгласия, тарифи и `PRINTINGBG_UNSUBSCRIBE_SECRET`.

### Проверки и публикация

- PASS — 42 целеви теста, TypeScript, ESLint на променените TS/TSX и production build със защитена Staging конфигурация.
- PASS — Vercel Ready, успешно промотиране към www, HTTP 200 за началната страница и /plans. Реални финансови операции и официални писма не са тествани.
- GitHub code commit `94f021074d7796a66da2d23500372353d2060e2e`. Vercel `dpl_8qUFxo7cq3uRBdF7fNxGgnbanTZr`. Предишен deployment за rollback `dpl_E8CBiQmSw1pjSYpkhzZw5wpdktMz`.

**Исторически статус — Mission 010: PRODUCTION READY.** Код `1f9f5f89412993b90bde28537ad1741f02af3e3b`, Vercel `dpl_E8CBiQmSw1pjSYpkhzZw5wpdktMz` Ready и промотиран към www. Виж финалната секция 010.

**ИСТОРИЧЕСКИ СТАТУС — Mission 009: PRODUCTION READY.** GitHub code commit `3fc3f8fbafadf43f4f94e79a375be05c0659be1d`; Vercel `dpl_9moKjejzBdcxdTttcSXh2oRhCWqF`. Безплатните Studio инструменти са публикувани. Meshy и платените операции остават OFF. Виж секция 009.

**ИСТОРИЧЕСКИ СТАТУС — Mission 008: PRODUCTION READY.** GitHub main 166e3f742188bca533ea5b9bdc12ddabad4a435b; Vercel dpl_FtbyNc63a7DkXE9v1Log1wBqgGM5. Виж секция 008.

**ИСТОРИЧЕСКИ СТАТУС — Mission 007:** Основният Production release е Ready. Корекцията за служебната опашка е в GitHub и изчаква отделно одобрение за втори deployment. Подробности в секция 007.

**ИСТОРИЧЕСКИ СТАТУС (2026-12-18): Mission 006 — Production промоцията е успешна.** Каноничният домейн сочи към `dpl_DmfmVTNqoRHJbCBrz461WzCqRh5s` (commit `f0291df00972a0658d1b399657bf4685381ca8fa`), Vercel Ready. Manufacturing и интерфейсът за рекламации са включени чрез вече конфигурираните флагове. Маркетингово автоматично изпращане, Live плащания, официално фактуриране, правни уведомления и гратисен период остават изключени. Подробности в последната секция. Предишните статуси по-долу са исторически.

**ИСТОРИЧЕСКИ СТАТУС (2026-12-17, след 006 — Manufacturing Network, само локално и Sandbox): Production `www.3dprintingbg.com` е непроменен (`dpl_12zDnJaeaF6VAEBF6U9UxzZCnnk4`, commit `85076bf`); кодът на 006 е в локалния клон `mfg-006` (commit `3d5d78d`), миграция `006-01` е приложена само в Sandbox, флагът `PRINTINGBG_MANUFACTURING` е изключен. Подробности — секция „006“ в края; предишният статус (след 005J) следва по-долу.** **Предишен статус (2026-12-17, след 005J — внедряване): Production `www.3dprintingbg.com` → `dpl_12zDnJaeaF6VAEBF6U9UxzZCnnk4` (commit `85076bf`, 005J код; промотиран след проверки). Rollback цел: `dpl_Gx6wMp1p3NFPjSkK3Rxw2iDwWSvE` (`b4338360`). Миграции `005k-04` и **`005l-01` са приложени в Production**. Одобрените начални тарифи са записани като **непубликувани** (`price_published = false`), `ad_settings.sales_enabled = false`, `PRINTINGBG_ADS` не е зададен → продажби на реклама и реални плащания са OFF; маршрутите на производителите връщат 404. Правила 0 включени, `notice_basis` `sent`, `PRINTINGBG_EMAIL_BUDGET` OFF, документи в регистъра 0. Непотвърден данъчен режим не е определян. Оставащите блокери за активиране се пазят непроменени (Ю1–Ю20 и С1–С12 непотвърдени; подпис на Resend webhook при първото реално писмо; отделно одобрение за флага). Раздел „005J“ и „005J-2“ са най-долу. По-долу следват историческите статуси.**

**ТЕКУЩ СТАТУС (2026-12-16): 005I-A, 005I-B и 005I-C са завършени; Gate 1, Gate 2 и Gate 3 (стъпки 1 и 2) са ИЗПЪЛНЕНИ: миграция `005i-01` е в Production, `PRINTINGBG_BILLING_LIFECYCLE=true` е активен в `www` (`dpl_FiMUMX1nbRJeQU8PeKcUxwiRgGHL`), `reconcile`/`limits`/`notify` тичат на 15 мин с празни опашки, без промяна по данните, без Stripe писания и без имейли. `PRINTINGBG_FINANCIAL_HEALTH=true` е активен в `www` (`dpl_BF1KLybtpnCBXMq9VyJMVPtn8pY9`; секция C19). Gate 4 е изпълнен (GitHub `main` = `7e1c8fe`). Остава единствено потвърждение на първото планирано изпълнение на `financial-health` (05:23 UTC на 2026-12-17).** Разделите 1–14 и B1–B12 са историческа записка към момента на съответната фаза; където противоречат на секцията 005I-C, важи 005I-C.
Легенда: **PASS** (потвърдено), **FAIL**, **BLOCKED**, **NOT TESTED**. Всеки ред е отбелязан като **ФАКТ** (проверен в тази фаза), **ПРЕДЛОЖЕНИЕ** или **ПРЕДПОЛОЖЕНИЕ** (непроверено).

## 1. Executive summary (историческо, към 005I-A)

005I-A е изпълнена само с четене. В Production, Stripe, Vercel, Supabase и Resend не е променяно нищо. Няма промени в кода.

**Резултат: READY FOR 005I-B**, при условията в т. 12. Има три неща, които 005I-B/C трябва да решат, преди да се включи каквото и да е плащане:

1. В Live няма Build цена (4,99 €). Pro продуктът още се казва „Pro“.
2. Платформеният webhook няма осемте нови събития. Кодът ги обработва, но Stripe няма да ги изпрати.
3. **Нито един cron не е регистриран** освен `expire-plans`. Имейлите за платени поръчки се изпращат **само** от cron (`paid-order-email`), т.е. без регистрация не излизат никога.

Едно предложение променя график от 005H: `reconcile` на 15 минути няма смисъл при сегашния код (т. 7.3).

## 2. Actual current state (ФАКТ, 2026-12-16)

| Проверка | Резултат |
|---|---|
| Worktree / branch | `...\mission-004c9-stripe-sync\3dprinting_marketplace`, `redesign/mission-005a-premium-minimal` — PASS |
| Git HEAD = `origin/main` | `ef0b55049fa88e46016ccbce104be841e2924ae1` (и `git ls-remote` съвпада) — PASS |
| Working tree | чисто в началото на фазата — PASS |
| Код = публикуван deployment | Deployment `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T` е от `b535e60`. Следващите commits (`138cb1f`, `ef0b550`) променят само отчета на 005H — PASS |
| Production deployment | единствен Ready deployment на `boogy1/3dprinting-marketplace`, Production — PASS |
| Автоматичен deploy при push | `vercel.json`: `git.deploymentEnabled.main=false` — PASS |
| Миграция `005h-01` | функцията `billing_lifecycle_cycle` и таблицата `billing_plan_changes` съществуват — PASS |
| Абонаменти, checkouts, plan changes | 0 / 0 / 0 — PASS |
| Одобрени платени оферти | 0 от 4 (`billing_live_offers`) — PASS |
| Известия (`plan_notifications`) | 0 — PASS |
| Преходен период | `plan_transition.started_at = null`, `grace_days = 30` (not_started) — PASS |
| Магазини | 30, всички на `free` — PASS |
| Live payment flags | `CARD`, `CONNECT`, `CREDITS`, `SUBSCRIPTIONS`, `PAID_EMAIL` = `false` (измерено в 005H т. 18; в тази фаза съм проверил само че 5-те променливи съществуват във Vercel, стойностите са криптирани) — PASS по 005H, не е повторно измерено |
| `PRINTINGBG_LIVE_PILOT_SHOPS`, `BILLING_LIFECYCLE`, `PLAN_NOTIFICATIONS`, `PLAN_TRANSITION` | не съществуват във Vercel — очаквано |
| `PRINTINGBG_LIVE_BUILD_PRICE` | не съществува — очаквано, Build цена още няма |

## 3. Stripe Live (само четене, акаунт `acct_1UmJusA0wL1SSeuB`)

Използвано: съществуващият read-only скрипт `scripts/production-launch-readonly.ps1 -Mode stripe` (само GET). Не са отпечатвани ключове.

ФАКТИ:

- Акаунт: livemode, държава BG, EUR, `charges_enabled` и `payouts_enabled` = true, картови плащания активни. **Изплащанията са ръчни (`manual`)** — вж. т. 8, риск за reconciliation.
- Продукти: „3DPrintingBG Pro“ `prod_Vnvux1oMGY90Xk` с цена `price_1UmL0IA0wL1SSeuBwwyAi5Hd` и „3DPrintingBG Business“ `prod_VnvvrfbtsKWEFx` с цена `price_1UmL0IA0wL1SSeuBvtiV4DS4`. И двете: EUR, месечни, licensed, per_unit, активни, суми 9,90 € и 24,90 € — PASS.
- **Build продукт: няма** (скриптът търси по име „3DPrintingBG Build“; не е намерен) — FAIL за готовност, очаквано.
- Customer Portal `bpc_1UmwaTA0wL1SSeuBeX1E0eXu`: активен, default, отказ `at_period_end`, `subscription_update` изключен — PASS. Кодът (`src/app/api/stripe/portal/route.ts`) отказва сесия, ако конфигурацията не е такава.
- Webhook `we_1UmxGyA0wL1SSeuBwTAEK9vH` → `/api/stripe/live/platform`, snapshot, API `2026-11-18.endive`, 12 събития. **Липсват осемте нови.**
- Webhook `we_1UmxJmA0wL1SSeuBkX5M1sw2` → `/api/stripe/live/connected`, snapshot, 11 събития (checkout, payment_intent, charge, dispute). Няма invoice/subscription събития — **правилно е така**, абонаментите са на платформата.
- Thin destination `ed_61VwLJOtZ0fkXSQUL16VvhsE2r9EPdit9tE37dKPYPlY` (accounts): 8 `v2.core.account*` събития. Не се променя.
- Maistorix: **NOT TESTED / BLOCKED.** Тази сметка няма друг destination, а достъп до Maistorix нямам. Ръчна проверка: т. 4.

Съответствие със Stripe документацията (прочетена 2026-12-16): всички осем събития съществуват (`invoice.payment_action_required`, `customer.subscription.pending_update_applied`, `customer.subscription.pending_update_expired`, `subscription_schedule.updated/released/canceled/completed`). Кодът ги маршрутизира в `src/lib/billing/webhook.ts:175-186`; те попадат в същия `syncSubscription`.

## 4. Точни действия в Stripe Dashboard (ПРЕДЛОЖЕНИЕ за 005I-B; не са изпълнени)

Всички в Live режим на акаунта `acct_1UmJusA0wL1SSeuB`. Преди всяко създаване: провери в Products, че няма вече продукт „Build“ (скриптът търси само точното име).

1. **Build**: Product catalog → Add product → име „3DPrintingBG Build“, описание по желание; цена 4,99 EUR, recurring, monthly, standard pricing. Запиши `price_…`. Не създавай втора цена.
2. **Pro → Build Pro**: редактирай името на `prod_Vnvux1oMGY90Xk` на „3DPrintingBG Build Pro“. Цената не се пипа, ID-тата остават. Вътрешният ID на плана остава `pro`.
3. Business: само провери — 24,90 €, месечна, активна (вече е така).
4. **Vercel**: добави `PRINTINGBG_LIVE_BUILD_PRICE=<price id на Build>` (Production). Променливата не е тайна, но се третира като конфигурация. **Само след 005I-B одобрение.** Нов deploy е нужен, за да я види кодът (dark deployment → promotion по 005H процедурата).
5. **Portal**: по желание смени default return URL на `/dashboard/subscription`. Не е задължително — сесията подава `return_url` сама. Не включвай смяна на план, не пипай cancel `at_period_end`.
6. **Platform webhook** `we_1UmxGyA0wL1SSeuBwTAEK9vH`: Add events — осемте събития от т. 3. Не премахвай и не пипай останалите, URL, API версия или signing secret. Стойност `PRINTINGBG_LIVE_WEBHOOK_SECRET` не се променя.
7. Connected snapshot и thin destination: без промяна.
8. **Maistorix (ръчно, собственикът):** Developers → Webhooks на акаунта, в който е старата „3DPrintingBG“ destination; провери дали сочи към стар адрес и дали още праща към този сайт. Само четене; ако сочи към `/api/stripe/...` на 3dprintingbg.com и е enabled, запиши ID и URL (без signing secret) и ме информирай — решението за изключване е отделно. Не засягай други проекти.

## 5. Права на runtime ключа (`rk_live_`)

ФАКТ от кода (`grep` на всички `stripe.<resource>.<method>` извиквания) → необходимо ниво:

| Ресурс | Извиквания в кода | Ниво |
|---|---|---|
| Account / Balance | `accounts.retrieveCurrent`, `balance.retrieve` | Read |
| Prices (+ Products за `expand: ['product']`) | `prices.retrieve(…, expand product)` | Read |
| Customers | `customers.create`, `retrieve` | Write |
| Checkout Sessions | `create`, `retrieve`, `expire` | Write |
| Subscriptions | `retrieve`, `list`, `update` | Write |
| Subscription Schedules | `create`, `update`, `release`, `retrieve` | Write |
| Invoices | `createPreview` (POST), `list`, `retrieve` | Write (създаването на preview е POST; по документацията Write включва Read) |
| Invoice Payments | `invoicePayments.list` | Read (в Dashboard е част от Invoices; не е потвърдено отделно име) |
| Customer portal | `billingPortal.configurations.retrieve`, `sessions.create` | Write |
| Charges / PaymentIntents / Disputes / Application fees | `retrieve` | Read |

Разлика спрямо 005H т. 11: **„Webhook Endpoints: Read“ не се използва от runtime кода** (няма `webhookEndpoints` извикване). По least privilege се маха при следващата ротация или редакция на ключа. Products/Prices Read остава нужен.

Не мога да потвърдя: (а) реалните права на Vercel ключа — криптиран е и не е сверяван локално; (б) точните имена в Dashboard за Subscriptions, Schedules, Checkout, Portal — документацията не ги изброява. 403 от отделния read-only ключ **не** доказва нищо за runtime ключа. **NOT TESTED.**

Безопасна проверка на runtime ключа (ПРЕДЛОЖЕНИЕ, не е изпълнявана): в Dashboard → Developers → API keys отвори ключа и сравни реда по ред с таблицата; за практически тест — само в I-E пилота, с един собствен shop, където първото действие (Checkout) и `invoices.createPreview` ще покажат 403 незабавно и без финансов ефект.
Ротация, ако е нужна: създай нов restricted key с правилните права → качи го във Vercel като нова стойност на `PRINTINGBG_STRIPE_LIVE_KEY` → dark deployment → потвърди (`/api/stripe/checkout` с пилотен акаунт) → promotion → чак тогава изтрий стария ключ. Никога `sk_live_`; кодът го отхвърля.

## 6. Pilot allowlist (ФАКТ от кода)

`livePilotAllows(env, 'SUBSCRIPTIONS', shopId)` изисква `STRIPE_MODE=live` + `PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS=true` + shop в `PRINTINGBG_LIVE_PILOT_SHOPS`. Пътят към portal, checkout и промяна на план се проверява с `subscriptionsAllowed`. Не е променяно; пълен E2E е вписан в 005H (сценарии 1–32). В I-E allowlist-ът ще се тества върху втори, непилотен shop (очакван отказ).

## 7. Vercel Pro — автоматизация

### 7.1 Факти от документацията (прочетена 2026-12-16)

- Pro: до 100 cron jobs на проект, минимален интервал 1 минута. Часовият пояс е винаги UTC.
- Всеки cron е HTTP **GET** към production deployment-а; брои се като нормално function извикване (важат и лимитите и цените).
- `CRON_SECRET` се праща като `Authorization: Bearer …`; несъответствие → 401 (в нашия код).
- **Няма retry при грешка.** Доставката е best-effort и един и същ run може да дойде два пъти. Няма вградена защита от застъпване — две инстанции могат да вървят заедно.
- Cron не следва redirect. Работи само за production deployment; preview няма cron.
- Промоция/rollback: при промоция само на домейните, както правим, и при Instant Rollback се ползва `CRON_SECRET` и cron конфигурацията **на самия deployment**. Изпълнения по време на промоция/rollback могат да бъдат пропуснати или повторени. Настройката „Disable Cron Jobs“ остава след промоция/rollback.
- `maxDuration` на Pro: 300 s по подразбиране, до 800 s. Кодът задава 60 s.
- Цени на Pro: без включени ресурси; 0,60 $ на милион извиквания, плюс Active CPU и памет по регион; „месечен Pro кредит“ ги покрива частично (размерът не е на прочетените страници).
- Документацията казва, че Cron Jobs са „legacy“ и ще бъдат мигрирани към „Schedules“. **Непроверено:** дали това променя `vercel.json crons`; следи го преди I-C.

### 7.2 Състояние на маршрутите (ФАКТ)

| Маршрут | Регистриран | Gate | Без secret / грешен secret (Production, измерено) | Batch | Lease/retry |
|---|---|---|---|---|---|
| `/api/cron/expire-plans` | да, `0 6 * * *` | `CRON_SECRET` | 401 / 401 | няма лимит | идемпотентен SQL (от 005G) |
| `/api/cron/billing-lifecycle?task=reconcile` | не | `PRINTINGBG_BILLING_LIFECYCLE=true` | 404 / 404 (флагът е изключен) | 25 реда | идемпотентен ключ `reconcile:<sub>:<час>` |
| `…?task=limits` | не | същото | 404 | SQL `billing_lifecycle_cycle` | идемпотентен (005H т. 10б) |
| `…?task=notify` | не | същото | 404 | 20 | lease, до 5 опита, backoff 5·2ⁿ мин, после `failed` |
| `/api/cron/paid-order-email` | не | secret + `STRIPE_MODE=live` + `PRINTINGBG_ENABLE_PAID_EMAIL=true` + `RESEND_API_KEY` | 401 / 401 | **5** | lease, до 6 опита, backoff, `failed` след 22 ч |
| `/api/cron/plan-transition` | не | `PRINTINGBG_PLAN_TRANSITION=true` | 404 / 404 | 10 | идемпотентен |

Важни изводи:

- Грешен secret към `paid-order-email` връща **401, не 404**. Маршрутът проверява дължина ≥32 преди секрета, затова това доказва, че `CRON_SECRET` е ≥32 знака, без да се разкрива. PASS.
- `expire-plans` сравнява secret-а с обикновено `!==` (не timing-safe) и не изисква дължина. Риск ниско (secret е дълъг), но е несъответствие; ПРЕДЛОЖЕНИЕ за малка корекция в по-късна фаза, не е правена.
- Настройката на 404 при изключен флаг е потвърдена в Production; 401 при грешен secret при включен флаг — в Sandbox (005H) и косвено тук за `paid-order-email`.
- **Имейлите за платени поръчки зависи само от cron**: `drainPaidEmails` се вика само от cron и от Sandbox тестов маршрут. Планови известия се доставят и веднага след webhook (`after()`), така че cron за тях е резервен път.
- Взаимодействие с `expire-plans`: той пипа само магазини без `stripe_subscription_id` и пропуска известия за такива с `billing_live_plan_id`. Не пресича `billing_lifecycle_cycle`, който работи върху абонаментни права. Не е констатиран конфликт, но не е и тестван едновременно в Live. **NOT TESTED.**
- Потенциален проблем: `reconcile` избира само редове с `updated_at` по-стар от 20 часа. Следователно на 15 минути би връщал практически празен резултат; лост за по-бързо откриване на изгубен webhook изисква промяна на този праг (кодова промяна, не е правена).
- `paid-order-email` с лимит 5 на изпълнение и 5 минути → най-много 60 имейла на час. Достатъчно за пилот; за публичен старт ще трябва по-голям лимит или по-често изпълнение (решава се в I-G).
- Няма „financial health summary“ маршрут — **не съществува**. Не е създаван (изисква нова функционалност и отделно одобрение; ПРЕДЛОЖЕНИЕ: I-C).
- Няма dead-letter опашка като отделна таблица; ролята ѝ е състоянието `failed` на реда. Няма алармиране при `failed` — риск, вж. т. 7.4.

### 7.3 Предложен график (ПРЕДЛОЖЕНИЕ, не е одобрено, не е регистрирано)

Всички часове са UTC. Всички са GET с `Authorization: Bearer $CRON_SECRET`.

| Задача | Предложено от заданието | Моя препоръка | Основание |
|---|---|---|---|
| `paid-order-email` | */5 | **`*/5 * * * *`** | единственият път за изпращане; клиентски имейл |
| `billing-lifecycle?task=notify` | */5 | **`*/15 * * * *`** | webhook вече доставя веднага; cron е резервен, backoff стъпката е ≥5 мин |
| `billing-lifecycle?task=reconcile` | */15 | **`20 * * * *`** (час) при сегашния праг 20 ч; на 15 мин — само ако прагът се намали (отделна кодова промяна) | иначе повечето изпълнения нямат работа |
| `billing-lifecycle?task=limits` | */15 | **`5 * * * *`** (час) | SQL цикъл, идемпотентен; обхваща и напомнянията (≥1 път на час) |
| `expire-plans` | — | остава `0 6 * * *` | legacy, ежедневно |
| `plan-transition` | — | **не се регистрира** до I-H | стартира гратисния период |
| financial health summary | дневно | **няма реализация** | нужна е нова функционалност |

Брой извиквания на месец (ПРЕДПОЛОЖЕНИЕ, 30 дни): paid-email 8 640, notify 2 880, reconcile 720, limits 720, expire-plans 30 → **≈ 13 000**. При 0,60 $/млн това е под 0,01 $ за извикванията; Active CPU при празна опашка е милисекунди на извикване (непроверено). Планът без никой друг трафик остава в рамките на cron лимита (5 от 100). **Не обещавам нулеви разходи:** Pro няма включени ресурси и таксува on-demand; реалната консумация и spend controls (limit/pause) **не са прочетени** — нямам достъп до страницата за usage/billing. **NOT TESTED / ръчна проверка на собственика:** Vercel → Settings → Billing / Spend Management: провери дали on-demand budget е зададен със спиране при достигане, и колко е текущият usage.

Ако искаш по-малко: `notify` на 30 мин и `paid-order-email` на 10 мин намаляват извикванията наполовина, но удължават забавянето на имейла на клиента. Не го препоръчвам при цена под 0,01 $.

### 7.4 Защити и рискове

- Идемпотентност, lease и ключове — вж. таблицата. Застъпване (две инстанции едновременно) е безопасно за notify/paid-email (lease), reconcile (идемпотентен ключ на час) и limits (SQL). **Ограничение:** няма глобален lock; безопасността е по задача, не по цикъл.
- Няма retry от Vercel: изпусната итерация се компенсира от следващата; няма `failed` аларма → дневният health summary в I-C е важен.
- Deployment/promotion/rollback: cron конфигурацията следва deployment-а. **Dark deployment с `--skip-domain` не е production в смисъла на cron**; крон се изпълнява след промоция. След Instant Rollback към deployment без нова cron конфигурация изпълненията се връщат към старата — трябва да се провери ръчно в Vercel → Cron Jobs след всяка промоция/rollback.
- Не е стартиран Production cron, не е стартиран plan transition.

## 8. Reconciliation рискове (за I-E/I-F)

- Изплащанията са `manual`: платформените 4,99/9,90/24,90 € остават в Stripe баланса, докато собственикът ги изплати. За I-E плащане с нетна сума ≠ банков превод — сверката трябва да е по `balance_transaction`, не по банков превод.
- Платформена такса, Stripe такса и нетна сума: кодът ги чете от `balance_transaction`/`application_fee`; сверката Stripe ↔ DB ↔ UI ↔ фактура ↔ имейл е описана в т. 11 (I-E).

## 9. Resend (само четене)

ФАКТ:
- `RESEND_API_KEY` съществува във Vercel (Production и Preview). Стойността не е разкривана.
- Подателят е константа в кода: `3DPrintingBG <noreply@3dprintingbg.com>` (`src/lib/email.ts:7`). Няма отделна променлива.
- Идемпотентен ключ се подава при изпращане (`paid-order/<поръчка>/<аудитория>`).
- Квоти (официални страници, 2026-12-16): Free — 3 000 писма/месец, 100/ден; API лимит 10 заявки/сек на екип; 429 при превишение; Pro 20 $/мес, 50 000/месец. Запазването на идемпотентните ключове **не е намерено** на прочетените страници.

NOT TESTED / BLOCKED (нямам достъп до Resend Dashboard и не изпращам имейли): верификация на домейн `3dprintingbg.com`, SPF/DKIM, текущ план (Free или платен), квота. Ръчна проверка: Resend → Domains (статус Verified), Settings → plan, и дали ключът е „sending access“ само за този домейн.

Процедура за контролиран тест (ПРЕДЛОЖЕНИЕ за I-C, **не е изпълнявана**; изпраща само до адрес на собственика, с отделно одобрение):
1. Включи във Vercel само за теста `PRINTINGBG_PLAN_NOTIFICATIONS=true` и `PRINTINGBG_BILLING_LIFECYCLE=true` (нужен е нов deployment).
2. Вмъкни **една** служебна `plan_notifications` за собствен тестов shop с получател адреса на собственика (Production write — отделно одобрение) и извикай `notify` с `CRON_SECRET`. Очаквано: `sent=1`, един имейл.
3. За paid-order email: служебен ред в outbox за тестова поръчка със собствен адрес (само при `PRINTINGBG_ENABLE_PAID_EMAIL=true`, който включва и реални клиентски имейли — затова теста се прави при празна опашка и се връща флагът на `false` веднага след това).
4. Провери в Resend Logs: получен, домейнът е верифициран, без bounce.

## 10. Локални промени в кода

Няма. Не е открит blocker, който да изисква корекция. Предложените корекции (timing-safe `expire-plans`; праг на `reconcile`; health summary) са **отложени** и не са реализирани.

## 11. Staged runbook (ПРЕДЛОЖЕНИЕ)

Всеки етап има отделен approval gate; следващият не започва без изрично „одобрявам“.

- **I-B Stripe Live конфигурация.** Действия: т. 4 (1–6). Преди това: backup не е нужен (няма Production SQL). Проверки след: скриптът `-Mode stripe` показва Build цена, 3 валидни цени, 20 събития в platform webhook, непроменени останалите destinations. Без нов deployment до `PRINTINGBG_LIVE_BUILD_PRICE`. Rollback: върни името на продукта, махни добавените събития; цената може да се архивира (не се трие).
- **I-C Vercel автоматизация.** Dark deployment (`vercel deploy --prod --skip-domain`) с нови cron записи + `PRINTINGBG_LIVE_BUILD_PRICE`; флагове `BILLING_LIFECYCLE=true`, `PLAN_NOTIFICATIONS=false` до теста; промоция; доказателство за две поредни изпълнения на всяка задача (Vercel logs) с празна опашка и очаквани отговори; тест на Resend по т. 9; spend limits; health summary (нова функционалност, отделно одобрение). Плащанията остават изключени. Rollback: Instant Rollback + проверка на cron списъка; `Disable Cron Jobs` при нужда.
- **I-D Правна, счетоводна и данъчна готовност.** Определяне на оператор и правна форма, условия, политика за връщане/отказ, фактури/ДДС и данъчен режим на платформените такси, регистрация/разрешения. **Не измислям данни**; не се редактират правни документи без отделно задание. Блокира I-E при липса.
- **I-E Subscription pilot.** Един изрично одобрен собствен shop ID; `PRINTINGBG_LIVE_PILOT_SHOPS=<shop>`; одобрение на ТОЧНО една оферта в `billing_live_offers`; `PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS=true`. Тест: втори shop → отказ; purchase, upgrade, downgrade, cancel; сверка Stripe ↔ DB ↔ UI ↔ фактура ↔ имейл; платформена такса, Stripe такса, нетна сума, баланс и изплащане. Rollback: флаг `false` спира нови покупки и промени, но webhook/reconcile/limits/notify продължават да обработват съществуващите абонаменти; вече платеният абонамент се отказва чрез Portal, възстановяването — отделно решение.
- **I-F Connect/Card пилот** отделно: Connect onboarding на един продавач, платежна поръчка, application fee, dispute/refund пътеки. Тече само след I-E.
- **I-G Публична монетизация.** Одобрение на всички оферти, махане на pilot allowlist, повишаване на лимита на paid-email, мониторинг.
- **I-H 30-дневен преход.** Стартиране на гратисния период, `PRINTINGBG_PLAN_TRANSITION=true`, регистрация на `plan-transition` cron, напомняния; официален преход на Free лимита от 10 към 3.

Общ rollback принцип: нови плащания се спират с флаговете (`SUBSCRIPTIONS`, `CARD`, `CONNECT`) и пилотния списък; обработката на webhook, `reconcile`, `limits`, `notify` и `paid-order-email` остава включена, докато има отворени финансови операции.

## 12. Gates, блокери и условия за 005I-B

BLOCKED / ръчно (собственикът):
- Resend Dashboard: домейн, план, квота (т. 9).
- Vercel: usage и spend controls (т. 7.3).
- Maistorix: стара destination (т. 4.8).
- Правна форма, оператор, данъци: **не са определени** (I-D). Не блокират I-B, блокират I-E.

Условия за старт на I-B (едно одобрение): създаване на Build продукт и цена (Live mutation), преименуване на продукта, добавяне на осемте събития към платформения webhook. Всичко останало (Vercel env, нов deployment) е отделно.

## 13. Тестове и git

- Няма промени в кода → не са пускани тестове. Проверките по т. 2–3 и 7.2 са реални, само за четене (Stripe GET, SELECT в READ ONLY транзакция, HTTP GET към cron без валиден secret).
- Production мутации, Live Stripe мутации, flags, оферти, cron, имейли, плащания, гратисен период: **няма**.
- Git: HEAD при старт `ef0b550`; тази фаза добавя само този файл като локален commit (без push).
- Production deployment: непроменен `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`.

## 14. Конкретна следваща стъпка за собственика

Реши дали одобряваш 005I-B (т. 12), и преди това направи три проверки по 2 минути: Resend домейн/план, Vercel spend limit, Maistorix destination. Ако искаш, одобри и промяната на графика по т. 7.3 за I-C.

**Статус: READY FOR 005I-B.**

---

# 005I-B — Stripe Live Configuration

**Състояние: Група 1 (каталог) ИЗПЪЛНЕНА на 2026-12-16 след одобрение на собственика („Ти през браузъра“), през Stripe Dashboard в built-in браузъра, влязъл от собственика. Групи 2 (webhook) и 3 (Vercel env) НЕ са изпълнени.** Първоначално: Причина: няма одобрение от собственика за групите Live промени, а наличният Stripe конектор е само към sandbox акаунта `acct_1UhCsLPRwYpkvvAO` (livemode=false). Не е искан и не е използван unrestricted ключ. Файлът се допълва след изпълнението от собственика (т. B9).

## B1. Потвърден baseline (ФАКТ, 2026-12-16)

| Проверка | Резултат |
|---|---|
| Remote `main` | `ef0b55049fa88e46016ccbce104be841e2924ae1` — PASS |
| Локален HEAD | `b190896` (005I-A отчетът, само локален commit, без push) |
| Stripe акаунт | `acct_1UmJusA0wL1SSeuB`, livemode=true, BG, EUR — PASS |
| Production deployment | `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`, непроменен — PASS |
| Одобрени платени оферти | 0 — PASS |
| Абонаменти | 0 — PASS |
| `plan_transition.started_at` | `null` (not_started) — PASS |
| Live payment flags | не са променяни в тази фаза (последно измерени `false` в 005H т. 18; стойностите във Vercel са криптирани и не се четат) — PASS по 005H, не е измерено наново |

## B2. Пълен каталог в Stripe Live (ФАКТ, read-only, включва неактивни)

- Продукти: **точно 2**, неактивни продукти: 0.
- Цени: **точно 2**, няма неактивни или дублирани.
- `prod_Vnvux1oMGY90Xk` „3DPrintingBG Pro“ — цена `price_1UmL0IA0wL1SSeuBwwyAi5Hd`, 9,90 € месечна, активна.
- `prod_VnvvrfbtsKWEFx` „3DPrintingBG Business“ — цена `price_1UmL0IA0wL1SSeuBvtiV4DS4`, 24,90 € месечна, активна.
- **Build не съществува под никакво име** (няма друг продукт). Следователно създаването е нужно и не е дубликат.
- `tax_behavior` на двете съществуващи цени е `unspecified`. За да не се взема данъчно решение преди I-D, новата цена се създава със същото: **Tax behavior = Unspecified, без tax code**. Ако Dashboard изисква избор, спри и ми кажи точния текст на екрана.

## B3. Група 1 — продуктов каталог (ИЗПЪЛНЕНА, потвърдена)

**Актуално (ФАКТ, проверено с read-only API след записа):**
- Създаден `prod_Vp1Ut8iFrYqEh9` „3DPrintingBG Build“, цена **`price_1UnNRbA0wL1SSeuBN02SE9Ay`**: 4,99 EUR, месечна, per_unit, licensed, `tax_behavior=unspecified`, без tax code, без описание, активна. Подписки: 0.
- `prod_Vnvux1oMGY90Xk` преименуван на „3DPrintingBG Build Pro“; описанието, product ID и цена `price_1UmL0IA0wL1SSeuBwwyAi5Hd` (9,90 €) непроменени.
- Business `prod_VnvvrfbtsKWEFx` / `price_1UmL0IA0wL1SSeuBvtiV4DS4` (24,90 €): непроменени.
- Общо в Live: 3 продукта, 3 цени, 0 неактивни, без дубликати. `scripts/production-launch-readonly.ps1 -Mode stripe` показва по една валидна цена за Build/Pro/Business. Webhooks и destinations: не пипани (виж B4).
- Забележка: Build е без описание (другите две имат български). По желание се добавя по-късно; не влияе на кода.

Dashboard (Live, акаунт `acct_1UmJusA0wL1SSeuB`) → Product catalog:

1. **Add product**: име `3DPrintingBG Build`; описание по желание (напр. „До 10 активни обяви“). Без снимка/годишна цена.
2. Pricing: Recurring, Standard pricing, **4,99 EUR**, Billing period **Monthly**, Per unit (licensed). Tax behavior: Unspecified. Запази. Без втора цена.
3. (изпълнено; ID-тата са по-горе) Копирай `price_…` на Build цената (и `prod_…`) и ми ги прати. Лимитът 10 се управлява от платформата — не се въвежда в Stripe (по желание metadata не е нужна; кодът чете лимита от каталога си).
4. Отвори `prod_Vnvux1oMGY90Xk` → Edit → Name: `3DPrintingBG Build Pro` → Save. Цената и product ID не се пипат.
5. Business: само погледни, че е 24,90 € monthly и Active. Без промяна.

Проверка след това (изпълнява се от мен, само четене): `scripts/production-launch-readonly.ps1 -Mode stripe` показва по една валидна цена за Build (499), Pro/Build Pro (990), Business (2490) и непроменени `price_1UmL0I…wwyAi5Hd`/`…vtiV4DS4`. Скриптът е обновен локално, за да приема и двете имена на Pro и да търси Build.

Rollback: Build цената не може да се изтрие след употреба; тук е неизползвана → архивирай цената, после продукта. Името на Pro се връща на „3DPrintingBG Pro“.

## B4. Група 2 — платформен webhook (ИЗПЪЛНЕНА, потвърдена)

**Актуално (ФАКТ):** изпълнена на 2026-12-16 след отделно одобрение на собственика, през Dashboard (Edit destination → All events, само отметка на осемте събития). Signing secret не е отварян, показван или променян. След записа API показва за `we_1UmxGyA0wL1SSeuBwTAEK9vH`: status enabled, API `2026-11-18.endive`, URL `…/api/stripe/live/platform`, **20 събития** = 12 стари + осемте нови (точно множеството от заданието). Connected `we_1UmxJmA0wL1SSeuBkX5M1sw2` (11 събития) и thin `ed_61Vw…` (8) — непроменени. Portal — непроменен.

Dashboard → Developers → Webhooks → `we_1UmxGyA0wL1SSeuBwTAEK9vH` (`…/api/stripe/live/platform`) → Update details/Select events. **Само добавяне** на:

`invoice.payment_action_required`, `customer.subscription.created`, `customer.subscription.pending_update_applied`, `customer.subscription.pending_update_expired`, `subscription_schedule.updated`, `subscription_schedule.released`, `subscription_schedule.canceled`, `subscription_schedule.completed`.

Преди (ФАКТ, 12): `checkout.session.completed/expired/async_payment_failed/async_payment_succeeded`, `payment_intent.payment_failed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated/deleted`, `application_fee.created/refunded/refund.updated`.
Очаквано след: същите 12 + 8 = **20**. Не се пипат URL, API версия `2026-11-18.endive`, signing secret, connected webhook `we_1UmxJmA0wL1SSeuBkX5M1sw2` и thin destination `ed_61Vw…`. Проверка: същият скрипт (брой и списък, `status: enabled`, непроменени останали). Rollback: премахни осемте събития. Рискът е нисък: приложението вече ги обработва, а без нови абонаменти Stripe няма какво да изпрати.

## B5. Права на runtime ключа (NOT TESTED)

Таблицата от т. 5 остава в сила. Не мога да чета реалните права: ключът е само във Vercel, а Stripe конекторът е към sandbox. Dashboard проверка (за собственика, ~3 мин): Developers → API keys → ключа, който е в `PRINTINGBG_STRIPE_LIVE_KEY` (разпознава се по последните 4 знака в Vercel → не го показвай никъде) → Edit permissions; сравни: Customers Write, Checkout Sessions Write, Subscriptions Write, Subscription Schedules Write, Invoices Write, Invoice Payments (ако е отделно) Read, Customer portal Write, Prices+Products Read, Account/Balance Read, Charges/PaymentIntents/Disputes Read, Application fees Read, плюс съществуващите Connect права. Не махай нищо. „Webhook Endpoints: Read“ не се използва от кода, но махането е отделно решение само след преглед. Без реални Checkout Sessions или фактури. Не се прави редакция или ротация без отделно одобрение.

## B6. Група 3 — Vercel Production env (ИЗПЪЛНЕНА)

**Актуално (ФАКТ):** след отделно одобрение на собственика добавена `PRINTINGBG_LIVE_BUILD_PRICE` (Production, Sensitive/Encrypted) със стойност `price_1UnNRbA0wL1SSeuBN02SE9Ay`. `vercel env ls production` я показва. Не е правен deployment: `vercel ls` не показва нов deployment, Production остава `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`; променливата влиза в сила при следващия deployment (I-C). Не съществуват и не са добавяни `PRINTINGBG_LIVE_PILOT_SHOPS`, `PRINTINGBG_BILLING_LIFECYCLE`, `PRINTINGBG_PLAN_NOTIFICATIONS`; payment flags не са пипани.

Само след проверена Build цена: `vercel env add PRINTINGBG_LIVE_BUILD_PRICE production` със стойност `price_…` (не тайна, но се въвежда през CLI, не се пише в чата). Не се прави deployment; променливата влиза в сила при следващия deployment (I-C). Всички payment flags остават `false`; не се създават `PRINTINGBG_LIVE_PILOT_SHOPS`, `BILLING_LIFECYCLE`, cron записи, оферти. Rollback: `vercel env rm PRINTINGBG_LIVE_BUILD_PRICE production`.
Ограничение: кодът чете `PRINTINGBG_LIVE_BUILD_PRICE` само за Build; докато не е зададена, офертата за Build остава неприложима (безопасно).

## B7. Customer Portal

ФАКТ (005I-A): `bpc_1UmwaTA0wL1SSeuBeX1E0eXu` — активен, cancel at_period_end, plan updates изключени. Приложението подава `return_url=/dashboard/subscription`. **Без промяна.**

## B8. Ръчни проверки за собственика (кратко)

1. **Resend**: resend.com → Domains → `3dprintingbg.com` = Verified (SPF и DKIM зелени); Settings/Billing → планът (Free = 100/ден, 3 000/месец) и Usage за месеца; API Keys → ключът има само Sending access.
2. **Vercel Pro**: Dashboard → Usage (функции, Active CPU, извиквания) и Settings → Billing → **Spend Management**: включен ли е лимит и действие при достигане (pause). Прати ми числата/екранна снимка без лични данни. Не включвай нищо платено.
3. **Maistorix**: **COMPLETED — OWNER CONFIRMED.** Старата webhook дестинация на 3DPrintingBG в Maistorix е изтрита, потвърдено от собственика; не са правени допълнителни проверки или действия (не е проверявано от мен).

Липсата на тези три не блокира Група 1–3.

## B9. Решения за 005I-C (само записани, не са имплементирани)

- `paid-order-email` — на 5 минути (лимит на партида се преразглежда; сега 5 → макс. 60/час).
- Известия за абонаменти (`notify`) — на 15 минути.
- `reconcile` — цел 15 минути, с оптимизиран праг на свежест вместо сегашните 20 ч (кодова промяна в `reconcileSubscriptions`, с ограничена партида и курсор).
- `limits` — цел 15 минути.
- Дневен read-only financial health summary.
- Мониторинг на `failed` известия и имейли.
- Timing-safe проверка на `CRON_SECRET` и в `expire-plans` (сега `!==`, без дължина).
- Ограничени партиди, курсор, lease и защита от застъпване; без нов платен инструмент; разходно ориентирано в рамките на Vercel Pro.
- Да се докаже дали регистриран cron може да се изпълни преди promotion (docs: само production deployment, при `--skip-domain` не е изяснено) и безопасността при това.
- Контролирани тестове на имейли само до адрес на собственика.

## B10. Резултат на тази фаза

| Елемент | Статус |
|---|---|
| Baseline и safety gates | PASS |
| Пълен каталог, без дубликати, Build липсва | PASS |
| Build 4,99 € създаден | **DONE** `prod_Vp1Ut8iFrYqEh9` / `price_1UnNRbA0wL1SSeuBN02SE9Ay` |
| Build Pro преименуван | **DONE** (ID-та непроменени) |
| Business потвърден | PASS (ФАКТ, непроменен) |
| Webhook 12 → 20 | **DONE**, проверено през API |
| Runtime права | NOT TESTED |
| `PRINTINGBG_LIVE_BUILD_PRICE` във Vercel | **DONE** (без deployment) |
| Maistorix | COMPLETED — OWNER CONFIRMED |
| Resend / Vercel usage | NOT TESTED (ръчно, т. B8) |
| Единствена локална промяна | `scripts/production-launch-readonly.mjs` (само четене; нови имена и Build проверка), `node --check` и реален run OK |
| Deployment, push, Live мутации, SQL, flags, cron, имейли, плащания, grace | няма |

Git: HEAD при предаване виж по-долу; remote `ef0b550`; Production deployment `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T` непроменен.

## B11. Следваща стъпка

Собственикът избира: (а) сам изпълнява B3 и праща `prod_…`/`price_…` на Build; или (б) одобрява да изпълня B3 през Dashboard в built-in браузъра (ще е нужно той да е влязъл с акаунта; пароли не въвеждам). После отделни одобрения за B4 и B6. След тях се дописват реалните ID-та и „след“ състоянието тук.

## B12. Финален статус

Групи 1–3 изпълнени и проверени. Финално състояние (ФАКТ): Build 4,99 € / Build Pro 9,90 € / Business 24,90 €; ID-тата на Pro и Business непроменени; platform webhook 20 събития; connected (11) и thin (8) непроменени; 0 одобрени оферти; 0 абонаменти; transition не е стартиран; без deployment, push, SQL, cron, имейли и плащания. Git: local HEAD = commit след този файл, remote `main` = `ef0b550`. Отворени и непроверени (не блокират 005I-C): правата на runtime ключа (B5), Resend и Vercel Spend Management (B8).

**Статус към края на 005I-B: READY FOR 005I-C** (след това 005I-C е изпълнена локално — вж. по-долу).


---

# 005I-C — Production Automation & Financial Reliability

Легенда: **PASS** (изпълнено и видяно), **FAIL**, **BLOCKED** (чака собственика), **NOT TESTED**. **MOCK** = изолиран тест с фалшив клиент; **REAL** = реален PostgreSQL (PGlite със Production-вярна основа) или реален Stripe Sandbox.

## C1. Изпълнително резюме

Локално е изграден надеждният слой за автоматизация: общ cron gate (fail-closed), нова reconciliation на състояние-базирани приоритети с лизинг/курсор/backoff, възстановяване на изгубен първи Checkout, имейл надеждност (отлагане при квота/429, dead-letter, recipient guard), read-only мониторинг на финансово здраве и график в `vercel.json`. **В Production не е променено нищо.** Миграцията `005i-01` е валидирана на PGlite и приложена в **Sandbox**, не в Production. Трите Dashboard проверки (Stripe, Resend, Vercel) са направени само за четене; Stripe намери **пропуск в правата** (C9). Нищо не е committed до края на тази сесия освен локалния commit в C14.

## C2. Имплементация

| Област | Какво е направено |
|---|---|
| Cron auth | `src/lib/cron/auth.ts` `cronGate()`: Bearer `CRON_SECRET`, SHA-256 дайджест + `timingSafeEqual`; 404 ако флагът е изключен или секретът липсва/<32 знака (преди проверка на auth); 401 при грешен; `Cache-Control: no-store`; нищо чувствително в отговор/лог. `expire-plans` ползва `legacy:true` (без флаг, липсващ секрет = 401) вместо старото `!==`. |
| Reconciliation | вж. C4. |
| Възстановяване на Checkout | `recoverCheckout()`: чака 10 мин (webhook-ът може да идва), до 3 дни, до 12 опита; проверява livemode, id, `printingbg_ref`, mode, клиент; `complete` → същият `syncSubscription` път (`apply_subscription_state` остава единствен писател); `expired` → затваря; `open` → чака. Права само от платена фактура — не се създават без потвърдено плащане. |
| Имейл | `src/lib/email-delivery.ts`: 429/квота/rate-limit → **отлагане без изгубен опит** (дневна → следващия UTC ден +5 мин; месечна → +6 ч; rate → +2 мин) и остатъкът от партидата не се опитва; 400/422 → permanent (dead-letter); друго → retry с backoff. `billing_email_sweep` dead-letter-ва зациклили в `sending` с 5 опита. Recipient guard `PRINTINGBG_EMAIL_ALLOWLIST` (празен/липсващ = без ограничение; при зададен — другите се **задържат**, не се пращат и не се маркират). |
| Мониторинг | `billing_health_summary()` (само агрегати) → `evaluateHealth()` (healthy/warning/critical/unavailable), `/api/cron/financial-health` (защитен, ден в Vercel logs) и `/admin/health` (само `super_admin`). |
| Webhook | неуспех/успех се записва best-effort в `billing_cron_runs` (task `webhook`) — запълва липсата на таблица за неуспешни webhooks. |
| DB-only маршрути | `billingDb()` — без Stripe повиквания (`billing()` прави 2 на всяко използване). `paid-order-email`, `limits`, `notify`, `financial-health` не викат Stripe. |

## C3. Променени файлове

Нови: `supabase/production/005i-01-automation-reliability.sql`, `005i-rollback.sql`, `src/lib/cron/auth.ts`, `src/lib/email-delivery.ts`, `src/lib/billing/health.ts`, `src/app/api/cron/financial-health/route.ts`, `src/app/admin/health/page.tsx`, `tests/005i-automation.test.mjs`, `tests/005i-automation-postgres.test.mjs`.
Променени: `vercel.json`, `src/lib/stripe.ts`, `src/lib/email.ts`, `src/lib/billing/{scheduler,subscription-state,webhook,paid-email-outbox}.ts`, `src/lib/plans/notifications.ts`, `src/app/api/cron/{billing-lifecycle,paid-order-email,plan-transition,expire-plans}/route.ts`, `tests/billing.test.mjs` (само зареждане на новия модул).

## C4. Графици (UTC, разместени) и алгоритъм на reconciliation

| Път | Cron | Поведение |
|---|---|---|
| `/api/cron/expire-plans` | `0 6 * * *` | legacy, непроменена логика |
| `/api/cron/paid-order-email` | `1-59/5 * * * *` | 404 докато `PRINTINGBG_ENABLE_PAID_EMAIL` не е `true` (+Live+`RESEND_API_KEY`) |
| `/api/cron/billing-lifecycle?task=notify` | `3-59/15 * * * *` | 404 докато `PRINTINGBG_BILLING_LIFECYCLE`≠`true` (и `PRINTINGBG_PLAN_NOTIFICATIONS` за доставката) |
| `...?task=reconcile` | `7-59/15 * * * *` | същото |
| `...?task=limits` | `11-59/15 * * * *` | същото |
| `/api/cron/financial-health` | `23 5 * * *` | 404 докато `PRINTINGBG_FINANCIAL_HEALTH`≠`true` |
| `plan-transition` | **не е регистриран** | 404 докато `PRINTINGBG_PLAN_TRANSITION` не е включен |

Не са сливани задачите: икономията е пренебрежима (виж C8), а отделните маршрути изолират отказите.

**Reconciliation (замества 20-часовия праг):** всеки ред има `reconcile_next_at`. Интервал по състояние (`billing_reconcile_interval`): 15 мин за рисковите (чакащ upgrade, past_due/unpaid/incomplete/paused, отворена/несъбираема фактура, `paid_until` изтекъл, plan change в процес); 1 ч за край на период ≤3 дни / cancel_at_period_end / насрочена промяна; 6 ч за здравите; 1 ден за приключили ≤7 дни; после никога. Claim: `billing_reconcile_claim(≤25)` — най-старо-дължимите първи, `FOR UPDATE SKIP LOCKED`, лизинг 5 мин (изтича при срив → пак се взима). Празна опашка = незабавен изход **без** Stripe заявка. Стабилен курсор = `reconcile_next_at`: обработеният ред отива в края на собствения си интервал → без глад. `syncSubscription(..., {skipIfUnchanged:true})` пропуска запис, ако съхраненото съвпада. Ключ на събитието `reconcile:<sub>:<ms>` — уникален за наблюдение (старият почасов ключ при 15-мин график би правил повторни „duplicate“ без `updated_at`, т.е. едни и същи редове завинаги). Неуспех → backoff 15 мин × 2^n до 6 ч, уважава `Retry-After`; Stripe 429/5xx/мрежа спира партидата и връща останалите **без** броене на неуспех (`billing_reconcile_release`). Никога не създава плащания, възстановявания, изплащания или трансфери (ключът няма такива права — C9).

## C5. Гаранции за сигурност и конкурентност

Fail-closed gate (липсващ/къс секрет = 404, не „отворено“); сравнение с постоянно време; без секрет в URL/лог/отговор; `no-store`; лизинги в БД; дублирани/паралелни извиквания безопасни (REAL Sandbox: 4 паралелни → 1 взема 3 реда, 3 вземат 0); `apply_subscription_state` остава единствен писател на права (идемпотентност по `billing_events`, наредба по `observed_ms` — тест за състезание изтичане/подновяване); флаговете за плащане остават изключени. **`--skip-domain` не гарантира, че cron няма да се изпълни** — затова новият код е безопасен и ако се задейства: всички нови маршрути са флаг-защитени и връщат 404, докато флаговете не са зададени (в Production са неналични: `PRINTINGBG_BILLING_LIFECYCLE`, `_FINANCIAL_HEALTH`, `_ENABLE_PAID_EMAIL` изключен), `expire-plans` е непроменена и идемпотентна.

Legacy/нов: `expire-plans` (дневен, по `plan_expires_at`) и `billing_lifecycle_cycle` (по абонаменти) не се припокриват — първият работи върху legacy плановете, вторият върху `billing_subscriptions`; в Production има 30 магазина `free`, 0 абонамента.

## C6. Мониторинг

Проследява: неуспели известия и имейли за поръчки, размер на опашката, най-стар чакащ, заседнали лизинги, провалени webhooks, грешки на reconcile, остарели/несъгласувани абонаменти, платени checkouts без поръчка, неуспешни/мълчащи cron задачи, последен успех. Праговете: опашка >30 мин = warning, >2 ч = critical; несъгласуван абонамент, изчерпано възстановяване, ≥3 последователни неуспеха = critical; задача, която е включена, но никога не е тичала = warning. Нива healthy/warning/critical/unavailable (липсваща/неуспешна справка = unavailable, не „healthy“). Отговорът съдържа само кодове и броячи — без имейли и Stripe идентификатори (тествано). Без автоматични финансови корекции.

## C7. Dashboard проверки

| Проверка | Статус | Резултат |
|---|---|---|
| Stripe Live runtime ключ (`rk_live_…t0js`, „3DPrintingBG Production Runtime“, създаден 2026-12-15, Access policy: None) | **PASS за четене, пропуск за запис** | Прочетено през Dashboard (форма „Edit“ само за преглед, затворена без запис; ключът не е показван/променян). 18 права: Accounts R, Accounts v2 R, Application Fees R, Balance R, Charges and Refunds R, **Checkout Sessions W**, Customer Configuration R, **Customer Portal W**, **Customers W**, Events R, Invoices R, **Merchant Configuration W**, Payment Disputes R, Payment Intents R, Prices R, Products R, Recipient Configuration R, **Subscriptions R**. Липсват Payouts/Transfers/Refunds-write → планировчикът не може да мести пари (**PASS**). |
| Сравнение с таблицата B5 | **FAIL (за бъдещи флагове)** | B5 изисква **Subscriptions: Write** и **Subscription Schedules: Write**. Реално: Subscriptions е само **Read**, а Schedules го няма. Reconciliation и възстановяване на Checkout (само четене) **работят**; Checkout и Portal също. Но отмяна в края на периода, upgrade/downgrade и график (`subscriptions.update`, `subscriptionSchedules.*`) в Live ще върнат 403. Блокира включване на `PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS` за промени на план — **не** блокира 005I-C. Не е променяно; нужно е отделно одобрение за редакция/ротация. |
| Resend (домейн, SPF/DKIM, план, използване, права на ключа) | **PASS за четене, с препоръки** (проверено 2026-12-16 със собственика влязъл; нищо не е променяно) | Домейн `3dprintingbg.com` **Verified** (Cloudflare, eu-west-1); DKIM `resend._domainkey` **Verified**; SPF (`send` TXT) и MX **Verified**; DMARC `p=none` (препоръчан, без статус). План **Free** (Transactional 3 000/мес, дневен лимит 100, 10 req/s), без платежен метод, без фактури; pay-as-you-go е платена добавка — не е включвана. Един API ключ „3d-printing-marketplace-new“ с **Full access**, ползван преди 1 ден. Домейнът още праща през legacy инфраструктура (предложение „Resend Forge“ — не е активирано, не е нужно). Последни имейли: доставени към тестови адреси на собственика/тестов получател и **bounced** към `*@fixture.invalid` от стари тестове; реални клиентски имейли няма. Числата за използване не се изобразиха в текста на страницата — **NOT TESTED** (ползвана квота). Препоръки (без действие сега): да се създаде отделен ключ „sending access“ само за домейна (изисква одобрение), да се повиши DMARC след наблюдение. |
| Vercel Pro (екип, цикъл, използване, Spend Management) | **PASS за четене, с препоръки** (проверено 2026-12-16 със собственика влязъл; нищо не е променяно, бутонът „Disable Cron Jobs“ не е докосван) | Екип „Boogy“ (`boogy1`), план **Pro**, активен, цикъл **3 дек 2026 – 3 яну 2027**, платежна карта на файл. Включен кредит за инфраструктура **$4,60 / $20,00** изразходвани; очаквана фактура $20,00 (места и добавки). Над кредита се таксува по използване. **Spend Management:** 1 бюджет „All Metered Resources“ **$0 / $200**. Cron Jobs в проекта: регистриран е само `/api/cron/expire-plans` (`0 6 * * *` UTC); крон страницата предупреждава, че Cron Jobs са deprecated в полза на Schedules (миграция не е нужна за този етап). 2FA за акаунта не е включена — препоръка. Препоръка за разходите: ≈17 340 извиквания/30 дни са пренебрежими спрямо оставащия кредит $15,40; бюджетът $200 е достатъчна защита, **не се променя**. Проверка на регистрацията и реалните изпълнения на новите кронове е възможна едва след Gate 2/3 (**NOT TESTED**). |

## C8. Използване и цена

Извиквания за 30 дни: paid-email 8 640; notify/reconcile/limits по 2 880 (8 640); expire-plans 30; financial-health 30 → **17 340**. При $0,60 на милион ≈ $0,01. Active CPU е незначителен: празна опашка излиза веднага без Stripe/мрежа. Лимитите на Resend (Free: 3 000/месец, 100/ден) се пазят от отлагането при квота; към момента 0 имейла.

## C9. Миграции

`005i-01-automation-reliability.sql`: добавъчна, транзакционна, пази се с `printingbg.supabase_project_ref`=`gyzjiwuaczfjrkztwjzm` и липса на `billing_sandbox`; нови колони с default, индекси, таблица `billing_cron_runs` с RLS (само `service_role` SELECT), функции с EXECUTE само за `service_role`, post-проверки. Идемпотентна (двойно изпълнение = без промяна — тествано). Rollback `005i-rollback.sql`: премахва само новите функции, **запазва** таблиците/колоните и данните; спира само новата автоматизация — съществуващите финансови операции и webhook-ът продължават. **Не е изпълнявана в Production.** Приложена в Sandbox (REAL).

## C10. Резултати от тестовете

| Тест | Тип | Статус |
|---|---|---|
| `tsc --noEmit` | — | **PASS** |
| `eslint .` | — | **PASS** (0 грешки; едно предупреждение поправено след това) |
| `next build` (Sandbox env) | — | **PASS**, новите маршрути са в списъка |
| Целият пакет `node --test tests/*.test.mjs` | MOCK+REAL | **PASS** — 116 теста, 108 минават, 0 неуспешни, 8 пропуснати (SEO, ограничение отпреди) |
| `tests/005i-automation.test.mjs` (10) — gate (липсващ/къс/грешен секрет, флаг изключен, no-store, legacy), класификация на имейл грешки и guard, плановите и платените имейл работници (квота, permanent, transient, guard), здраве (нива/PII), reconcile (празна опашка без Stripe, пропускане на непроменено, уникални ключове, 429 с Retry-After и освобождаване, изолиране на отказ), възстановяване на Checkout | **MOCK** (фалшива БД/Stripe/транспорт) | **PASS** |
| `tests/005i-automation-postgres.test.mjs` (1 сценарий) — guard, идемпотентност, интервали по състояние, claim (граници, най-старо първо, без глад), лизинг и изтичане, finish/backoff/Retry-After/release, прозорци на възстановяване, defer без загубен опит, sweep, cron log, точност на health summary, състезание изтичане/подновяване, привилегии/RLS, граceният период не е стартиран | **REAL** PostgreSQL (PGlite, 005H основа) | **PASS** |
| Sandbox: `005i-01` приложена | **REAL** | **PASS** |
| Sandbox: 401/404 за всеки маршрут (без/грешен секрет; flag-off 404) | **REAL** локален сървър | **PASS** |
| Sandbox: 4 паралелни reconcile при 3 дължими реда | **REAL** | **PASS** (3+0+0+0, без лизинг/неуспех) |
| Sandbox: промяна в Stripe без webhook → reconcile я прилага | **REAL** Stripe Sandbox | **PASS** (cancel_at_period_end → true и обратно) |
| Sandbox: изгубен първи Checkout → възстановен без webhook | **REAL** (локалният ред изтрит в Sandbox БД) | **PASS** (права и покупка-известие възстановени от платената фактура) |
| Resend 429/квота при реален Resend | — | **NOT TESTED** (само MOCK; без реални имейли) |
| Реален планиран Vercel cron / `--skip-domain` поведение | — | **NOT TESTED** (възможно само след Gate 2/3) |
| Реален имейл до собствен адрес с guard | — | **NOT TESTED** (изисква одобрение) |
| Production SQL / deploy / push | — | **NOT DONE** (изискват одобрение) |

## C11. Ограничения

Idempotency прозорецът на Resend не е в документацията (кодът допуска ≈24 ч). Точните имена на Dashboard права за Schedules не са документирани; реалният ключ няма такива. `billing_health_summary` проверява платени checkouts без поръчка по `orders.stripe_payment_intent_id` — валидирано на основата, не на Production. Webhook неуспехите се виждат само докато записът в `billing_cron_runs` успява (best-effort). Cron в Vercel е „legacy“ и без повторен опит.

## C12. Git, Production, env

Git: локален commit върху `redesign/mission-005a-premium-minimal` (HEAD при старт `c9ff974`; нов commit `91ab343`). Remote `main` непроменен `ef0b550`. Production deployment: `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T` (код `b535e60`), непроменен. Env в Production: **без промяна от 005I-C**; ще трябват при Gate 1 `PRINTINGBG_BILLING_LIFECYCLE=true`, `PRINTINGBG_FINANCIAL_HEALTH=true`, по желание `PRINTINGBG_PLAN_NOTIFICATIONS=true`, и за контролиран имейл тест `PRINTINGBG_EMAIL_ALLOWLIST=<собствен адрес>`. Остават изключени: `_ENABLE_LIVE_SUBSCRIPTIONS`, `_CARD`, `_CONNECT`, `_CREDITS`, `_ENABLE_PAID_EMAIL`, `PRINTINGBG_PLAN_TRANSITION`.

## C13. Gates (нищо от тях не е изпълнено)

1. **Gate 1 — подготовка на Production:** пресен бекъп; `005i-01` през защитената процедура (`production-migrate.mjs`, проект `gyzjiwuaczfjrkztwjzm`); env промени по C12 (флаговете за автоматизация, не за плащане); цена ≈ $0,01/мес.
2. **Gate 2 — тъмен deploy:** `vercel deploy --prod --skip-domain`. Безопасен и ако cron се задейства (C5).
3. **Gate 3 — промоция и валидация:** промоция; проверка в Vercel, че кроновете са регистрирани и се изпълняват по график (ръчно извикване **не** е доказателство); `financial-health` = healthy; празни опашки; без имейл/плащане.
4. **Gate 4 — GitHub fast-forward** на `main` (без force).
Rollback: Instant Rollback към `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T` + `005i-rollback.sql` (спира само автоматизацията; webhook и съществуващи операции продължават).

## C14. Статус и следваща стъпка

**Статус: READY FOR PRODUCTION APPROVAL за Gate 1–3 (автоматизация без плащания).** Остават за собственика: (1) решение за правата на runtime ключа (добавяне на Subscriptions Write и Subscription Schedules, или отлагане, докато не се включват промени на план) — не пречи на Gate 1–3; (2) изрично одобрение на Gate 1. Кодът и миграцията са готови и тествани локално/в Sandbox. Dashboard проверките не откриха блокер за Gate 1–3.


## C15. Gate 1 — изпълнен (одобрен от собственика, 2026-12-16)

Условия на одобрението: свеж backup с проверка, съвместимост с текущия deployment, само `005i-01`, проверка на RLS/права/данни, флагове `BILLING_LIFECYCLE` и `FINANCIAL_HEALTH` **не** се включват преди доказване при dark deployment, плащания/`PLAN_NOTIFICATIONS`/`PAID_EMAIL`/`PLAN_TRANSITION` изключени, без промени по Stripe права, deployment, push, имейли, Spend Management, платени услуги.

| Стъпка | Резултат |
|---|---|
| Backup | `D:\printingbg-recovery\backups\pre-005i-sql-20261216-213739` (EFS криптирана, празна преди това), през `production-launch-readonly.ps1 -Mode backup` (проект `gyzjiwuaczfjrkztwjzm`, Postgres 17.6, read-only, TLS проверен със Supabase root CA, `pg_dump` 18.7). SHA-256 на `database.dump`: `b1b059a2b7925db22bb0deceefbcedf9423ec7c83678e03e67828ab1389ea0cd` — **съвпада** с изчисления независимо; `pg_restore --list` чете архива (1242 записа вкл. политики, функции, тригери; няма липсващи таблици). Броячи: 72 потребители/профила, 30 магазина, 72 обяви, 21 поръчки/23 реда, 2 кредитни транзакции, 319 обекта. Git при backup: `9f9c176`. **PASS.** (Пълно restore-упражнение не е правено сега — **NOT TESTED**; предишно има в `production-backup-restore-report.md`.) |
| Съвместимост с deployment `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T` (код `b535e60`) | Миграцията само **добавя**: 6 колони с default/NULL към `billing_subscriptions`, 3 към `billing_checkouts`, нова таблица, 11 нови функции. Не променя и не заменя съществуващ обект; старият код не ги ползва. След прилагането публичните `/`, `/listings`, `/plans`, `/stores`, `/sitemap.xml` връщат 200 и `paid-order-email` без секрет — 401 (непроменено). **PASS.** |
| Прилагане | Само `005i-01-automation-reliability.sql` (SHA-256 на файла `b09eb355341b3103cfb8cf8aa8f28facf86df205c93e3bbe736160033c580f0a`) през `scripts/production-migrate.mjs` (проверен проект, `verify-full`, една транзакция, вградени post-проверки). Резултат: `COMMIT`, „Migration applied successfully“. **PASS.** |
| Целост на данните | Отпечатък (брой + MD5 на всеки ред) преди и след: `profiles` 72, `shops` 30, `listings` 72, `orders` 21, `order_items` 23, `credit_transactions` 2, `billing_live_offers` 4, `plan_transition` 1, плюс празните `billing_checkouts/subscriptions/plan_changes/plan_notifications` — **идентични**. Политики 43→43, тригери 32→32, функции 103→114 (+11), таблици 37→38 (+1), колони на `billing_subscriptions` 29→35. **PASS.** |
| RLS и права | `billing_cron_runs`: RLS **включен**; `anon`/`authenticated` без SELECT; `service_role` SELECT; 0 редове. Всичките 11 нови функции: `anon` и `authenticated` **нямат** EXECUTE, `service_role` има. Няма таблица без RLS (0). **PASS.** |
| Invariants | 0 абонаменти, 0 checkouts, 0 одобрени оферти, 30/30 магазина `free` (0 платени), `plan_transition.started_at = null` (гратисният период не е започнал). `billing_health_summary()` изпълнена срещу реалната схема: всички броячи 0 (потвърждава и колоната `orders.stripe_payment_intent_id`). **PASS.** |
| Env подготовка | **Няма промяна в Vercel.** Всички нови флагове са липсващи = изключени, а изричното им задаване `false` не добавя защита. Днешно състояние: `CRON_SECRET` е наличен; липсват `PRINTINGBG_BILLING_LIFECYCLE`, `PRINTINGBG_FINANCIAL_HEALTH`, `PRINTINGBG_PLAN_NOTIFICATIONS`, `PRINTINGBG_PLAN_TRANSITION`, `PRINTINGBG_EMAIL_ALLOWLIST`; `PRINTINGBG_ENABLE_PAID_EMAIL` и плащанията са `false`. Подготвен списък за по-късно (не се изпълнява сега): след доказана безопасност при dark deployment — `PRINTINGBG_BILLING_LIFECYCLE=true`, `PRINTINGBG_FINANCIAL_HEALTH=true`; `PLAN_NOTIFICATIONS`/`PAID_EMAIL` — само с отделно одобрение и `PRINTINGBG_EMAIL_ALLOWLIST` за контролиран тест. |
| Не е правено | deployment, promotion, push, имейли, плащания, промени по Stripe права/Spend Management, платени услуги. |

**Rollback на Gate 1:** `supabase/production/005i-rollback.sql` (премахва само новите функции; таблиците/колоните остават, нищо не ги ползва). Не е изпълняван. Backup по-горе е точка за възстановяване.

**Gate 2 (за одобрение, не е изпълнен):** `vercel deploy --prod --skip-domain` от commit `9f9c176`+ (чисто работно копие), без промоция. Доказване на безопасност при dark deployment, преди включване на флаговете: (а) build успешен и `vercel.json` кроновете се регистрират с новия deployment; (б) deployment-ът зад SSO защита → ръчни извиквания с Bearer към dark URL: всичките нови маршрути връщат 404 при липсващи флагове, 401 при грешен секрет за `expire-plans`; (в) `www` остава на `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`. Известен риск: след `--skip-domain` Vercel може да изпълни кроновете и на новия deployment — безопасно, защото флаговете са изключени (404). Rollback: не се промоутва; deployment-ът може да се остави неизползван.


## C16. Gate 2 — изпълнен (одобрен от собственика, 2026-12-16)

`vercel deploy --prod --skip-domain` от чисто работно копие, Git `41150b3` (код като в `91ab343`; по-късните commits са само отчетът). Без промоция, без промяна на env, без push.

- Deployment: **`dpl_2yjqiJoguqhGzTzoViM7bT7sQzGH`**, `https://3dprinting-marketplace-1wta2r1x5-boogy1.vercel.app` (зад Vercel SSO защита), статус **Ready**, target production, региони `fra1`.
- `www.3dprintingbg.com` остава на **`dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`** (потвърдено с `vercel inspect www.3dprintingbg.com`); публичните страници връщат 200.
- Rollback на кода: не се промоутва; предишният deployment продължава да обслужва `www`. Новият може да се остави неизползван.

Доказване на безопасност при dark deployment (REAL, срещу действителния deployment с реалния Production env, през `vercel curl`, който минава SSO защитата; без Bearer секрет — тайната не е ползвана):

| Заявка към dark deployment | Резултат |
|---|---|
| `/api/cron/billing-lifecycle?task=reconcile` / `limits` / `notify` | **404** `{"error":"Not found"}` (флагът `BILLING_LIFECYCLE` липсва) — PASS |
| `/api/cron/financial-health` | **404** (флагът `FINANCIAL_HEALTH` липсва) — PASS |
| `/api/cron/paid-order-email` | **404** (`PAID_EMAIL` изключен) — PASS |
| `/api/cron/plan-transition` | **404** — PASS |
| `/api/cron/expire-plans` без секрет | **401** `{"error":"Unauthorized"}` (legacy, fail-closed) — PASS |
| Страници (`/`, `/plans`) | **403** „Този код не е лицензиран за този домейн“ — съществуваща защита на приложението за непознат хост (същото поведение като при предишния dark deployment), не регресия; `www` не е засегнат. |

Значение: дори Vercel да изпълни кроновете на този deployment (`--skip-domain` не го изключва), всичко нововключено връща 404 и не прави нищо, а `expire-plans` е непроменен и защитен. С празни опашки и без флагове не се правят Stripe или Resend заявки.

**Не доказано (NOT TESTED):** че 6-те крона са регистрирани за новия deployment — Vercel показва кроновете на проекта само от текущия production deployment (в момента още е регистриран само `expire-plans`); регистрацията и реалните планирани изпълнения се проверяват след промоция (Gate 3), не с ръчно извикване.

**Gate 3 (за одобрение, не е изпълнен):**
1. Промоция `vercel promote dpl_2yjqiJoguqhGzTzoViM7bT7sQzGH` → `www`. Веднага след нея: публични страници 200; кроновете се регистрират (Dashboard → Cron Jobs: 6 реда); `expire-plans` на 06:00 UTC; новите връщат 404 (флагове още изключени) — т.е. първо се доказва, че промоцията не променя поведението.
2. След това, като отделни стъпки с твоето потвърждение: `PRINTINGBG_BILLING_LIFECYCLE=true` и `PRINTINGBG_FINANCIAL_HEALTH=true` (променя Vercel env и изисква нов deployment/промоция, защото env се чете при старт на новия deployment) → проверка в Vercel Logs, че `notify`/`reconcile`/`limits` тичат на 15 мин с празни опашки без Stripe/Resend заявки, и че `financial-health` върне `healthy`.
3. `PLAN_NOTIFICATIONS`, `PAID_EMAIL`, `PLAN_TRANSITION` и плащанията остават изключени.
**Rollback на промоцията:** `vercel promote dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T` (Instant Rollback); при проблем с автоматизацията — премахване на двата флага (липсващ флаг = 404) и/или `005i-rollback.sql`.


## C17. Gate 3, стъпка 1 — промоция (одобрена от собственика, 2026-12-16)

`vercel promote dpl_2yjqiJoguqhGzTzoViM7bT7sQzGH` → **успешно** (2 s). `www.3dprintingbg.com` вече е на този deployment (`vercel inspect www.3dprintingbg.com`). Предишен deployment за rollback: `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`. Env **непроменен** (всички нови флагове липсват).

| Проверка | Резултат |
|---|---|
| Публични страници на `www`: `/`, `/listings`, `/plans`, `/stores`, `/sitemap.xml` | **200** — PASS |
| `www` `paid-order-email`, `billing-lifecycle?task=reconcile`, `financial-health`, `plan-transition` (без секрет) | **404** — PASS (флагове изключени) |
| `www` `expire-plans` без секрет | **401** — PASS |
| Регистрация в Vercel Dashboard → Cron Jobs | **6 активни реда**, UTC: `expire-plans` `0 6 * * *`; `paid-order-email` `1-59/5 * * * *`; `billing-lifecycle?task=notify` `3-59/15`; `?task=reconcile` `7-59/15`; `?task=limits` `11-59/15`; `financial-health` `23 5 * * *`. `plan-transition` **не** е регистриран. Статус Active; „Disable Cron Jobs“ не е докосван — PASS |
| **Реално планирано изпълнение** (Vercel Logs, без наша заявка по това време): `19:48:08Z` `billing-lifecycle` (notify, график :48), `19:51:16Z` `paid-order-email` (график :51), `19:52:31Z` `billing-lifecycle` (reconcile, график :52) — всички **404**, в рамките на секунди от графика | **PASS** — доказва, че Vercel изпълнява новите кронове и че флаговете ги правят безвредни |
| Заявки към Stripe/Resend/БД от тези изпълнения | Няма — отговорът 404 се връща преди каквато и да е работа (gate преди логиката) |

Забележка: числото „Invocations“ в Dashboard включва и моите ръчни проверки от Gate 2 към същите пътища; за доказателство важат редовете в Logs по-горе.

**Следва (отделно потвърждение, не е изпълнено):** включване на автоматизацията по стъпки, всяка със собствена проверка:
1. Добавяне на `PRINTINGBG_BILLING_LIFECYCLE=true` в Vercel Production env (чувствителна стойност не е нужна). Env се чете от нов deployment, затова: нов `vercel deploy --prod --skip-domain` → проверка на dark deployment със същите заявки (с Bearer секрет няма да се подава от мен — валидирането е през Logs на планираните извиквания след промоция) → `vercel promote`. Очаквано: `notify`/`reconcile`/`limits` тичат на 15 мин, `claimed:0`, без Stripe/Resend заявки; в `billing_cron_runs` се появяват редове.
2. След това `PRINTINGBG_FINANCIAL_HEALTH=true` по същия начин → дневният отчет `healthy`.
3. `PLAN_NOTIFICATIONS`, `PAID_EMAIL`, `PLAN_TRANSITION`, плащания — остават изключени.
Rollback на всяка стъпка: премахване на флага + повторно промоутване (липсващ флаг = 404), или `vercel promote dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`.


## C18. Gate 3, стъпка 2 — активиране на `PRINTINGBG_BILLING_LIFECYCLE` (одобрена, 2026-12-16)

**Baseline преди промяната (REAL, read-only):** `www` на `dpl_2yjqiJoguqhGzTzoViM7bT7sQzGH`; отпечатъкът на `profiles`, `shops`, `listings`, `orders`, `order_items`, `credit_transactions`, `billing_*`, `plan_notifications`, `billing_live_offers`, `plan_transition` — идентичен с този преди миграцията; 30 магазина `free`, 0 абонамента/checkouts, `started_at = null`; `paid-order-email`, `financial-health`, `plan-transition` на `www` — 404; `expire-plans` — 401. Safety флаговете (`_ENABLE_LIVE_SUBSCRIPTIONS/_CARD/_CONNECT/_CREDITS`, `_ENABLE_PAID_EMAIL`) са непроменени в Vercel (възраст 1 ден); `PLAN_NOTIFICATIONS`, `PLAN_TRANSITION`, `FINANCIAL_HEALTH` — не съществуват.

**Действие:** добавена е единствено `PRINTINGBG_BILLING_LIFECYCLE=true` (Production, `vercel env add`). Нов dark deployment `vercel deploy --prod --skip-domain` → **`dpl_FiMUMX1nbRJeQU8PeKcUxwiRgGHL`** (Ready, Git `41150b3`+ отчет).

**Dark валидация (REAL, `vercel curl` с грешен Bearer):** `billing-lifecycle?task=reconcile|limits|notify|bogus` и без task → **401** (преди: 404 — флагът е активен и gate затворен); `financial-health`, `paid-order-email`, `plan-transition` → **404**; `expire-plans` → **401**. PASS. Само след това: `vercel promote dpl_FiMUMX1nbRJeQU8PeKcUxwiRgGHL` → успешно; публични страници `/`, `/listings`, `/plans`, `/stores`, `/sitemap.xml` → **200**.

**Планирани изпълнения (Vercel Logs на новия deployment, всичките на реалния график, UTC; няма наши заявки по това време):**

| Задача | Изпълнения | Статус |
|---|---|---|
| reconcile (:07/:22/:37/:52) | 20:07:31, 20:22:31 | 200, 200 |
| limits (:11/:26/:41/:56) | 20:11:23, 20:26:23 | 200, 200 |
| notify (:03/:18/:33/:48) | 20:18:08, 20:33:08 | 200, 200 |
| paid-order-email (на 5 мин) | 20:06:16 … 20:26:16 | 404 (флагът изключен — очаквано) |

Грешки (`level:error`) в логовете на deployment-а: **0**. Изпълнението на `notify` в 20:03 не е видимо в логовете (не е доказано дали е пропуснато — Vercel crons са best effort без повторен опит); не засяга критерия (две последователни реални изпълнения от всяка задача са налице).

**`billing_cron_runs` (REAL, Production, read-only):** `reconcile` runs=2, последен успех 20:22:32, неуспехи 0, статистика `claimed:0, checked:0, failed:0, throttled:false, recovered:0`; `limits` runs=2, последен успех 20:26:23, неуспехи 0, `hidden:0, reminders:0`. `notify` **не** записва ред по дизайн, докато `PLAN_NOTIFICATIONS` е изключен (доставката е изключена, няма работа за проследяване) — отговорът е 200 без действие.

**Данни след активирането (REAL):** отпечатъкът (брой + MD5 на всеки ред) на всички изброени таблици — **идентичен** с този преди миграцията и преди активирането (потребители, магазини, обяви, поръчки, редове на поръчки, кредитни транзакции, абонаменти, checkouts, plan changes, известия, оферти, plan_transition). Политики 43, тригери 32, функции 114, таблици 38, таблици без RLS 0; гратисният период не е започнал. **PASS.**

**Stripe:** при празна опашка `reconcile` излиза преди да създаде Stripe клиент (`claimed:0`, тествано и в Sandbox). Stripe Dashboard → Workbench → API requests (филтър POST/DELETE): последните записващи заявки са от 005I-B (21:00–21:01 EET); **нито една след промоцията**. GET заявките не са преглеждани (филтърът по подразбиране ги скрива) — **частично потвърдено**; косвено доказателство: `claimed:0` и кодов път без Stripe повиквания за `limits`/`notify`.

**Resend:** Emails → най-новите писма са отпреди 1 ден; **нови писма няма**. `PLAN_NOTIFICATIONS` и `PAID_EMAIL` са изключени, опашките са празни. **PASS.**

**Регресии:** публичните страници — 200; cron защитите — както по-горе. Основни потребителски функции (вход, поръчка, публикуване на обява) **не са тествани ръчно** в Production в тази стъпка (NOT TESTED) — кодът извън cron маршрутите не е променян спрямо Gate 2, а данните са непроменени.

**Rollback (не е нужен):** премахване на `PRINTINGBG_BILLING_LIFECYCLE` + нов deployment/promote (липсващ флаг = 404), или `vercel promote dpl_2yjqiJoguqhGzTzoViM7bT7sQzGH` (флаг, ако е премахнат) / `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`.

**Следващо одобрение — `PRINTINGBG_FINANCIAL_HEALTH=true`:** същата процедура (env → dark deployment → проверка: `financial-health` без/с грешен секрет → 401 вместо 404, останалото непроменено → promote). Очаквано: дневен крон 05:23 UTC връща `healthy` (празни опашки; `reconcile`/`limits` със скорошен успех; `notify` не е очакван, докато `PLAN_NOTIFICATIONS` е изключен). Ако искаш да видиш отчета по-рано от 05:23 UTC, с твое одобрение мога веднъж да го извикам ръчно — но това изисква `CRON_SECRET`, което не ползвам; затова отчетът се потвърждава от Vercel Logs на планираното изпълнение или от `/admin/health` след вход като super_admin. Рисковете са малки: DB-only, без Stripe/Resend, без запис освен ред в `billing_cron_runs`.


## C19. Gate 3, стъпка 3 — активиране на `PRINTINGBG_FINANCIAL_HEALTH` (одобрена, 2026-12-16)

**Baseline:** данните идентични с отпечатъка преди миграцията (REAL, read-only). **Действие:** добавена само `PRINTINGBG_FINANCIAL_HEALTH=true` (Production) → dark deployment **`dpl_BF1KLybtpnCBXMq9VyJMVPtn8pY9`** (Ready). **Dark валидация** (`vercel curl`, грешен Bearer): `financial-health` **401** (преди 404 → флагът е активен, gate затворен); `billing-lifecycle` 401; `paid-order-email` и `plan-transition` **404**; `expire-plans` 401 — PASS. Промоция успешна; `/`, `/listings`, `/plans`, `/stores`, `/sitemap.xml` → **200**; `paid-order-email`/`plan-transition` на `www` → 404.

**Здравен отчет (REAL данни, същата логика):** `billing_health_summary()` е извикана срещу Production и оценена с `evaluateHealth()` (с реалните флагове) → **`healthy`**, 0 проблема; всички броячи 0; `reconcile` runs=3, `limits` runs=2, последен успех преди 147/815 s, 0 последователни неуспеха. Това е локална оценка на същия код, не отговорът на HTTP маршрута (изисква `CRON_SECRET`, който не ползвам).

**Непрекъснатост след промоцията (Vercel Logs на новия deployment):** планирани изпълнения `billing-lifecycle` 20:41:23 (limits) и 20:48:08 (notify) → **200**; `paid-order-email` на 5 мин → 404 (изключен); грешки в логовете: **0**.

**Все още NOT TESTED:** първото планирано изпълнение на `financial-health` (05:23 UTC на 2026-12-17) — очаквано 200 `healthy`; потвърждава се от Vercel Logs/`billing_cron_runs` (ред `health`) или от `/admin/health` (super_admin). Основни потребителски функции в Production не са тествани ръчно.

**Състояние на флаговете в Production сега:** `BILLING_LIFECYCLE=true`, `FINANCIAL_HEALTH=true`; всички payment флагове, `PLAN_NOTIFICATIONS`, `PAID_EMAIL`, `PLAN_TRANSITION` — изключени/липсват. Stripe права, Spend Management, платени услуги — непроменени. Без push. **Rollback:** премахване на съответния флаг + deployment/promote, или `vercel promote dpl_FiMUMX1nbRJeQU8PeKcUxwiRgGHL` (само lifecycle) / `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`.

**Следващи стъпки за собственика (извън 005I-C):** (1) да реши за правата на Stripe runtime ключа (Subscriptions Write + Schedules) преди промени на план; (2) GitHub fast-forward на `main` (Gate 4) — не е изпълнен; (3) включване на `PLAN_NOTIFICATIONS`/`PAID_EMAIL` само след отделно одобрение и контролиран тест с `PRINTINGBG_EMAIL_ALLOWLIST`.


## C20. Gate 4 — GitHub fast-forward (одобрен от собственика, 2026-12-16)

Преди push: `origin/main` = `ef0b550` (потвърдено с `git fetch` и `git ls-remote`), локалният HEAD `7e1c8fe` е негов наследник (fast-forward възможен), 15 commits, работното копие чисто. Сканиране на добавения diff за тайни (`sk_/rk_live_`, `sk_test_`, `whsec_`, Resend ключ, connection string с парола, JWT): единственото съвпадение е текстът `sk_live_` в прозата на отчета (без стойност) — няма тайни. `git push origin HEAD:main` (без `--force`) → `ef0b550..7e1c8fe`; `git ls-remote` потвърждава `main = 7e1c8fee74d1eacbcf9979f8a345c49f820f21c8`. Автоматичен deploy остава изключен (`vercel.json` `git.deploymentEnabled.main=false`), т.е. push не пуска deployment. Production работи на `dpl_BF1KLybtpnCBXMq9VyJMVPtn8pY9`, чийто код съвпада с `main`, освен по-късни commits само на отчета (docs).

Бележка за реда: проверката за тайни и push бяха в една команда, т.е. сканирането не беше преди push; резултатът е чист, затова няма последици.

Този запис (C20) и обновеният заглавен статус са само локален docs commit след push (не са на `main`, докато собственикът не поиска нов fast-forward).


---

# 005I-D — Финална готовност за монетизация (2026-12-16)

Статус: локална разработка и документи. **Няма** Production deployment, SQL, промяна на Stripe права, push, имейли, плащания или активиране на Connect/абонаменти/гратисен период.

## D1. Stripe Connect UX — причина и корекция

**Причина (потвърдена в кода):** панелът „Плащания с карта от купувачи“ в `src/app/dashboard/settings/page.tsx` четеше само колони на магазина и **винаги** показваше активен бутон „Свържи се със Stripe“. Натискането му викаше `POST /api/stripe/connect/onboard`, който в Live прави `check(livePilotAllows(...), 403)` без собствено съобщение — `check` връща подразбиращото „Невалидни платежни данни.“. UI не знаеше нито флага `PRINTINGBG_ENABLE_LIVE_CONNECT`, нито пилотния списък, затова изглеждаше като грешка на потребителя, а не като „функцията още не е пусната“.

**Корекция (локална):**
- `src/lib/billing/connect-status.ts` — чиста логика: `connectAvailability` (disabled / pilot_restricted / open; Sandbox е винаги open), `assertConnectOpen` (403 със собствено съобщение), `accountState` (карта на реалното състояние на Stripe v2 акаунта), `canStartOnboarding`.
- `GET /api/stripe/connect/status` — нов, само за четене; докато функцията е изключена или магазинът е извън пилота, **не се прави нито една Stripe заявка**. С акаунт и потвърдени `charges/payouts` от webhook — също без Stripe заявка. Иначе 1 четене на v2 акаунта; грешка на Stripe → `config_error` с общо съобщение (без изтичане на детайли).
- `onboard` и `dashboard` маршрутите използват `assertConnectOpen` (вече и „Stripe табло“ е заключено при disabled/pilot; Live таблото сочи към `dashboard.stripe.com/dashboard`, не към `/test/`).
- Панелът показва 8 състояния: `disabled` („Картовите плащания предстоят.“, без бутон), `pilot_restricted` (поетапно, без бутон), `not_connected` (бутон „Свържи се със Stripe“), `onboarding_incomplete` и `info_required` (бутон „Довърши регистрацията“), `verification_pending` (само информация), `enabled`, `config_error`. Дизайнът е същият Premium Minimal (същите токени и `buttonClass`).
- Connect **не е активиран**; флаговете в Production не са пипани. Ефектът във Production се вижда след бъдещ deployment, не сега.

**Тест:** `tests/005i-connect-status.test.mjs` (4 теста) + `tests/billing.test.mjs` — 21/21 pass. `tsc --noEmit` и `eslint` на променените файлове — чисти. Реалният визуален вид на панела **не е проверен в браузър** (NOT TESTED visually).

## D2. Stripe права — минимален списък за ЕДНО одобрение

Източник: одит на всички Stripe извиквания в `src/` (grep) + Stripe документация за restricted keys (`docs.stripe.com/keys/restricted-api-keys`: GET→read, POST/DELETE→write) + референция на правата (`docs.stripe.com/stripe-apps/reference/permissions`). Текущият Live runtime ключ (`rk_live_…t0js`, 18 права) е в началото на мисията. **Не се иска `sk_live_`, не се искат Refunds/Transfers/Payouts права.**

| Операция в кода | Нужно право | Сега | Предложение |
|---|---|---|---|
| `subscriptions.update` (отказ в края на периода, смяна на цена при надграждане) | Subscriptions | Read | **Write** |
| `subscriptionSchedules.create/update/release/retrieve` (понижаване в края на периода) | Не е посочено отделно право в референцията; най-вероятно под Subscriptions | — | **Покрива се от Subscriptions Write — да се потвърди в sandbox** (виж забележка) |
| `invoices.createPreview` (проверка на сума при надграждане) | POST → по правилото на Stripe е write; в референцията няма изрично правило за `create_preview` | Invoices Read | **Първо sandbox тест с Read; ако е 403 → Invoices Write** (ширше право: създаване/финализиране/плащане/анулиране на фактури) |
| `checkout.sessions.create/expire`, `billingPortal.sessions.create`, `customers.create` | Checkout Sessions, Customer Portal, Customers | Write | без промяна |
| `v2.core.accounts.create` (Connect onboarding) | Accounts v2 (+ Merchant Configuration, вече Write) | Read | **Write — само при Connect пилот** |
| `POST /v2/core/account_links` (onboarding линк) | Account Links | няма | **Write — само при Connect пилот** |
| четения: accounts, balance, charges, disputes, application fees, events, prices, payment intents, invoices, subscriptions | съответните Read | Read | без промяна |

**Забележка за точност:** референцията на Stripe Apps изброява `subscription_read/write`, но **не** отделно право за Subscription Schedules, и не казва нищо за `create_preview`. Затова точното име/нужда се потвърждават така: в **sandbox** се създава нов `rk_test_` с ТОЧНО предложените права и се пуска съществуващият sandbox тест на жизнения цикъл; всяка `403 permission` грешка съдържа името на липсващото право. Това не засяга Live.

**Предложен ред при едно одобрение:** (1) sandbox ключ → тест → коригиран списък; (2) Live ключ: Subscriptions Write (+ Invoices Write само ако sandbox показва нужда); (3) Accounts v2 Write + Account Links Write се добавят **само когато се решава Connect пилот** (могат да се изключат от това одобрение). Преди промяна — ново roll на ключа няма да е нужно (редакция на правата на съществуващия ключ), но трябва проверка на Event/Webhook права. След промяната: Gate с read-only проверка, че липсват Refunds/Transfers/Payouts.

## D3. Правен/счетоводен пакет за собственика (само официални източници)

### Потвърдено от официални източници (прочетени на 2026-12-16)
- **ЗДДС праг:** от 01.01.2026 национален праг за задължителна регистрация **51 130 евро** годишен оборот (чл. 96, ал. 1 ЗДДС); регистрация **по избор** е възможна, когато няма основание за задължителна (чл. 100, ал. 1); лица под прага, нерегистрирани, прилагат „режим за малки предприятия“ и не облагат доставките си; стандартна ставка 20%. Източник: НАП, страница „ДДС в България“ (`nra.bg/wps/portal/nra/taxes/dds-v-balgariya`). *Прагът не е „автоматично разрешение“ — специални основания за регистрация (напр. чл. 97а и др.) не са проверени, виж по-долу.*
- **Онлайн търговия:** НАП: покупко-продажба по занятие с цел печалба през платформа е търговска дейност, „не се различава съществено“ от магазин; физически лица, които по занятие купуват за препродажба, се облагат като еднолични търговци по чл. 28 ЗДДФЛ (страницата на НАП посочва 15% и срок 30 юни; за останалите случаи 10% и 30 април — **цифрата 15% трябва да се провери със счетоводител спрямо текущия ЗДДФЛ**). Занаятчии и свободни професии се декларират в Приложение № 3. Източник: НАП, „Облагане на продажби в интернет“.
- **КЗП:** 14-дневен срок за отказ; 2 години гаранция; намаление на цената — предходната цена е най-ниската за поне 30 дни (`kzp.bg/bg/potrebiteli/for-traders/online-traders`).
- **Европейска комисия:** Директивата за правата на потребителите се прилага само към договори търговец–потребител; Omnibus (2019/2161) е в сила от 28.05.2022; Директива (ЕС) 2024/825 е в сила от 27.09.2026; ODR платформата е прекратена от 20.07.2025 (Регламент (ЕС) 2024/3228); Координатор за цифровите услуги в България е КРС, а на 01.10.2026 Комисията е изпратила на България допълнително официално уведомително писмо заради непълни правомощия на координатора.

### НЕ е проверено (EUR-Lex връщаше празен отговор; lex.bg/cpdp.bg недостъпни) — не трябва да се приема за факт
DAC7 (задължения, прагове, срок 31 януари, ДОПК); DSA чл. 19/30 (изключения за микро/малки платформи); P2B Регламент 2019/1150 (срокове за известяване); обхватът на „бутона за отказ“ (Директива 2023/2673; ЕК я свързва със срок 19.06.2026, но обхватът към неfinансови договори не е потвърден); изключението за изделия по поръчка; ЗСч; ЗДДС чл. 97а и други специални основания; осигуровки на самоосигуряващи се; правно основание за бисквитки (ЗЕС/ePrivacy); GDPR роли платформа–продавач.

### Действителни спрямо потенциални задължения
- **Действителни (вече възникнали/сигурни):** защита на лични данни за съществуващите потребители (GDPR е общоприложим); информационни задължения за доставчик на услуги на информационното общество (КЗП: име, адрес, контакти, регистрация); данъчен режим на **оператора** за приходите от абонаменти/комисионни, когато започнат (Production: 0 абонамента, 0 плащания, 0 приходи към момента).
- **Потенциални (зависят от решение на собственика/факти):** регистрация по ЗДДС (праг, доброволна, специални основания); DAC7 докладване; DSA задължения; P2B; нужда от фирма/ЕТ; осигуровки; фактуриране към продавачи.

### Конкретни въпроси към счетоводител
1. Каква правна форма за оператора е препоръчителна при очаквани приходи под 51 130 евро годишно (ЕТ, ЕООД, физическо лице с регистрация по занятие)? Какво е текущото данъчно третиране (чл. 28 ЗДДФЛ — 10% или 15%?)
2. Приходите от абонаменти (4,99/9,90/24,90 €) и комисионни от продавачи: облагаеми доставки ли са, къде е мястото на изпълнение при продавачи в България/ЕС/извън ЕС; под прага нужна ли е регистрация, и има ли специално основание за регистрация независимо от прага (чл. 97а, чл. 99 и др.)?
3. Целесъобразна ли е доброволна регистрация по ЗДДС (връщане на кредит срещу задължение да се начислява 20%)? Цените в каталога „с ДДС“ или „без ДДС“?
4. Фактури: как се издават за автоматични месечни абонаменти (Stripe invoice или собствена фактура?), реквизити, срок, номерация, кой е получател при продавач физическо лице.
5. Комисионна 10% при картово плащане: върху какво се начислява (стока/доставка), как се удържа (Stripe application fee), как се осчетоводява и дали платформата е посредник в продажбата за целите на ДДС (agent/principal)?
6. Кой носи таксите на Stripe в нашия Connect модел и как се отразяват като разход при платформата и при продавача?
7. Продавачи-физически лица: кога дейността им става търговска „по занятие“; какво трябва да им каже платформата (без да дава данъчни съвети)?
8. DAC7: платформата „Reporting Platform Operator“ ли е, при какви прагове/изключения и докога първият доклад?
9. Осигуровки на собственика при приходи от платформата; ЗСч — вид счетоводство.
10. Възстановяване на суми (refunds): влияе ли на данъчната основа на комисионната?

### Конкретни въпроси към юрист
1. Платформата страна по договора за продажба ли е или само посредник; как се изписва това в Общите условия?
2. DSA: дали е „онлайн платформа“ позволяваща договори от разстояние; чл. 19 (микро/малко предприятие) и кои задължения (чл. 30 проследимост на търговци) остават; контакти и условия.
3. Право на отказ за изделия по поръчка (3D печат по спецификация); обозначение на търговец/нетърговец в обявата (чл. 6a на Директивата за правата на потребителите).
4. Автоматично подновяване и „бутон за отказ“ (2023/2673) — приложимо ли е за абонаменти на продавачи (търговци); необходима ли е отделна форма.
5. P2B: срок на известяване при промени в условията (проучването не го потвърди), срок при прекратяване, вътрешна система за жалби.
6. GDPR: роли платформа/продавач/Stripe/Resend/Vercel/Supabase; ДПА; трансфери; срокове; необходим ли е DPO.
7. Бисквитки и аналитика: основание и текст на банера.
8. Допустимо ли е гратисен период да скрива обяви след известие; има ли специално изискване при едностранна промяна на лимитите и цените за текущи абонати.
9. Ограничение на отговорността на платформата; ред за рекламации и КЗП/АРС.

### Официални източници, ползвани в 005I-D
НАП: `nra.bg/wps/portal/nra/taxes/dds-v-balgariya`; `nra.bg/wps/portal/nra/taxes/danak-vurhu-dohodite-na-fizicheski-lica/oblagane.prodajbi.internet`. КЗП: `kzp.bg/bg/potrebiteli/for-traders/online-traders`; `.../information-society-services`. Европейска комисия: `digital-strategy.ec.europa.eu` (DSA пакет, FAQ, DSC), `commission.europa.eu` (Consumer Rights Directive), `consumer-redress.ec.europa.eu/site-relocation_en`. Stripe: `docs.stripe.com/keys/restricted-api-keys`, `docs.stripe.com/stripe-apps/reference/permissions`.

## D4. Чернови на правни документи (непубликувани)

Папка `legal-drafts/` в споделената папка за бележки на сесията, **извън Git хранилището** (`C:\Users\welle\AppData\Local\Claude-Data\claude_pzs8sxrjxfjjc\side-session-notes\local_e3a49af3-3514-4545-9535-08d86c4a887d\legal-drafts`; не се качват в GitHub и не се deploy-ват) — `README.md` + 5 файла: общи условия, условия за продавачи, абонаменти/комисионни/лимити/гратисен период/отказ/ъпгрейд/даунгрейд, рекламации и връщане, поверителност и бисквитки (допълнения към съществуващата `/privacy`). Всички непотвърдени данни (оператор, ЕИК, адрес, ДДС, срокове, правни позиции) са маркирани `[[НЕПОТВЪРДЕНО: …]]`. Нищо не е добавено към `src/app/terms` или `src/app/privacy`. Публикуване — само след одобрение + потвърдени данни.

## D5. Контролирани тестове на финансови имейли (подготовка, нищо не е изпратено)

Защита: `PRINTINGBG_EMAIL_ALLOWLIST` (`recipientAllowed` в `src/lib/email-delivery.ts`) — докато е зададена, получатели извън списъка се **задържат** (отлагат), не се изпращат и не се маркират като изпратени/неуспешни.
- **Тест 1 — известия за абонамент:** условия: allowlist = един одобрен собствен адрес; `PRINTINGBG_PLAN_NOTIFICATIONS=true`. Гратисният период не е стартиран и няма `plan_notifications` редове, така че глобално няма какво да се изпрати; за теста е нужен **един** контролиран ред за собствен тест акаунт. Това е запис в Production — отделно одобрение (какъв ред, за кого, как се изтрива).
- **Тест 2 — платена поръчка:** изисква `PRINTINGBG_ENABLE_PAID_EMAIL=true` (и `STRIPE_MODE=live`); реални платени поръчки: 0. Тестът е възможен само със синтетична поръчка към собствения адрес (запис в Production — отделно одобрение) **или** като sandbox/локален тест на шаблона без Production.
- **Какво трябва за одобрение:** (а) точният собствен адрес; (б) разрешение за промяна на env и нов dark deployment (флаговете се четат при deployment); (в) разрешение за синтетичния ред; (г) след теста — премахване на флага и allowlist, проверка в Resend, че няма друг получател. **Без отделно одобрение не се изпраща нищо.** Глобално изпращане към клиенти — не.

## D6. Мисия 005J — Advertising & Promotion System (само roadmap, не е имплементирана)

Основа: съществуваща инфраструктура `ad_campaigns` (`supabase/migrations/022_own_ads.sql`, `supabase/production/005e-07-own-ads.sql`, `src/app/admin/ads`, `src/app/api/admin/ads`, `src/components/ads/HomeAdFrame.tsx`). Без виртуални кредити. **Крайни цени не са определени — изискват одобрение на собственика.**
Обхват: потребителски панел за реклами; промоция на обява; промоция на магазин; покупка на рекламни слотове; цени в EUR (ценова листа след одобрение); Stripe Checkout; модерация на реклами; активиране само след потвърдено плащане **и** одобрение; автоматично изтичане; импресии, кликове, CTR; история на кампании и фактури; оптимизация за десктоп и мобилно; защита от злоупотреби (rate limit, дубликати на кликове, ботове, забранено съдържание, ограничение на бюджет).
Зависимости: потвърден счетоводен/ДДС режим (D3); Stripe права за Checkout (вече Write); отделна миграция с rollback и backup; правни условия за реклама (чернова — към `03`/`01`). Етапи: (1) дизайн + цени + одобрение; (2) схема и модерация в Sandbox; (3) покупка/плащане в Sandbox; (4) метрики и изтичане; (5) защита от злоупотреби; (6) Production gate с backup и отделно одобрение.

## D7. Оставащи технически блокери (точно)

1. **Stripe права** на Live runtime ключа (D2) — не са променени; без Subscriptions Write жизненият цикъл (отказ/надграждане/понижаване) връща 403 от Stripe.
2. **Първото планирано изпълнение на `financial-health`** (05:23 UTC на 2026-12-17) — още не е потвърдено (очаква се 200 `healthy`).
3. **Connect UI корекцията (D1) не е в Production** — изисква отделен deployment (dark → промоция) с одобрение.
4. Визуална проверка на панела на Connect — не е правена.
5. Правни/счетоводни въпроси (D3) без отговор → текстовете в D4 не могат да се публикуват.
6. Нито един платен абонамент не е тестван в Live; подробно: Live checkout не е пробван (флагове изключени по дизайн).
7. Не е проверено дали `create_preview` и Subscription Schedules изискват допълнително право (sandbox тест).

## D8. Решения на собственика

Правна форма и данни на оператора; ДДС режим; цени „с/без ДДС“; срок на гратисния период (30 дни по подразбиране); критерий за автоматично скриване на излишни обяви; политика за връщане на комисионна; кой носи Stripe такси; кога се включва Connect пилот; рекламни цени (005J); адрес за тестови имейли.

## D9. Необходими одобрения (отделни)

(A) Промяна на Stripe права (D2, в sandbox първо). (B) Deployment на UI корекцията (dark → промоция). (C) Контролирани тестове на имейли (D5). (D) Публикуване на правни текстове. (E) Push към GitHub (преди това отделна команда за scan за тайни). (F) Старт на гратисен период и пилот на абонаменти — НЕ преди правна и техническа готовност.

## D10. Следваща конкретна стъпка

Собственикът дава отговорите по D3 (счетоводител/юрист) и одобрява **(A)** първо в sandbox; след това deployment на UI корекцията; **не** се преминава към реален пилот на абонаменти преди потвърдена правна и техническа готовност.

## D11. Sandbox тест на правата (одобрен от собственика, 2026-12-16)

**Само Sandbox** (`acct_1UhCsLPRwYpkvvAO`). Live ключът не е пипан.

**Метод:** безвредни проби (несъществуващи ID-та, без промяна на данни) с Sandbox runtime ключа `rk_test_…brNm` (12 read / 4 write) преди и след промяна. Стойността на ключа не е показана или копирана; пробите четат ключа от локалния файл. Проверката за право се изпълнява преди търсенето на обекта, затова 403 означава липсващо право, а 400/404 — право налично.

| Извикване | Преди | След Subscriptions → Write |
|---|---|---|
| `subscriptions.update` | **403** `subscription_write` | 404 (право ОК) |
| `subscriptionSchedules.create / update / release` | **403** `subscription_write` | 400/404 (право ОК) |
| `subscriptionSchedules.retrieve`, `checkout.sessions.expire` | 404 (ОК) | 404 (ОК) |
| `invoices.createPreview` (с Invoices **Read**) | 400 `resource_missing` (право ОК) | 400 (право ОК) |

**Изводи (потвърдени от Stripe, не предположения):**
1. Subscription Schedules **нямат отделно право** — Dashboard показва `/v1/subscription_schedules` под ресурса „Subscriptions“, а грешката на Stripe изисква `subscription_write`.
2. `invoices.createPreview` **не изисква Invoices Write** — Invoices Read е достатъчно. Широкото Invoices Write **не се иска**.
3. Минималната промяна за жизнения цикъл на абонамента в Live е **само: Subscriptions Read → Write**.

**Направена промяна (Sandbox):** на ключа „3DPrintingBG Sandbox Runtime“ Subscriptions е променено от Read на Write (преглед на диф: само този ред; 16 → 16 разрешения, само Subscriptions се променя). Нищо друго не е променено.

**Корекция на D2/D7:** редовете за Subscription Schedules и `create_preview` са разрешени (не са вече отворени въпроси). Остава за Live (отделно одобрение): Subscriptions Write на `rk_live_…t0js`. Accounts v2 Write и Account Links Write остават само за бъдещ Connect пилот и **не са тествани в Sandbox** в тази стъпка.

## D12. Live ключ — Subscriptions Write (одобрено от собственика, 2026-12-16)

**Действие:** на Live ключа „3DPrintingBG Production Runtime“ (`rk_live_…t0js`) в Stripe Dashboard Subscriptions е променено от Read на Write (само „в акаунта“, не в свързаните акаунти). Прегледът преди запис показваше един „Updated“ ред и всичко останало „Unchanged“. Stripe поиска 6-цифрен код от автентикатора; кодът е въведен лично от собственика.

**Проверка след запис (Dashboard):** обобщението на ключа е 18 разрешения, **13 read, 5 write** в акаунта (преди: 14 read, 4 write) и 7 read / 2 write в свързаните акаунти (непроменено). Charges and Refunds остава **Read**; Refunds/Transfers/Payouts права не са добавени. Ключът не е сменян (rolled) и стойността му не е показвана или копирана.

**NOT TESTED:** функционална проба на Live ключа с реално извикване не е правена — стойността на runtime ключа е само във Vercel Production и не е на този компютър; не е правено и реално Live извикване на абонаментна операция. Правото е доказано в Sandbox (D11) и потвърдено като конфигурация в Dashboard. Първото реално използване ще е при пилот на абонаменти.

**Състояние:** платежните флагове, гратисният период, Connect и имейлите са без промяна. Не е нужен нов deployment за тази промяна (правата са върху съществуващия ключ).


## D13. Connect UI — подготовка за публикуване (2026-12-16)

- **Правни чернови:** изнесени извън хранилището (виж D4); не са в Git и няма да отидат в deployment или GitHub.
- **Грешка, хваната при визуалната проверка:** новият `GET /api/stripe/connect/status` избираше колоните и на двата режима; в Sandbox базата няма `stripe_live_*` и маршрутът връщаше 503. Поправено — избират се само колоните на активния режим. (Преди това във Production не е стигало.)
- **Визуална проверка (локален Sandbox build, тестов продавач):** табът „Абонамент“ в Настройки показва панела „Плащания с карта от купувачи“ в Premium Minimal стил, със състояние „не е свързан“ и бутон (в Sandbox Connect е винаги отворен). Състоянията `disabled`/`pilot_restricted` (Live) не могат да се видят в Sandbox; те са покрити от тестовете (4/4) и ще се видят във Production след промоция. Несвързан потребител към статус маршрута → 401.
- `tsc` чист, `eslint` на променените файлове чист, `next build` (Sandbox) OK.

## D14. Dark deployment на Connect UI корекцията (одобрен, 2026-12-16)

**Deployment:** `dpl_8SDmusVrqqDuZfLSHdq6AnUP5WPE`, `https://3dprinting-marketplace-ra0smz6tf-boogy1.vercel.app`, commit `b89d3c2`, `vercel deploy --prod --skip-domain`, статус **Ready**, без домейн. Текущият Production остава `dpl_BF1KLybtpn…` (непроменен).
**Пакет:** работното дърво е чисто; правните чернови не са в хранилището и не са качени (`legal-drafts` извън проекта).
**Проверки (REAL, `vercel curl`):** `billing-lifecycle?task=reconcile` и `financial-health` без Bearer → **401** (gate затворен, флагът активен, както преди); страници (`/`, `/plans`, `/terms`, `/dashboard/settings`) и `/api/stripe/connect/status` → **403** „Този код не е лицензиран за този домейн“ — съществуващата защита за непознат хост, същото като при предишните dark deployment-и (с `Host: www.3dprintingbg.com` → 421). Затова панелът и новият маршрут **не могат да се проверят на dark адреса**; те се виждат след promotion. Флагове и env: непроменени. Няма SQL, Stripe запис, имейл или Connect действие.
**NOT TESTED до promotion:** реалният Production вид на панела за магазин извън пилота (очаква се „Картовите плащания предстоят.“, без бутон) — проверява се след promotion от собственика (логнат продавач) или чрез `GET /api/stripe/connect/status`.
**Rollback:** връщане към текущия Production чрез `vercel promote dpl_BF1KLybtpnCBXMq9VyJMVPtn8pY9 --yes` (ако промоцията на новия deployment се провали); допълнителни цели: `dpl_FiMUMX1nbRJeQU8PeKcUxwiRgGHL`, `dpl_HmnzHSc4E2Q2yJnbwNZfmbRzrR4T`.

## D15. Promotion на Connect UI корекцията (одобрена, 2026-12-16)

`vercel promote dpl_8SDmusVrqqDuZfLSHdq6AnUP5WPE --yes` — успешно (2 s). Production сега е този deployment (commit `b89d3c2`); rollback цел: `dpl_BF1KLybtpnCBXMq9VyJMVPtn8pY9`.
**Проверка (REAL, www.3dprintingbg.com):** `/`, `/plans`, `/terms`, `/privacy` → 200; `/dashboard/settings` (без вход) → 307; `/api/stripe/connect/status` (без вход) → **401**; cron gate-ове (`financial-health`, `billing-lifecycle?task=reconcile`) без Bearer → 401. Флагове и env непроменени; няма SQL, Stripe запис, имейл, Connect действие. Визуалната проверка на панела във Production с реален продавач (очаква се „Картовите плащания предстоят.“ без бутон) остава за собственика — NOT TESTED от тази сесия.
**Следва:** GitHub синхронизация само след отделно одобрение; secret scan преди push като отделна команда.

## D16. GitHub синхронизация (одобрена, 2026-12-16)

Преди push: `git fetch` → `origin/main` = `7e1c8fe`, HEAD е негов наследник (fast-forward). **Secret scan завърши успешно като отделна команда преди push:** diff `origin/main..HEAD` (531 реда) — 0 съвпадения за Stripe/Resend/Supabase/JWT/private key/connection string/CRON секрети; няма `.env`/ключови файлове; правните чернови не са в хранилището. После отделна команда: `git push origin HEAD:main` (без force) → `7e1c8fe..22d11aa`. `origin/main` = `22d11aa`.
Този запис (D16) е само локален docs commit след push, не е на `main`.
**Оставащо:** отговори на правните/счетоводните въпроси (D3) → публикуване на текстове; контролирани имейл тестове (D5); пилот на абонаменти — не преди правна и техническа готовност.

## D17. Production Connect UI — PASS; runbook за контролираните финансови имейли (2026-12-16)

**Production Connect UI: PASS** — визуално потвърдено от собственика: панелът „Плащания с карта от купувачи“ показва „Картовите плащания предстоят.“, без грешка „Невалидни платежни данни“ и без бутон „Свържи се със Stripe“. (Затваря NOT TESTED от D15.)

**Контролирани финансови имейли — runbook (нищо не е изпълнено; нужно е отделно одобрение + адрес).** Защитата е `PRINTINGBG_EMAIL_ALLOWLIST` (`recipientAllowed`): използва се и от двата работника (`plans/notifications.ts`, `billing/paid-email-outbox.ts`); получател извън списъка се отлага (`guardHoldUntil` = 1 час), никога не се праща и не се маркира sent/failed. Празна/липсваща стойност = БЕЗ ограничение, затова редът е важен.

Предпоставки за одобрение: (1) точният собствен адрес `<АДРЕС>`; (2) разрешение за запис на env във Vercel Production и нов deployment (env се чете при deployment); (3) разрешение за по ЕДИН синтетичен ред на тест.
1. **Ред на включване:** първо `PRINTINGBG_EMAIL_ALLOWLIST=<АДРЕС>` → dark deployment → проверка, че е зададена; ЕДВА ТОГАВА съответният флаг. Никога флаг без allowlist.
2. **Тест А — известия за абонамент:** `PRINTINGBG_PLAN_NOTIFICATIONS=true` (гратисният период остава НЕстартиран, `plan_transition.started_at = null`). Един синтетичен `plan_notifications` ред за собствен тест магазин с имейл `<АДРЕС>`, вид `grace_started`. `billing-lifecycle?task=notify` (на всеки ~15 мин) го изпраща. Очаквано: 1 имейл до `<АДРЕС>`, 0 до други; редът става `sent`.
3. **Тест Б — платена поръчка:** `PRINTINGBG_ENABLE_PAID_EMAIL=true`. Един синтетичен ред в paid-email outbox към `<АДРЕС>`; `/api/cron/paid-order-email` (на всеки 5 мин, без Stripe заявка). Очаквано: 1 имейл, 0 други. Реални платени поръчки: 0, така че никой клиент не е засегнат.
4. **Проверка:** Resend → Emails: точно по един имейл на тест, получател `<АДРЕС>`; `billing_cron_runs` без failures; редовете `sent`.
5. **Връщане:** изтриване на синтетичните редове (по id), махане на двата флага, махане на allowlist, нов deployment, проверка, че няма нови имейли. Rollback при проблем: премахване на флага + deployment (нищо не е изпратено при липсващ флаг; cron връща 404).
6. **Какво НЕ се прави:** глобално изпращане, реални клиенти, промоция на повече от един адрес, включване на плащания/Connect/гратисен период.
**Остава NOT TESTED:** реална доставка на финансов имейл в Live (до одобрение).

## D18. Контролиран тест А — известия за абонамент (одобрен, 2026-12-16)

**Резултат: PASS.** Точно 1 имейл, до `wellecfx@gmail.com`.
**Ход:** (1) `PRINTINGBG_EMAIL_ALLOWLIST=wellecfx@gmail.com` (Production) → dark deployment `dpl_B3pq5NuZi5…` → promotion; (2) `PRINTINGBG_PLAN_NOTIFICATIONS=true` → `dpl_6fKBr4EbF8…` → promotion; (3) ЕДИН ред `plan_notifications` (`grace_started`, dedupe `test-005i-d-controlled-email`) за магазина на акаунта на собственика (Production DB писане, 1 INSERT); (4) планираното `billing-lifecycle?task=notify` в 21:48 UTC го обработи: `email_state=sent`, 1 опит, без грешка; (5) **Resend:** един нов имейл „Предстоят промени в абонамента на магазина ти“, получател `wellecfx@gmail.com`, **Delivered**; нищо към други получатели.
**Връщане (изпълнено):** синтетичният ред изтрит (1 ред); `PRINTINGBG_PLAN_NOTIFICATIONS` и `PRINTINGBG_EMAIL_ALLOWLIST` премахнати (проверено: 0 в `env ls`); нов deployment `dpl_Dmtp7FiyMK…` промотиран; `/`, `/plans` → 200, cron gate-ове → 401. Гратисният период не е стартиран; `PAID_EMAIL`, плащания и Connect — без промяна.
**Забележка:** в имейла датата „до 31.01.2027“ и лимит 3 са тестови стойности на синтетичния ред, не реално известие.
**Тест Б (платена поръчка):** НЕ е изпълнен (изисква фалшива платена поръчка в Production; препоръка — реален тест при първата пилотна поръчка със същата защита). NOT TESTED.

## D19. Решения, нужни за преминаване към 005I-E (2026-12-16)

Paid-order имейл тестът е **отложен за 005I-F**; фалшиви платени поръчки не се създават. Само решения от D3/D4/D8; без нови проучвания. Всичко „НЕПОТВЪРДЕНО“ остава извън публичните текстове до потвърждение.

**Задължителни решения на собственика (блокират 005I-E):**
1. **Оператор и правна форма** (физическо лице с регистрация по занятие / ЕТ / ЕООД), име, ЕИК, адрес, имейл за контакт. Без тях не могат да се публикуват Общи условия, поверителност, фактури. *(счетоводител)*
2. **ДДС режим:** под прага от 51 130 € (НАП) без регистрация или доброволна регистрация (чл. 100, ал. 1); и дали има специално основание за регистрация независимо от прага. Определя дали цените 4,99/9,90/24,90 € са „с ДДС“ или „без ДДС“. *(счетоводител)*
3. **Фактуриране на абонаменти и комисионни** към продавачи: Stripe invoice или собствена фактура, реквизити, номерация, получател при продавач физическо лице. *(счетоводител)*
4. **Комисионна 10% при карта:** върху какво се начислява (стока/доставка), посредник ли е платформата за ДДС, как се осчетоводява; кой носи таксите на Stripe. *(счетоводител)*
5. **Роля на платформата в продажбата:** страна по договора или само посредник — определя текста на Общите условия и отговорността. *(юрист)*
6. **Продавачи — допускане:** позволяват ли се физически лица без регистрация и как се обозначава търговец/нетърговец в обявата. *(юрист + счетоводител)*
7. **Приложимост (непроверена от официални текстове):** DAC7 докладване, DSA (чл. 19/30), P2B срок за известяване на промени, обхват на „бутона за отказ“, право на отказ при изделия по поръчка. Нужно е писмено становище; докато го няма, не се обещава в текстовете. *(юрист)*
8. **GDPR/бисквитки:** роли платформа–продавач–Stripe–Resend–Vercel–Supabase, срокове за съхранение, основание и текст на банера. *(юрист)*
9. **Данъчна ставка на ЕТ:** страницата на НАП посочва едновременно 15% и 10%; потвърждава се със счетоводител, преди да се споменава в документи.

**Бизнес решения (не изискват консултация, блокират финалните текстове):** срок на гратисния период (30 дни по подразбиране); критерий за автоматично скриване на излишни обяви; връщане на комисионна при възстановена поръчка; политика за връщане на пари при първо плащане на абонамент; срок за известяване на промени в цени/условия; кога се включва пилотът на Connect; цени „с/без ДДС“ в публичния оферт текст; рекламни цени (само за 005J).

**Какво не е нужно за 005I-E:** DAC7/DSA действия по оператора преди приложимостта им да е потвърдена; paid-order имейл (005I-F); реклами (005J).
**Следваща стъпка:** собственикът връща отговори/становища по т. 1–8 (точки 1–4 са най-спешни), после чернови от D4 се финализират и публикуват само с отделно одобрение.

## D20. Решение 1 от D19 — оператор и правна форма (2026-12-16)

**Нови факти от собственика (не са потвърдени като правна/данъчна готовност):** съществува регистрирана фирма „ГЕЙМИНГ ЗОН ЕООД“; предпочитание 3DPrintingBG да оперира като физическо лице; Stripe акаунтът е конфигуриран като *Sole proprietor*. Запазени непроменени: цени 4,99/9,90/24,90 €, комисионна 10% при карта, 0% при наложен платеж, гратисен период 30 дни.
**Данни за ЕИК, адрес, ДДС номер и данъчен режим не са въведени — не се измислят.**

**Напрежение, което трябва да се реши:** ако дейността се извършва „по занятие с цел печалба“, НАП я третира като търговска и за физическо лице (облагане по реда за еднолични търговци, страница „Облагане на продажби в интернет“); дали това е допустимо без регистрация е въпрос към счетоводител. Допълнително, Stripe *Sole proprietor* трябва да съвпада с лицето, което фактурира и е посочено в Общите условия.

| Вариант | Какво означава | Нужни действия | Рискове/неясноти |
|---|---|---|---|
| **A. ГЕЙМИНГ ЗОН ЕООД е оператор** | Фирмата продава абонаменти и комисионни, издава фактури | ЕИК/адрес/ДДС статус на фирмата; проверка, че предметът на дейност го обхваща; Stripe акаунтът се привежда към типа *Company* (промяна на бизнес типа или нов акаунт — решава Stripe/счетоводител, не е правено); текстовете носят данните на фирмата | Смяна на Stripe профила/ключове; ДДС по режима на фирмата; най-ясна отговорност и фактуриране |
| **B. Физическо лице** (предпочитание на собственика) | Собственикът лично оперира, Stripe остава *Sole proprietor* | **Писмено становище на счетоводител**, че дейността може да се води така (регистрация/занаят/свободна професия/търговска дейност), кой данък и осигуровки се дължат; ЕГН-базирани данни в текстовете — да се реши какво се публикува | Най-голяма неяснота: регулярна търговска дейност; личен адрес/данни публични; неотделена отговорност; DAC7/DSA може да е различно за лице и фирма |
| **C. Нов ЕТ** | Регистрирана дейност на физическо лице | Регистрация, ЕИК, Stripe → *Individual/Sole proprietor с ЕТ данни* | Нова регистрация (разход/време) |

**Препоръка (не е правно становище):** вариант A е единственият, при който „кой фактурира“ е ясно потвърден с вече съществуващи данни; B е възможен само с писмено становище на счетоводител. Решението не се взема от тази сесия.
**Необходими действия от собственика за да се затвори т. 1:**
1. Избор A/B/C.
2. При A: ЕИК, адрес на управление, ДДС статус на ГЕЙМИНГ ЗОН ЕООД и потвърждение за предмета на дейност; решение как Stripe акаунтът става *Company*.
3. При B: писмено становище на счетоводител (въпроси 1–4 от D3) преди публикуване на документи; кои лични данни да са публични.
4. Имейл за контакт на оператора.
**Блокирано до решението:** публикуване на Общи условия/поверителност/условия за продавачи, фактури, пилот на абонаменти. Плащания остават изключени.

## D21. Решение 2 от D19 — ДДС режим (2026-12-17)

**Записано решение (условно):** вариант B от D20 — операторът е физическо лице, *до правно и счетоводно потвърждение*. Правната форма и данъчният режим **не са потвърдени**. Запазени: Stripe *Sole proprietor*; цени 4,99/9,90/24,90 €; комисионна 10% (карта), 0% (наложен платеж); гратисен период 30 дни.

**Потвърдено от НАП (официална страница „ДДС в България“, прочетена 2026-12-16):** от 01.01.2026 прагът за задължителна регистрация на установено в България лице е годишен оборот в страната над **51 130 €** (чл. 96, ал. 1 ЗДДС); под него лицето, което не е регистрирано, се счита, че прилага режим за малки предприятия и **не облага** доставките си с място на изпълнение в България; регистрация по избор е възможна, когато няма основание за задължителна (чл. 100, ал. 1); стандартна ставка 20%.
**НЕ е проверено от официален текст в тази мисия:** специалните основания за регистрация (в частност за получени услуги от чуждестранни доставчици — обикновено свързвано с чл. 97а ЗДДС, но съдържанието, праговете и приложимостта му към нерегистрирано физическо лице **не са потвърдени**), мястото на изпълнение на услугите на платформата към продавачи в/извън България/ЕС, третирането на комисионните. Затова не се прави извод; те са въпроси.

**Защо това има значение за платформата:** (1) приходи = абонаменти + 10% комисионна; ако платформата получава плащанията през Stripe Connect, не е ясно кое се брои за оборот (комисионна или цялата сума); (2) операторът получава услуги от чуждестранни доставчици (Stripe, Vercel, Supabase, Resend, Resend/домейн), които могат да породят задължения, независимо от прага.

### Въпроси към счетоводителя — ДДС (точка 2)
**Праг и оборот**
1. Кои приходи на платформата влизат в оборота за прага от 51 130 €: само абонаменти и комисионни, или и сумите на продавачите, преминаващи през Stripe Connect? Как се третира оборотът при физическо лице, което има и други облагаеми дейности или доходи?
2. Към днешна дата (Production: 0 абонамента, 0 плащания) има ли вече задължение за регистрация или такова възниква само при достигане на прага?
3. Препоръчителна ли е доброволна регистрация (чл. 100, ал. 1) предвид разходите към чуждестранни доставчици и продавачи ДДС-регистрирани лица? Какви са последиците (начисляване на 20%, дерегистрация, минимален срок)?
**Специални основания за регистрация — услуги от чужбина**
4. Получава ли операторът услуги от доставчици, установени извън България (Stripe — такси за обработка; Vercel, Supabase, Resend, домейн/имейл услуги), с място на изпълнение в България? Възниква ли за нерегистрирано физическо лице задължение за регистрация или за самоначисляване на ДДС (обратно начисляване) по специалното основание (чл. 97а и свързаните разпоредби)? Какви са прагове, срокове и ред на регистрация/деклариране?
5. Ако е така — прилага ли се общият праг от 51 130 € изобщо, или специалното основание е независимо от него? Кои разходи се броят? От коя дата?
6. При регистрация по това основание какво се декларира (справка-декларация, дневници), и може ли да се прекрати?
7. Има ли разлика между доставчици от ЕС (напр. с ирландско юридическо лице) и извън ЕС (САЩ) за целите на т. 4?
**Доставки на платформата**
8. Абонаментите за продавачи в България/други държави от ЕС/извън ЕС: къде е мястото на изпълнение; кога е необходимо да се начислява ДДС, и от кой момент; нужна ли е регистрация в друга държава членка или OSS?
9. Комисионните от продавачи: облагаема услуга ли е; облагаема основа (с/без таксите на Stripe, при връщане на суми)? Ако платформата е посредник — кои са фактурите между кого?
10. Цени „с ДДС“ или „без ДДС“ в публичния текст при избрания режим; какво се пише на фактурата при режим за малки предприятия?
**Фактури и документиране**
11. Какви документи се издават за автоматични месечни абонаменти (Stripe invoice или собствена фактура)? Реквизити и номерация при физическо лице; допустимо ли е без регистрация като търговец?
12. Как се документират/осчетоводяват таксите на Stripe и върнатите суми?
**Връзка с т. 1 (форма):** 13. При физическо лице: има ли ДДС последици от начина на упражняване на дейността (свободна професия/занаят/регистрирана търговска дейност), и променя ли се отговорът ако дейността е изпълнявана чрез ГЕЙМИНГ ЗОН ЕООД?

### Какво остава за собственика
- Връща писмените отговори на 1–13 (най-важни: 1, 2, 4, 5, 10).
- Докато няма отговор: цените остават **„без указване на ДДС“** в черновите; не се публикува оферт текст с ДДС твърдение; не се издават фактури.
- **Блокирано:** публикуване на документи, пилот на абонаменти. Плащания остават изключени.
**Следва:** точка 3 от D19 — фактуриране на абонаменти и комисионни.

## D22. Решение 3 от D19 — автоматично фактуриране (2026-12-17)

Само анализ на кода и вече известна конфигурация; **не са издавани фактури, не са пускани тестове/deployments, плащанията са изключени**. Данъчният режим и правната форма остават непотвърдени (D20/D21) — нищо тук не е окончателно счетоводно решение. Без допълнителни платени услуги: съществуващата Stripe Billing + Supabase + Resend инфраструктура.

| Изискване | Състояние | Къде / бележка |
|---|---|---|
| **Месечни абонаменти** | **Реализирано** | Checkout `mode: 'subscription'` (`lib/billing/checkout.ts`), подновяване, повторни опити и жизнен цикъл от Stripe Billing; Stripe създава фактура за всеки период |
| **Списък на фактури в панела** | **Реализирано** | `invoiceHistory` (`lib/billing/lifecycle.ts`): последните 12, без чернови, с номер, сума, статус, причина, **връзка към Stripe хоствана страница и към PDF** (`hosted_invoice_url`, `invoice_pdf`); секция „Фактури“ в `/dashboard/subscription`. Ограничение: само 12 и само през Stripe URL-и |
| **Изтегляне** | **Частично** | PDF на Stripe е достъпен; няма собствено изтегляне/ZIP/годишен архив |
| **Номерация и архив** | **Stripe номерация, без собствен архив** | Номерът идва от Stripe (`inv.number`). Не е известно дали отговаря на българските изисквания (последователност/формат) — **въпрос към счетоводител**. Няма копие на фактурите в нашата база (само четене от Stripe при нужда) → архивът зависи от Stripe |
| **Автоматично изпращане по имейл** | **Не е реализирано от нас** | Приложението не изпраща фактури. Stripe може да праща имейли за фактури/разписки според настройка в Dashboard — **не е проверявана и не е включвана**; нашият Resend работник изпраща само известия за плана и платени поръчки |
| **Платформени комисионни (10% карта)** | **Начисляват се, не се фактурират** | `application_fee_amount` върху плащането към продавача (`checkout.ts`, `webhook.ts`). Stripe **не издава фактура** за такса на платформата към продавача; няма таблица/процес за комисионна фактура |
| **Кредитни известия при връщане** | **Не е реализирано** | Няма код за `credit_notes`, нито за refund; runtime ключът умишлено няма Refunds право. Stripe може да издава credit notes към Billing фактури, но това не е свързано/включено |
| **Данни на получателя (фирма, ЕИК, адрес, ДДС №)** | **Липсва за абонаменти** | Фирмените данни на магазина са в Настройки → „Фирма“, но не се подават към Stripe клиент/фактура (няма `tax_id_collection`, `customer_update`, адрес на клиент в кода) |
| **Данни на издателя и ДДС** | **Липсва/неконфигурирано** | Няма конфигурация на издател (име, ЕИК/ЕГН-базирани данни, адрес) и данъчна ставка/режим в кода; няма `automatic_tax`/ставки |
| **Гъвкава конфигурация на данъчния режим** | **Липсва** | Цените в `plans/catalog.ts` са фиксирани суми в евро без ДДС логика; няма настройка „с/без ДДС“, „освободена доставка/режим за малки предприятия“, ставка 0/20% |
| **Фактури към купувачи за поръчки** | **Извън обхвата** | Платформата не е страна по продажбата (по чернови) → продавачът фактурира; решение в D3 т. 5 |

### Липсващи функционалности (приоритет)
1. **Конфигурация на издател и режим** (един източник, като `plans/catalog.ts`): данни на оператора + режим (`без ДДС / с ДДС 20% / освободено`) + текст за фактурата. *Зависи от D20–D21.*
2. **Фактуриране на комисионните:** месечна/периодична фактура към продавача за събраните `application_fee` (от `billing_fee`-данни в нашата база), номерация и PDF; или Stripe invoice към продавача с позиция комисионна. *Зависи от D3 т. 4 и 3.*
3. **Номерация и архив:** собствен регистър (таблица) с неизменяем номер, копие на PDF/данните; Stripe номерацията да се замени или потвърди със счетоводител.
4. **Кредитни известия:** процес при връщане на сума (credit note към абонамент и корекция на комисионна фактура), без да се дава Refunds право на runtime ключа без отделно одобрение.
5. **Данни на получателя:** подаване на фирма/ЕИК/адрес/ДДС № от „Фирма“ към Stripe клиента (след съгласие), ако продавачът го желае.
6. **Имейл на фактури:** или включване в Stripe (настройка в Dashboard, безплатно) или собствен имейл през съществуващия Resend/outbox с `PRINTINGBG_EMAIL_ALLOWLIST` защитата.
7. **Изтегляне/архив в панела:** над 12 фактури, годишен експорт.

### Следващи действия (без плащания)
- **Собственик/счетоводител:** потвърждава (а) дали Stripe номерацията е приемлива, (б) кой издава фактура за комисионната и как (D3 т. 3–4), (в) текст/режим на фактурата при физическо лице (D21), (г) дали да се включи Stripe имейл на фактури (Dashboard настройка; не се прави без одобрение).
- **Разработка (след потвърждения, отделно одобрение):** конфигурация на издател/режим, регистър на комисионни фактури, credit-note процес — само локално и в Sandbox; без Production промени.
- **Блокирано:** издаване на реални фактури, пилот на абонаменти, публикуване на документи.
**Следва:** точка 4 от D19 — комисионна 10% при карта (облагаема основа, посредник, такси на Stripe), която определя дизайна на т. 2 по-горе.

## D23. Решение 4 от D19 — комисионни и Stripe такси (2026-12-17)

Анализ и препоръчан модел; **без код, без плащания, без deployments**. Всички точки от D22 остават **задължителни технически задачи**. Счетоводните въпроси са отделени. Данъчният режим/формата (D20–D21) остават непотвърдени.

### Какво вече е реализирано (факти от кода)
- Комисионна: `COMMISSION = { cardBps: 1000, cashOnDeliveryBps: 0 }` (`plans/catalog.ts`); еднаква за всички планове.
- **Основа в момента:** `amount = единична цена × количество` (само стойността на стоката, `orderAmounts` в `billing/policy.ts`); `fee = ⌊(amount·bps + 5000) / 10000⌋` (закръгляване до цент, половинките нагоре); картовото плащане включва само артикула (доставка/куриер не влизат в Checkout), валута само EUR, сума 0,50–999 999,99 €.
- **Модел на плащане:** *direct charge* върху акаунта на продавача с `application_fee_amount` (`checkout.ts`; webhook проверява `!transfer_data`, сумата и таксата). Следователно **Stripe таксите за обработка се удържат от продавача**; платформата получава само `application_fee`.
- **Проверка/разбивка:** `verifiedCharge` (`seller-finance.ts`) сверява от балансовата транзакция `application_fee` = очакваната комисионна и отделя `stripe_fee` (обработка) и други; панелът „Приходи и плащания“ показва оборот, комисионна/такси/нето, спорове (последните 25 плащания).
- **Връщане/спор:** webhook записва `application_fee.refunded` и `charge.refunded` (`fee_refunded`, `net_fee`, `refunded`, `full`). Платформата **не** инициира възстановяване (runtime ключът няма Refunds).

### Препоръчан модел (техническа спецификация; бизнес стойностите остават както са)
1. **Наложен платеж 0%, карта 10%** — без промяна.
2. **Основа на комисионната: само стойността на артикулите (без доставка, без Stripe такса), в EUR**; съхранява се в целочислени центове. Ако по-късно картата покрива и доставка, основата се променя само след решение (т. А долу).
3. **Stripe такси: за сметка на продавача** (така е сега — direct charge). Платформата не ги поема, не ги фактурира и не ги връща; продавачът ги вижда в панела. *Ако собственикът поиска платформата да ги поеме — отделно решение.*
4. **Закръгляване:** както сега (цент, половинките нагоре), при частично връщане — пропорционално на върнатата сума със същото правило; сборът „върната комисионна + оставаща“ трябва да е равен на първоначалната (инвариант за тест).
5. **Пълно връщане** (по инициатива на продавача/Stripe): върната комисионна = 100% от нея. **Частично:** върната комисионна = ⌊върната сума × 10%⌋ (закръгляване да се потвърди). **Спор (chargeback):** комисионната следва резултата на спора (платформата я връща само ако Stripe я върне/сторнира). *Неясно в Stripe: при direct charge дали възстановяването на комисионната е автоматично или се прави отделно през Application Fee refund — трябва проверка в Sandbox (не е изпълнявана) преди да се реши процесът.*
6. **Фактуриране на комисионните (задължително):** периодично (напр. месечно) издаване на **една фактура на продавач** за **нетната** комисионна за периода (събрана − върната), с номер от собствен регистър, PDF, имейл (Resend/outbox със защитата allowlist) и копие в нашата база; при частични/пълни връщане след издаване — **кредитно известие** към същата фактура, не редактиране. Източник на данни: съществуващите `billing_checkouts` + `application_fee.*` събития (вече записвани).
7. **Финансова разбивка:** *Производител* — разширяване на „Приходи и плащания“ до: брутно, комисионна, Stripe такси, върнато/спорове, нето, фактури за комисионна (изтегляне) и период; *Администрация* — нов раздел в `/admin`: комисионни по период/продавач, върнати комисионни, неиздадени фактури, разлики спрямо Stripe (reconcile), здраве на изплащанията.
8. **Счетоводен експорт:** CSV (UTF-8, `;`/`,` по избор, EUR, ISO дати) по период и продавач: дата, поръчка, плащане/ID на Stripe, брутна сума, комисионна, Stripe такса, върнато, нето, номер на фактура/кредитно известие, статус, режим на ДДС. Само читаема справка от нашата база (без Stripe извикване).
9. **Съгласуване:** ежедневно сверяване на сумата на комисионните в базата със Stripe (`application_fee` обекти) — вече има основа във `financial-health`/reconcile; разликите се показват в админ панела.

### Технически задачи (задължителни; изискват отделно одобрение за код и Production)
T1 регистър на фактури/кредитни известия (таблица, неизменяем номер, PDF/данни) · T2 ledger на комисионните (събрана/върната/нетна по плащане и период) · T3 периодична фактура към продавач + имейл · T4 кредитно известие при връщане · T5 разбивка в панела на производителя · T6 админ раздел · T7 CSV експорт · T8 тестове на инварианти (закръгляване, частично/пълно връщане, спор) в Sandbox · T9 Sandbox проверка как се връща `application_fee` при direct charge. Всичко локално/Sandbox; Production миграции само със backup и отделно одобрение.

### Решения, които изискват СЧЕТОВОДНО потвърждение (не са приети)
А. Основата на комисионната (артикул/доставка/ДДС) и дали платформата е посредник за ДДС (agent/principal). Б. Облагаема ли е комисионната и по какъв режим (D21). В. Кой документ издава платформата за комисионна и дали е допустимо периодично/сборно фактуриране; формат/номерация (D22). Г. Третиране на върнатите комисионни (кредитно известие и ДДС корекция). Д. Как се осчетоводяват Stripe таксите при продавача и разходите на платформата към Stripe. Е. Срок на запазване и архивиране; структура на експорта (формат за счетоводния софтуер).

### Бизнес решения на собственика (не изискват счетоводител)
1. Потвърждение: Stripe таксите остават за продавача. 2. Политика: при върната поръчка комисионната се връща ли (препоръка: да, пропорционално). 3. При спор — комисионната следва Stripe резултата. 4. Период и ден на фактуриране (напр. 1-во число). 5. Минимален праг за издаване на фактура (напр. под 1 € се пренася). 6. Кой вижда какво (продавач — свои, админ — всички).
**Следва:** точка 5 от D19 — роля на платформата в продажбата (страна по договора или посредник).

## D24. Допълнение към D23 и решение 5 от D19 — правна роля на платформата (2026-12-17)

Само документ; **без код, плащания, deployments**. T1–T9 от D23 остават задължителни технически задачи.

### D24.1 Бизнес модел — предложения (НЕ са потвърдени)
10% карта · 0% наложен платеж · комисионна върху артикулите, без доставка · Stripe такси за производителя · пропорционално връщане на комисионната · месечно фактуриране **без минимален праг**. Всичко е *предложение*, докато счетоводител (D23 А–Е) и собственикът не потвърдят. Без праг означава: фактура и за много малки суми (напр. под 1 €) — да се провери допустимостта/разходът със счетоводител.

### D24.2 Нови изисквания към T2/T4/T8 (кумулативно закръгляване и защита от двойно връщане)
- **Кумулативно закръгляване:** върнатата комисионна след *n*-то връщане = `⌊(кумулативно върнато × 1000 + 5000) / 10000⌋ − вече върната комисионна` (цели центове, 10% = 1000 bps, същото правило половинките нагоре като при начисляването). Така сборът от частичните връщания **винаги** е равен на закръглената комисионна върху общо върнатата сума, без натрупване на грешка; при пълно връщане общо върната комисионна = точно първоначалната. Никога не се закръглява всяко връщане поотделно.
- **Защита от двойно връщане:** (1) връщането на комисионна се прави само от ledger (T2) с **уникален ключ** `(плащане, Stripe refund id)` — повторен webhook/повторно събитие не добавя; (2) invariant `върната_комисионна ≤ начислена` и `върнато_по_артикули ≤ платено` в една транзакция с ключалка на реда на плащането; (3) идемпотентен ключ към Stripe при Application Fee refund (един на Stripe refund id); (4) кредитно известие се издава от същия ledger с уникален (фактура, refund id) → не се дублира; (5) сверяване със Stripe (`application_fee.amount_refunded`) като окончателен източник при разлика. Тестове (T8): частично ×3 с нечетни суми, повторен webhook, паралелни refund-и, пълно след частични, спор след частично.
- Все още **непотвърдено:** дали Stripe при direct charge връща комисионната автоматично или отделно (T9, Sandbox).

### D24.3 Решение 5 — правна роля на платформата
**Предпочитан модел (по собственика): 3DPrintingBG е посредник** между купувач и производител — *условно, до правно потвърждение; не е потвърдено.* Договорът за продажба е между купувача и производителя; платформата предоставя среда (обяви, съобщения, поръчки, картово плащане през Stripe Connect), не продава и не доставя стоката. Не е проверявано от официален текст дали този статут е достатъчен (DSA/ЗЕТ/потребителско право — D3 т. 5–7), затова текстовете го формулират като *предложение за юриста*.

**Алтернативи за юриста:** (1) *чист посредник/хостинг на обяви* (предпочитан); (2) *посредник с плащане* — платформата организира плащането, но не е страна по продажбата (текущо техническо състояние: Stripe Connect direct charge, платформата получава само комисионна); (3) *страна по продажбата* (търговец) — **не се препоръчва**, променя ДДС, отговорностите и потребителските задължения.

**Разпределение на отговорностите (предложение; юристът потвърждава формулировките):**
| Тема | Производител | Платформа | Купувач |
|---|---|---|---|
| **Поръчки** | Приема, изпълнява, актуализира статус; отговаря за наличност, цена, срок, съответствие с описанието | Предоставя среда, показва кой е продавачът и дали е търговец; не е страна по договора; може да спира акаунти/обяви при нарушение | Поръчва, предоставя точни данни за доставка, плаща |
| **Доставки** | Опакова, изпраща, отговаря за риска до предаване, дава проследяване | Не доставя; показва статуса, който продавачът въвежда | Приема стоката, съобщава за проблем в срок |
| **Рекламации/гаранция** | Отговорен пред купувача (законова гаранция, несъответствие); първи контакт | Предоставя канал за съобщения, подпомага комуникацията; не решава по същество и не носи гаранция | Подава рекламация към продавача в разумен срок със снимки/описание |
| **Право на отказ / връщане** | Решава и изпълнява връщането; урежда изключенията (напр. стока по поръчка) — *правен въпрос* | Не одобрява/отхвърля; информира за правата; отразява състоянието на поръчката | Упражнява правото според закона |
| **Възстановяване на суми** | Нарежда възстановяването (в акаунта си в Stripe); при частично — върната сума | Не инициира и не държи средства; **връща пропорционалната комисионна** през ledger (T2); показва в панела | Получава сумата от продавача/Stripe |
| **Спорове (chargeback)** | Подава доказателства към Stripe, носи загубата и таксите | Предоставя данни/история на поръчката при поискване; комисионната следва резултата; не гарантира изход | Оспорва през банката/Stripe |
| **Спорове между страните** | Участва | Помирителен канал (съобщения); препраща към КЗП/помирителни органи — *текст към юриста*; не е арбитър | Участва |
| **Фактуриране** | Издава фактури/документи към купувача за продажбата (според собствения си статут); фактура към платформата не е нужна за комисионната | Фактурира **само** своите услуги към производителя: абонаменти (Stripe invoice) и комисионни (D23 т. 6); не издава фактура от името на продавача | Получава документ от продавача |
| **Данъци** | Собствени ДДС/данъци/осигуровки за продажбите | Собствени за приходите на платформата (D21); DAC7 ако се окаже приложимо | — |

**Необходимо правно потвърждение (юрист):** (1) достатъчна ли е формулировката „посредник“ за DSA/ЗЕТ/потребителско право и какви информационни задължения (чл. 6а на Директивата) следват; (2) отговорност при отказ от стока по поръчка; (3) обозначаване на продавача като търговец/нетърговец; (4) допустимо ли е платформата да „връща комисионна“ без да е страна по сделката; (5) текст за ограничаване на отговорността; (6) нужна ли е отделна поръчка за плащания (платежна услуга) — платформата не държи средства (direct charge), но потвърждението е за юриста.
**Зависимости:** т. 6 от D19 (допускане на физически лица като производители) и т. 7 (DSA/DAC7/P2B) определят окончателния текст; D20 — кой е операторът (физическо лице, непотвърдено).
**Блокирано:** публикуване на Общи условия/условия за продавачи, пилот на абонаменти. Плащания изключени.
**Следва:** точка 6 от D19 — допускане на физически лица като производители и обозначаване на търговец/нетърговец.

## D25. Решение 6 от D19 — допускане на производители (2026-12-17)

Само документ (Production е четен само агрегатно, read-only); **без промени в кода, плащания, deployments**. Бизнес предложенията са отделени от задължителните правни/счетоводни потвърждения. Данъчният режим и правната форма на оператора остават непотвърдени (D20–D21).

### D25.1 Какво е налично днес (факти)
- 30 магазина в Production: **4 с въведена фирма, 4 с ЕИК, 2 с ДДС номер**; **0 с Live Connect акаунт**. Полетата `company_name`, `eik`, `vat_number`, `company_address` са свободен текст в Настройки → „Фирма“ („попълни ако издаваш фактури“): **без проверка, без тип на производителя, без статус „търговец/нетърговец“**.
- Stripe Connect акаунтите се създават с `identity.country = BG`, `dashboard = full`, Stripe събира таксите и поема загубите и изискванията (`createSeller`), без предзададен тип; **Stripe прави собствена верификация (KYC) на физическо лице или фирма** по време на onboarding. Платформата не пази документи за самоличност — получава само статус (`charges_enabled`/`payouts_enabled`).
- Connect е изключен в Production (D1); няма Live продавачи с картови плащания.

### D25.2 Предложен модел (БИЗНЕС предложения — не са потвърдени)
| Тип производител | Кой може | Статус в платформата | Картови плащания |
|---|---|---|---|
| **Любител (физическо лице, нетърговец)** | индивидуални любители на 3D печат, *при законова допустимост* | „Любител“ | допускат се само ако е потвърдено правно/счетоводно (вж. D25.4) |
| **Самостоятелно лице, упражняващо дейност** (ЕТ/свободна професия/занаят/физическо лице по занятие) | професионални производители | „Търговец — физическо лице“ | Connect като *individual/sole proprietor* |
| **Фирма** (ЕООД, ООД и др.) | фирми, вкл. с ДДС | „Търговец — фирма“ | Connect като *company* |
Принцип: **наложен платеж (0%) може да е достъпен за всички допустими типове; картови плащания (10%) само след завършена Stripe верификация и потвърден статус**. Разграничението търговец/нетърговец се прави от **самия производител чрез декларация** + проверка (т. D25.3); платформата не определя данъчния му статут.

### D25.3 Данни, декларации и верификация (предложение)
- **Задължителни при регистрация на магазин:** тип (любител / физическо лице-търговец / фирма); имена или фирма; адрес; контактен имейл и телефон; **декларация**, че данните са верни и че сам отговаря за данъците си и за законосъобразната си дейност (вж. D24).
- **При „търговец“:** ЕИК/Булстат (за ЕТ/фирма), ДДС номер ако е регистриран, адрес на управление; **проверка** на ЕИК/ДДС (формат на ниво приложение; по желание справка в Търговския регистър/VIES — безплатни публични справки, **не е правено**).
- **Верификация на Stripe** (KYC) за картови плащания: самоличност/документи се предават на Stripe, не се съхраняват от нас.
- **Модерация:** админ преглед при първа публикация/смяна на тип; статус *непотвърден / потвърден / ограничен*; ред за спиране и обжалване.
- **Документи:** не се събират копия на лични документи от платформата (минимизиране на данните — GDPR, *потвърждава се от юрист*); при нужда документи се качват само в Stripe.

### D25.4 Обозначаване на статута (задължително по принцип — точните изисквания потвърждава юрист)
Магазин: бадж „Любител“ / „Търговец“ + наименование и (за търговец) ЕИК, адрес, контакт, ДДС № ако има; обява/количка/поръчка: ясно кой е продавачът и дали е търговец (рамка на чл. 6а от Директивата — *не е проверена от официален текст*); при „Любител“ — предупреждение, че потребителските права (отказ/гаранция) може да се различават (**юридическа формулировка — юрист**); фактурата/документът за продажбата — от продавача (D24).

### D25.5 Съвместимост със Stripe Connect
- Поддържа се и *individual*, и *company* (Stripe определя типа по време на onboarding); текущият код не задава тип и изисква `identity.country = BG`, `dashboard = full` — **не пречи** на физически лица, но:
  - **Липсва:** запис на типа (`individual/company`) и на статуса на верификация в нашата база; според типа да се изискват различни данни; ограничение на картовите плащания до верифицираните.
  - **Непотвърдено:** може ли *любител без регистрация* да приема картови плащания в България — и от гледна точка на Stripe (търговски условия), и от данъчна гледна точка (регулярна дейност, D20–D21). Определя се от счетоводител/юрист и от условията на Stripe за конкретния акаунт; **не се предполага**.

### D25.6 Миграция на съществуващите производители (без загуба на данни)
- 30 магазина с налични данни: **миграцията само добавя** (нови колони/таблица за тип и статус; без изтриване/пренаписване на `company_*`).
- Начален статус: **„непотвърден“ за всички**; предварително попълване на типа за 4-те магазина с фирма/ЕИК като *предложение* („Търговец — фирма“), което собственикът на магазина **потвърждава**; останалите получават тип „Любител“ по подразбиране *само ако правно е допустимо*, иначе „не е избран“ и се иска избор при следващо влизане (без блокиране на съществуващи обяви през гратисния период).
- Известяване: имейл/известие в панела (през съществуващата система, защитена с `PRINTINGBG_EMAIL_ALLOWLIST` докато не е решено) с срок за потвърждаване; **без автоматично скриване** на магазини/обяви преди решение за гратисен период (30 дни, договорено).
- Backup + dry-run върху Sandbox копие + проверка на отпечатък на данните (както при 005I-C Gate 1); Production — отделно одобрение.

### D25.7 Липсващи технически функционалности (задължителни задачи, за после)
U1 колона/таблица за тип производител (`hobbyist|trader_individual|trader_company`), статус на верификация, декларация (дата/версия на текста), история на промените · U2 форма за избор на тип + условни полета и проверки (ЕИК/ДДС формат; по желание справка) · U3 бадж и данни за продавача в магазин, обява, количка, поръчка, имейли · U4 админ преглед/ограничаване/одобряване · U5 връзка с Connect: запис на `individual/company`, статус на KYC от Stripe, ограничение на картовите плащания до потвърдени · U6 миграция на 30 магазина (добавяне, без загуба, rollback) · U7 данни за „Фирма“ → фактури/експорт (D22–D23) · U8 тестове (миграция без загуба на данни; правилата за картови плащания по тип) · U9 условия за производители (D4/02) със съответните декларации.

### D25.8 Какво изисква потвърждение (НЕ е прието)
**Юрист:** допустимо ли е любители без регистрация да продават чрез платформата и при какви условия; формулировка на обозначението и на разликата в потребителските права; изисквания по чл. 6а и DSA чл. 30 (проследимост на търговци — непроверено); GDPR при събиране на ЕИК/адреси; ограничаване на картовите плащания. **Счетоводител:** кога любителската дейност става търговска „по занятие“ (НАП: страница „Облагане на продажби в интернет“, D3), порогове/лимити, ДДС на производителите, DAC7 (продавачи със/без идентификация). **Stripe:** условия за *sole proprietor* без регистрация и за приемане на плащания от физически лица в България (според договора/Dashboard на Stripe, не е проверявано тук).
**Бизнес решения на собственика:** разрешавате ли и трите типа от старта или първо само „търговци“ и фирми с картови плащания; дали любителите са само с наложен платеж; наименования на баджовете; срок за потвърждение на съществуващите (в рамките на 30-дневния гратисен период?); налагате ли проверка на ЕИК/ДДС при регистрация.
**Блокирано:** публикуване на условия за производители, пилот на абонаменти, миграция в Production. Плащания изключени.
**Следва:** точка 7 от D19 — правни съответствия, които блокират публикуването (DAC7, DSA, P2B, „бутон за отказ“, право на отказ при изделия по поръчка).

## D26. Решение 7 от D19 — приложимост на правните изисквания (2026-12-17)

**Записани решения на собственика:** U1–U9 остават задължителни; поддържат се трите типа производители при правна допустимост; съществуващите магазини са „непотвърдени“, без автоматично определяне като любители, без загуба на данни, без автоматично скриване. Без промени в кода, плащания, deployments. **Нищо тук не е правно становище**: текстовете по-долу са прочетени от официалните актове в EUR-Lex (2026-12-17, английска версия, текущо публикувана версия); приложимостта към конкретния оператор (физическо лице, непотвърдено — D20) и към българското транспониране е за юриста.
**Не са проверени:** български източници (ЗЗП, ЗЕТ, актове за прилагане на DSA/GPSR/DAC7, ДОПК, КРС/КЗП/НАП), Препоръка 2003/361 (определение за микро/малко предприятие), Safety Gate регистрацията в практиката. Български транспониращи текстове за Директива 2023/2673 не са проверявани.

### D26.1 DAC7 (Директива (ЕС) 2021/514, изменя 2011/16/ЕС)
- **Прочетено:** „Platform Operator“ е **„Entity“ — юридическо лице или правно образувание**, което сключва договори с продавачи (Annex V); „Reporting Platform Operator“ е всеки оператор, различен от изключен, при резидентство/учредяване/управление/постоянно място в ЕС (и други условия); отчетът е до **31 януари** на годината след идентифицирането на докладваем продавач; прилага се от **1 януари 2023**. „Excluded Seller“ включва продавач, за когото платформата е улеснила **по-малко от 30** продажби на стоки със **съвкупно възнаграждение ≤ 2 000 €** за отчетния период (а също държавни образувания, листвани дружества и др.). Съществена дейност: продажба на стоки, лични услуги, наем на недвижимо имущество и превозни средства.
- **Значение (не е извод):** буквално определението е за „Entity“; дали **физическо лице** като оператор (вариант B) е обхванато, не е потвърдено — **въпрос към юриста/НАП** (подобно за ГЕЙМИНГ ЗОН ЕООД при вариант A). Дори да е изключен оператор, продавачи над прага стават докладваеми.
- **Задължително ли е сега:** *непотвърдено*. Платформата събира ЕИК/адрес в свободен текст; ако се окаже приложимо, са нужни данни за идентификация, ДДС/ТИН, обороти по тримесечия и годишен отчет.

### D26.2 DSA (Регламент (ЕС) 2022/2065)
- **Прочетено:** чл. 19 — раздел за **онлайн платформи** не се прилага към доставчици, които са **микро или малки предприятия** (Препоръка 2003/361), за 12 месеца след загуба на статуса, **с изключение на чл. 24(3)**. Чл. 29 — разделът за платформи, позволяващи на потребители да сключват договори от разстояние с търговци (в който е **чл. 30 „Проследимост на търговците“**), не се прилага по същия начин към микро/малки предприятия; **чл. 30(1)** изисква от платформа да получи преди използване от търговец: име, адрес, телефон, имейл; копие на документ за самоличност/електронна идентификация; данни на платежната сметка; регистър и номер (когато има).
- **Значение (не е извод):** ако операторът е микро/малко предприятие (не е установено), задълженията по раздела за платформи и по чл. 30 може да не се прилагат; **други задължения за посреднически услуги (напр. контактни точки, чл. 11/12; условия, чл. 14) не са проверявани тук**. Статутът на „малкото предприятие“ при **физическо лице** не е потвърден. Комисията е уведомила България на 01.10.2026 за непълни правомощия на координатора (КРС) — ролята на КРС в практиката е непотвърдена.

### D26.3 P2B (Регламент (ЕС) 2019/1150)
- **Прочетено:** **„business user“ включва частно лице, действащо в търговско или професионално качество**; регламентът се прилага към онлайн посреднически услуги към бизнес потребители, установени в ЕС, които предлагат стоки/услуги на потребители в ЕС; **известяване за промени в условията — най-малко 15 дни** (по-дълго при технически/търговски адаптации); **30 дни преди прекратяване** на цялата услуга; **вътрешна система за жалби** (чл. 11) — безплатна, достъпна, разглеждане в разумен срок; по съображенията **малки предприятия са изключени от задължението за вътрешна система за жалби** (препратка към Препоръка 2003/361 — не е препрочетена).
- **Значение:** производители-любители с търговска цел попадат в „business user“. **Задължително (при приложимост):** срок ≥15 дни за промени на условията (в т.ч. цени/комисионна/лимити — свързва се с гратисния период), ясни основания за ограничаване/спиране/прекратяване с мотивирано известие, прозрачност на класирането, описание на разлики при различно третиране, достъп до данни, медиатори (посочване на поне две за услугата, *ако не е малко предприятие — непотвърдено*).

### D26.4 Потребителски права и информация за пазар (Директива 2011/83/ЕС, изм. с 2019/2161)
- **Прочетено (чл. 6a, добавен с 2019/2161):** преди потребителят да бъде обвързан на онлайн пазар, доставчикът на пазара предоставя ясно: (a) **основните параметри на класирането** и относителното им значение — в специален раздел, достъпен от страницата с офертите; (b) **дали третото лице е търговец или не — на база на неговата декларация** към доставчика; (c) ако **не е търговец — че правата на потребителите по правото на ЕС не се прилагат към договора**; (d) при приложимост как задълженията по договора се разпределят между третото лице и пазара. **Това е точната правна основа за обозначаване търговец/нетърговец и за декларацията в D25.**
- **Законови рамки (КЗП, прочетена по-рано, D3):** 14 дни отказ, 2 години гаранция — български членове на ЗЗП не са проверявани.

### D26.5 Бутон за отказ (Директива (ЕС) 2023/2673, нов чл. 11a към 2011/83/ЕС)
- **Прочетено:** за **договори от разстояние, сключени чрез онлайн интерфейс**, **търговецът** осигурява и функция за отказ с етикет „withdraw from contract here“ (или равнозначен), **постоянно достъпна през срока за отказ**, на видно място; тя дава възможност да се изпрати онлайн изявление за отказ (име, данни за договора, електронен начин за потвърждение); последва функция за потвърждение, надписана само „confirm withdrawal“; при потвърждение търговецът **без забавяне изпраща потвърждение на траен носител** със съдържанието, дата и час; отказът е в срок, ако изявлението е подадено преди изтичането му. Държавите членки приемат и **прилагат** мерките **от 19 юни 2026** (транспониране до 19 декември 2025).
- **Значение:** засяга **търговеца** (производителя) при продажба към потребител чрез интерфейс на платформата; кой го техически предоставя (платформата като интерфейс) е правно/продуктово решение. **Не засяга абонаментите на производители-търговци** (договор между търговци). Българско транспониране — **непроверено**.

### D26.6 Право на отказ при персонализирани изделия (чл. 16, буква c)
- **Прочетено:** държавите **не предвиждат** право на отказ при „доставка на стоки, **изработени по спецификация на потребителя** или ясно персонализирани“ (съображение 49 дава пример за шити по поръчка завеси; чл. 16(в) — изключение). **Значение:** за 3D печат по поръчка/по файл на купувача изключението е *вероятно* приложимо, но **не за готови каталожни изделия**, отпечатани по обява; при комбинирани случаи е нужна ясна информация преди поръчка. Прилагането към конкретни продукти — **юрист**. Информацията, че правото на отказ отпада, трябва да е **преди** поръчка.

### D26.7 GPSR (Регламент (ЕС) 2023/988; прилага се от 13 декември 2024)
- **Прочетено:** **чл. 19** — при онлайн продажба офертата ясно показва: име/търговска марка и пощенски/електронен адрес на **производителя**; при производител извън ЕС — отговорното лице; **идентификация на продукта (снимка, вид, идентификатор)**; **предупреждения/информация за безопасност**. **Чл. 22** — доставчик на **онлайн пазар**: **единна точка за контакт с органите по надзор**, **регистрация в Safety Gate Portal**, единна точка за контакт за потребители по безопасност, вътрешни процеси за безопасност на продуктите без забавяне, изпълнение на разпореждания на органите.
- **Значение:** 3D принтирани изделия (играчки, части, аксесоари) може да са „продукти“; **производителят е самият производител** (напр. човек с 3D принтер) → адресът му трябва да е в офертата. Кои категории попадат под специални регулации (напр. играчки) — **непотвърдено**; чл. 22 важи за доставчика на пазара **по принцип** (изключение за микро/малко не е прочетено). Safety Gate регистрацията не е извършвана.

### D26.8 Разграничение
| Статус | Точки |
|---|---|
| **Прочетено като задължения (при приложимост към оператора/продавача)** | чл. 6a (търговец/нетърговец, ранжиране, разпределение на отговорностите); чл. 11a „бутон за отказ“ (за търговеца, от 19.06.2026, при български транспониране); GPSR чл. 19 (офертата) и чл. 22 (контактни точки, Safety Gate, процеси); P2B 15-дневно известяване и 30-дневно прекратяване, основания и вътрешни жалби (с изключение за малки); DAC7 отчет до 31.01 (за „Entity“ оператор) |
| **Изключения (прочетени)** | DSA чл. 19/29: микро/малки предприятия за раздела за платформи и чл. 30 (с изключение на чл. 24(3)); DAC7: изключен продавач (<30 продажби и ≤2 000 €); CRD чл. 16(в): изработени по спецификация/персонализирани; P2B: малки предприятия — без вътрешна система за жалби (по съображения) |
| **НЕпотвърдено (за юриста/счетоводителя)** | дали физическо лице оператор е „Entity“/„платформен оператор“ за DAC7; статус микро/малко предприятие при физическо лице; български транспониращи текстове и надзорни органи; обхват на „бутона за отказ“ при продажби през платформа без платформата да е търговец; кои продукти са под специални регулации; задължителна ли е Safety Gate регистрация за оператора; разпределение на информационните задължения между платформа и производител |

### D26.9 Липсващи технически функционалности (без дублиране на T1–T9 и U1–U9)
**R1.** Версиран **публичен раздел „Как работи класирането“** с основните параметри на подредбата (чл. 6a(a)); данните да се четат от реалната логика (сортиране/промоция).
**R2.** **Декларация търговец/нетърговец от производителя**, показвана преди поръчка; за нетърговец — **предупреждение за липса на потребителски права** (чл. 6a(b),(c)); пази се с дата/версия *(основата е U1/U3; тук — съдържание и показване преди обвързване в количка/поръчка, не само в магазина)*.
**R3.** **„Withdraw from contract here“ / „confirm withdrawal“** потребителски поток за поръчките на **търговци**: бутон, форма (име, поръчка, имейл), потвърждаване, имейл-потвърждение с дата/час на траен носител; изключване за персонализирани поръчки; статус и срок в поръчката; уведомяване на производителя.
**R4.** **Маркиране на персонализирани изделия** при обявата/поръчката (изработка по спецификация/файл) → без право на отказ **само след** изрична информация преди поръчка; запис на потвърждението.
**R5.** **GPSR полета в обявата:** производител (име/адрес/имейл), отговорно лице при производител извън ЕС, идентификатор/снимка, предупреждения за безопасност; задължителност според категория; **забрана за публикуване на обяви без тях** при приложимост.
**R6.** **Канали по безопасност:** единна точка за контакт с органи и за потребители, **процес за получаване/обработка на сигнали и разпореждания** (скриване на обява по заповед, журнал), административен инструмент за **незабавно премахване/блокиране** на обява; връзка със системата за уведомления. *(Regarding Safety Gate — организационно действие на собственика, не код.)*
**R7.** **Известяване на промени в условията** за производители ≥15 дни (P2B): версионирани условия, дата на влизане, известие по имейл/в панела, регистър на потвърждения; **30 дни** при прекратяване на услугата; мотивирани известия при ограничаване/спиране на акаунт/обява със срок за възражение — свързва се с гратисния период (30 дни).
**R8.** **Вътрешна система за жалби на производители:** форма в панела, статус, срок за отговор, история; (ако е приложимо — списък на медиатори в условията).
**R9.** **DAC7 готовност:** вече събирани данни за идентификация на продавач (ЕИК/ДДС/адрес, ТИН/дата на раждане за ФЛ — **U1/U2 покриват частично**) + **регистър на „релевантни дейности“ по продавач и тримесечие** (брой продажби и възнаграждение от `billing_checkouts`), проверка за прага 30 продажби/2 000 € и **експорт за годишния отчет** — *само ако юристът потвърди приложимост*. Не се събират документи за самоличност в нашата база (минимизиране, U-раздел).
**R10.** **Журнал на одит и запазване на доказателства** за декларации, потвърждения на условия, отказ и сигнали по безопасност (дата, версия, IP/сесия в минимален обем — GDPR преглед от юрист).
**R11.** **Съдържание на условията** (D4/02): секции за отказ, персонализирани изделия, GPSR, жалби, известяване — **публикуват се само след юридическо потвърждение**.

### D26.10 Решения и потвърждения
**Юрист (блокира публикуване):** (1) DAC7 и физическо лице/фирма оператор — „Entity“, изключен ли е оператор, нужна ли е регистрация; (2) DSA: микро/малко предприятие при ФЛ, кои задължения остават; (3) P2B: изключения и нужни медиатори; (4) „бутон за отказ“: кой го предоставя, български транспониращ текст, изключение за персонализирани; (5) GPSR: Safety Gate регистрация, категории продукти, обозначения за производител; (6) формулировки по чл. 6a. **Счетоводител/НАП:** DAC7 данни и срокове; ТИН на физически лица. **Собственик (бизнес):** дали платформата предоставя „бутона за отказ“ като услуга на производителите; ред и срок на уведомяване за промени (препоръка ≥15 дни; за цени/комисионна — по-дълъг срок, напр. 30); кой отговаря за GPSR данните (производителят); публичен канал за сигнали за безопасност.
**Блокирано:** публикуване на документи и пилот на абонаменти; кодът R1–R11 — отделно одобрение, след юридическо потвърждение. Плащания изключени.
**Следва:** точка 8 от D19 — GDPR и бисквитки.

## D27. Решение 8 от D19 — GDPR и бисквитки (2026-12-17)

Само документ; без код, deployments, плащания. **Записани решения (D26):** R1–R11 остават задължителни заедно с T1–T9 и U1–U9. **За уточняване (юрист/счетоводител):** (а) DAC7 при **наложен платеж** и **индивидуални поръчки** (дали възнаграждението е „платено или кредитирано“ през платформата, когато плащането не минава през нея); (б) разграничение **изключен оператор** (чл. „Excluded Platform Operator“ — за оператора, при доказване пред органа) срещу **изключен продавач** (<30 продажби и ≤2 000 €); (в) приложимост на **правото на отказ при абонаменти на нетърговци** (абонаментът е между платформата и производител; ако е нетърговец/потребител, режимът на отказ при цифрови услуги е различен — не е проверен).
**Не е проверен текстът на GDPR/ePrivacy/ЗЗЛД** (EUR-Lex/cpdp.bg не са четени в тази стъпка); задачите по-долу следват от общите принципи и от кода. Не е правно становище.

### D27.1 Налично (от кода и документацията)
- **Съгласие:** `CookieConsent.tsx` + GA4 интеграция (docs/ga4.md): два равнопоставени избора; `analytics_storage`, `ad_storage`, `ad_user_data`, `ad_personalization` = `denied` по подразбиране; „Настройки на бисквитките“ във футъра; оттеглянето включва `ga-disable-*`; Enhanced measurement, Google signals и user-provided data — изключени; ръчни `page_view`. **Няма сървърен регистър на съгласията** (само клиентско състояние) и няма версия на текста при записа.
- **Изтриване:** `POST /api/account/delete` изтрива auth потребителя (каскада), **отказва при Stripe връзка** („ръчна проверка“) — няма процес за тези случаи; **деактивиране/реактивиране** има.
- **Изтегляне (преносимост):** няма.
- **Политика за поверителност:** има; „Срок на съхранение“: докато акаунтът е активен; при заличаване — изтриване/анонимизиране освен при законов срок (общо, без конкретни срокове). Supabase „ЕС/EEA“ според текста.
- **Няма:** регистър на GDPR заявки, административна обработка, регистър на инциденти, регистър на обработващи данните.

### D27.2 Оставащи задачи (нови, без дублиране на T/U/R; G = GDPR)
**G1. Регистър на съгласията.** Таблица с (анонимен идентификатор/потребител, версия на текста, избор по цели, време, изход „приемам/отказвам/оттегляне“, източник) — само при съгласие за запис; без IP в пълен вид. Версиран текст на банера. Бутон за оттегляне (вече в UI) да записва събитие; `ga-disable` и изтриване на `_ga*` бисквитки при оттегляне — проверка.
**G2. Управление на съгласие за имейли.** Разграничаване на **транзакционни** (поръчки, плащане, известия за гратисен период — по договор/закон) от **маркетингови** (отделно, по избор); отписване с един клик; запис на съгласието (свързва се с R10).
**G3. Изтегляне на лични данни** (преносимост/достъп): потребителски експорт (JSON/CSV) от панела — профил, магазин, обяви, поръчки, съобщения, отзиви, бележки; **без** чужди лични данни (купувачи в поръчките на продавача — минимизирано) и без вътрешни/финансови полета на платформата; срок за изпълнение (≤1 месец, **потвърждава се**) и ограничение на заявките.
**G4. Изтриване/анонимизация с изключения.** Заменя блокиращото „ръчна проверка“ при Stripe с **контролиран процес**: (1) проверка на отворени поръчки, спорове, неиздадени фактури (T1–T3), активен абонамент; (2) отмяна/приключване на абонамента и затваряне на Connect (чрез Stripe, **без Refunds/Transfers/Payouts права**); (3) **анонимизация** на лични полета, **запазване** на финансови записи (поръчки, регистър на фактури/кредитни известия, ledger T2, DAC7 регистър R9) за законния срок; (4) каскадно изтриване на обяви/снимки/съобщения; (5) **запис на заявката и резултата** (без излишни лични данни). Сроковете — по закон (по ЗСч и ДОПК; **непотвърдено**, вж. D27.4).
**G5. Срокове на съхранение** (таблица в политиката и автоматично почистване): сесии/логове, неактивни акаунти, съобщения, изтекли обяви, отхвърлени заявки, синтетични/тестови записи, имейл outbox, `plan_notifications`, журнали (R10) — **конкретни срокове определя собственикът със счетоводител/юрист**; задача: крон/скрипт за почистване (по одобрение) и показване в политиката.
**G6. Защита на данните на производителите.** (1) **Минимизиране:** публично само име/псевдоним, град (не точен адрес), ЕИК и фирмен адрес само за търговци (изискване чл. 6a/D25); **личен адрес, телефон и имейл не се показват** публично; (2) частен адрес — само за доставка/фактура; (3) разделяне на публични и частни полета (RLS проверка, тест); (4) ТИН/дата на раждане за DAC7 (R9) — отделно, криптирано/ограничен достъп, **само ако се потвърди**; (5) документи за самоличност — **не се съхраняват** от нас; (6) достъп на админ — по роля с одит (G9); (7) известяване при показване на данни на купувач към продавач (необходимото за изпълнение).
**G7. Административна обработка на GDPR заявки.** Раздел „Поверителност“ в админ панела: заявка (тип: достъп, преносимост, поправка, изтриване, ограничаване, възражение, оттегляне), статус, срок (1 месец, **потвърждава се**; удължаване с мотивирано известие), идентификация на заявителя, шаблони за отговор, журнал, експорт на доказателство. Вход: форма в „Моят профил“ + имейл `privacy@` (**адрес не е решен**).
**G8. Регистър на инциденти (нарушения на сигурността).** Вътрешен регистър (дата, откриване, засегнати данни/лица, оценка на риска, мерки, уведомяване на КЗЛД ≤72 ч и субектите — **срокове и критерии по GDPR чл. 33/34, непроверено тук**), процедура с роли и контакти, шаблони; връзка със Supabase/Vercel/Stripe/Resend известия за инциденти.
**G9. Одит на достъпа и роли.** Журнал на административен достъп до лични данни; най-малки права; ротация на ключове е вече в процеса (D12); проверка на RLS за таблиците с лични данни (без общ одит — целева проверка при реализацията).
**G10. Регистър на обработващите и трансфери.** Документ (не код): за всеки доставчик — цел, категории данни, местоположение, основание за трансфер, DPA, срок: **Supabase** (данни на потребители, БД; ЕС/EEA регион — *да се потвърди за проекта*), **Vercel** (хостинг, логове, edge; региони/логове — *да се потвърди*), **Stripe** (самостоятелен администратор за KYC/плащания + обработващ за абонаменти; DPA и трансфер към САЩ — *да се потвърди*), **Resend** (имейли, съдържание/получатели; регион — *да се потвърди*), **Google Analytics 4** (само със съгласие; трансфер към САЩ/DPF — *потвърждава се*; запазване на данните в GA — 2 или 14 месеца: **да се провери и намали в Admin**), **Cloudflare/DNS и др., ако има** — не са проверявани. Всичко — „*да се потвърди*“; не е проверявано в този етап.
**G11. Политика и текстове:** обновена Политика за поверителност (администратор, цели, правни основания по цел, получатели, срокове, права, трансфери, профили на производители), Политика за бисквитки (списък на бисквитки/storage, срокове, цели), текст на съгласието — **публикуват се след юридическо потвърждение**.
**G12. Платформена роля и администратор:** кой е „администратор“ — оператор (D20, непотвърдено: ФЛ/ЕООД) и дали е нужен ДЗЛ/представител (общо — вероятно не; **юрист**).
**G13. Данни на купувачи при наложен платеж и поръчки:** какво вижда продавачът, колко време се пази (свързва се с G5), блокиране на експорт/копиране извън нужното.

### D27.3 Екстри и граници
Без нови платени услуги: бисквитки/съгласие — наличните; регистърът в Supabase; експорт/изтриване — собствени маршрути; имейлите — Resend (защита `PRINTINGBG_EMAIL_ALLOWLIST` докато не е разрешено). Не се събират документи за самоличност. Тестове — Sandbox, анонимни тестови потребители; **Production — само с одобрение**.

### D27.4 Нерешени въпроси за точка 8
**Юрист:** правни основания по цел; нужен ли е банер за „строго необходими“ бисквитки отделно; срокове за отговор; съдържание на DPA/трансфери; DAC7/ТИН като допълнителни данни; назначаване на ДЗЛ. **Счетоводител:** срокове за съхранение на фактури/поръчки/регистри (ЗСч, ДОПК, ЗДДС — **не са проверявани**) и **минимално запазвани данни** при изтриване. **Собственик:** срокове за неактивни акаунти, записи и съобщения; адрес `privacy@`; GA4 запазване; автоматично изтриване при неактивност.

## D28. Обединен приоритизиран план за реализация (D20–D27, без дублиране)

Само документ; **всяка стъпка — отделно одобрение; Production — само след Sandbox и отделно одобрение**. Плащанията остават изключени. Таблицата обединява T1–T9 (комисионни/фактури), U1–U9 (производители), R1–R11 (правни съответствия) и G1–G13 (GDPR); зависимости — от D22–D27.

### D28.1 Приоритетен план
| Фаза | Съдържание | Зависимости / изход |
|---|---|---|
| **0 — Основа (данни и роли)** | U1 тип/статус/декларация · G6 публични/частни полета (RLS тест) · R10/G9 журнал на одит и достъп · G1 регистър на съгласията | Основа за всичко останало; миграция с резервно копие (U6), dry-run в Sandbox |
| **1 — Идентичност и обозначения** | U2 форма+проверки · U3 бадж · U4 админ преглед · R2 декларация търговец/нетърговец преди поръчка · R5 GPSR полета в обява · R1 „Как работи класирането“ · U9/R11/G11 текстове (чернови, без публикуване) | Изисква U1; юрист за формулировки |
| **2 — Финансова основа** | T9 Sandbox проверка на `application_fee` при direct charge · T1 регистър на фактури/кредитни известия · T2 ledger на комисионни (кумулативно закръгляване, защита от двойно връщане) · T8 тестове на инварианти | T9 първа (решава процеса); счетоводител за номерация/режим |
| **3 — Фактуриране и панели** | T3 месечна фактура на производителя + имейл · T4 кредитно известие при връщане · T5 панел на производителя · T6 админ раздел · T7 CSV експорт · U7 данни „Фирма“ → фактури | След Фаза 2; без реални фактури до потвърждение на режима |
| **4 — Потребителски права и безопасност** | R3 „withdraw/confirm withdrawal“ · R4 персонализирани изделия · R6 канали и инструмент за безопасност · R7 известяване ≥15 дни · R8 жалби | Юрист за обхват; R7 свързва гратисния период |
| **5 — Данни и поверителност** | G2 имейл съгласия · G3 експорт · G4 изтриване/анонимизация с изключения · G5 срокове и почистване · G7 админ заявки · G8 регистър на инциденти · G13 | G4 зависи от Фаза 2 (финансови записи) и U-данни |
| **6 — Свързване на Connect с типа** | U5 тип individual/company + KYC статус, ограничение на картови плащания · U6 миграция на 30-те магазина · U8 тестове | След U1–U3; миграция в Production — отделно одобрение |
| **7 — Условно** | R9 DAC7 регистър/експорт — **само ако юристът потвърди** | Зависи от D26/D27 |
| **8 — Документи (не код)** | G10 регистър на обработващите · G12 администратор · публикуване на условия/политики | След юридическо потвърждение |

### D28.2 Преди пилот на абонаменти (минимален критичен път)
Фаза 0 → 1 (U1–U4, R2, R5, R1) → Фаза 2 (T9, T1, T2, T8) → Фаза 3 (T3–T7) → Фаза 4 (R3, R4, R6–R8) → Фаза 5 (G1–G5, G7) → U5/U6/U8 → **юридическо и счетоводно потвърждение** → Sandbox проверка от край до край → отделно одобрение за Production. Картови плащания (Connect pilot) се включват **след** Фаза 6.

### D28.3 Единен списък на нерешените правни и счетоводни въпроси (без дублиране)
**Оператор и данъци (D20–D21, D23):** правна форма на оператора (ФЛ или ЕООД) и данъчен режим; ДДС регистрация и специални основания (чл. 97а — чуждестранни доставчици); данъчна ставка при дейност по занятие (15% или 10% — противоречие на страницата на НАП); основа на комисионната и ДДС; облагаема ли е комисионната; документ и допустимост на сборно/месечно фактуриране без праг; ДДС корекция при върнати комисионни; осчетоводяване на Stripe таксите; срок на архива и формат на експорта; ЗСч/ДОПК срокове за съхранение.
**Платформена роля и производители (D24–D25):** достатъчна ли е формулировката „посредник“ (DSA/ЗЕТ/потребителско право); отговорност при отказ от стока по поръчка; допустимост на любители без регистрация; кога дейността е „по занятие“; допускат ли се картови плащания за ФЛ без регистрация от Stripe; връщане на комисионна без да е страна по сделката; платежна лиценция при direct charge; ограничаване на отговорността.
**Съответствия (D26):** DAC7 — „Entity“/ФЛ оператор, изключен оператор срещу изключен продавач, **наложен платеж и индивидуални поръчки**, ТИН; DSA — малко предприятие при ФЛ, оставащи задължения; P2B — изключения и медиатори; „бутон за отказ“ — кой го предоставя, българско транспониране, персонализирани изделия, **отказ при абонаменти на нетърговци**; GPSR — Safety Gate регистрация, категории продукти, обозначения; формулировки по чл. 6a.
**GDPR (D27):** правни основания по цел; банер за строго необходими; срокове за отговор и трансфери/DPA с обработващите; запазване на данни при изтриване; ДЗЛ; срокове за съхранение на данните; GA4 запазване.
**Бизнес решения на собственика (не са потвърдени):** типове производители при старт и картови плащания само за търговци; баджове; срок за потвърждение на съществуващите (30 дни); известяване ≥15 дни (за цени/комисионна — по-дълъг срок); `privacy@`; кой предоставя „бутона за отказ“; срокове на съхранение; критерий за скриване при надвишен лимит; първо плащане/възстановяване на абонамент; цени на реклама (005J).
**Блокирано:** публикуване на документи, пилот на абонаменти, Connect pilot, миграция в Production. **Следва:** точка 9 от D19 — ставка на данъка върху дохода (15% срещу 10%) — за счетоводителя; след нея — финално обобщение на D19.

## D29. Точка 9 от D19 (данъчна ставка) и D28 Фаза 0 — Foundation (реализирана локално и в Sandbox, 2026-12-17)

### D29.1 Точка 9 — нерешен въпрос към счетоводителя (без допълнителен анализ)
Страницата на НАП „Облагане на продажби в интернет“ (D3) споменава **едновременно 15% и 10%**. Въпрос: *коя ставка/режим се прилага за дохода от дейността на оператора (вариант B: физическо лице; вариант A: ЕООД) и за доходите на производителите — по занятие, чл. 28 ЗДДФЛ или друго основание; нормативни разходи; осигуровки?* Остава **непотвърдено**; не се влияе от кода.

### D29.2 Липсващите задачи за абонаментно фактуриране от D22 — изрично в общия план
Остават **задължителни** (не са част от Фаза 0; фаза 2–3 на D28): (1) **собствена номерация** на документи (без пропуски, по периоди) → T1; (2) **архив/регистър** на фактури и кредитни известия, неизменяем, със срок на съхранение → T1; (3) **кредитни известия** при връщане/корекция → T4; (4) **фактуриране на платформените комисионни** (месечно, нетно, без праг) → T2/T3; (5) **данни на издателя и получателя** (фирма/ФЛ, ЕИК, адрес, ДДС, TIN) → U7 + `shop_private` (Фаза 0 осигурява частното хранилище); (6) **конфигурация на данъчния режим** (ДДС да/не, ставка, основание, без вградени непотвърдени правила) → конфигурируема таблица като `legal_rules`; (7) **собствено изпращане по имейл** на фактурите (Resend, `PRINTINGBG_EMAIL_ALLOWLIST` докато не е разрешено) → T3; (8) **изтегляне от панела** (PDF/HTML + CSV) → T5/T7; (9) Stripe invoice URL/PDF остават временен източник за абонаментите (вече в `/dashboard/subscription`); (10) **админ преглед и експорт** → T6/T7; (11) тестове на инварианти → T8; (12) Sandbox проверка на `application_fee` → T9. Нищо от това не е реализирано във Фаза 0 и не се издават реални фактури.

### D29.3 Реализирано във Фаза 0
**Миграция** `supabase/production/005j-00-foundation.sql` (папката `supabase/migrations` е извън Git; файлът е проследен в `production/` като другите SQL файлове; в Sandbox е приложен от същия файл) — само добавъчна, идемпотентна, **не е приложена в Production** (отказва Production проекта, освен при изрично `printingbg.allow_production='yes'`, което само одобрен Production run задава):
- **U1** `seller_profiles` (тип: unset/hobbyist/trader_individual/trader_company; статус: unconfirmed/pending/confirmed/restricted; декларирана търговска дейност), `legal_declarations` (версирани текстове, **неизменяем текст**, по подразбиране **неактивни**, без изтриване), `seller_declarations` (append-only история), функция `seller_declare` (собственикът само декларира, **никога не потвърждава**; изисква активна декларация и собственост върху магазина), `seller_set_verification` (само service_role, **одитира се в същата транзакция**).
- **U6** всеки съществуващ магазин получава ред `unset/unconfirmed` (без автоматично определяне като любител); тригер за новите магазини; нищо не се скрива, нито се променя в `shops`.
- **Конфигурируеми неактивни правила** `legal_rules` (6 реда, всички `enabled=false`): `require_seller_declaration`, `card_requires_confirmed_seller`, `show_seller_badge`, `withdrawal_button`, `gpsr_listing_fields`, `dac7_reporting` — **никой код не ги изпълнява във Фаза 0**.
- **G6** `shop_private` (юридическо име, адрес, TIN, имейл — **само собственикът** през RLS) и изглед `shops_public` с изричен списък колони (без owner_id, phone, ЕИК/ДДС/фирма, Stripe, план); баджът е NULL, докато `show_seller_badge` е изключено. Анонимните достъпи до личните таблици са отнети. **Забележка:** таблицата `shops` и политиката ѝ „Shops are viewable by everyone“ са **непроменени** (сайтът ги чете директно: телефон, „издава фактури“ са публични по дизайн) — **преминаването на публичните заявки към изгледа и отнемането на колоните (напр. `stripe_*`, `owner_id`) от `anon` е Фаза 1** (иначе би нарушило съществуващи функции).
- **R10/G9** `audit_log` (append-only: UPDATE/DELETE/TRUNCATE блокирани; запис само през `audit_record` за service_role; **метаданни ≤ 4 KB, отказва ключове с лични данни/тайни**; четене само operator+).
- **G1** `consent_records` (grant/denied/withdrawn по цел; **без IP и user agent**; версия на текста; идемпотентно; **20/час на посетител**; собственикът чете само своите, super_admin всички; при изтриване на потребителя `subject_id` става NULL → записът се запазва анонимизиран). **Не зависи от приемане на аналитични бисквитки** — отказът и оттеглянето също се записват.

**Код:** `src/lib/foundation/{audit,consent,consent-client,seller}.ts`; `POST /api/consent` (валидация, ≤2 KB, 429/503, без IP); `POST /api/seller/declare` (само логнат собственик, одит); `src/lib/analytics.ts` — `saveAnalyticsConsent` вече докладва избора (best-effort, не променя избора; оттегляне = отказ след даване). **Без UI промени** (Premium Minimal дизайнът не е докосван); баджове/форми — Фаза 1.

### D29.4 Тестове и проверки
- `tests/005j-foundation.test.mjs` — **2/2**: валидатори (невалиден/небезопасен вход, без IP поле) и **реален PostgreSQL (PGlite)**: добавъчност и идемпотентност, **съществуващите данни непроменени**, U6 `unset/unconfirmed` за всички, всички правила изключени, **Production guard**, неизменяеми/неактивни декларации, собственост, **собственикът не може да се потвърди**, append-only, одит с отказ на лични ключове, достъп по роли, consent (отказ/оттегляне/дедуп/без лични колони/rate limit/RLS), `shop_private` само собственик, `shops_public` без частни колони, бадж само при включено правило.
- `tests/analytics.test.mjs` — **9/9** (тестът е допълнен със заместител за новия модул; поведението на аналитиката е непроменено).
- `tsc --noEmit` и `eslint` на променените файлове — чисти.
- **Sandbox (hyhy…, маркер `billing_sandbox`, не Production):** миграцията приложена два пъти (идемпотентно): магазини **11 → 11**, 11 профила `unset/unconfirmed`, 0 без профил, 0 включени правила, 0 активни декларации, RLS включен на 7-те нови таблици, **anon е отказан** за audit/consent/seller/shop_private, `shops_public` чете. Production не е докосван.

### D29.5 Променени файлове
`supabase/production/005j-00-foundation.sql`, `src/lib/foundation/{audit,consent,consent-client,seller}.ts`, `src/app/api/consent/route.ts`, `src/app/api/seller/declare/route.ts`, `src/lib/analytics.ts` (+4 реда), `tests/005j-foundation.test.mjs`, `tests/analytics.test.mjs` (стъб), този отчет. Няма deployment, push, Production SQL, плащания, имейли, платени услуги.

### D29.6 Блокери и следваща фаза
**Блокери:** Production прилагане (отделно одобрение + резервно копие + Production SQL файл с guard); публикуване на декларации и баджове — юридическо потвърждение; активиране на правила — само след потвърждение. **Не е направено:** UI за избор на тип/декларация; логване на админ четения (G9 прилага се при първия админ екран); `privacy`/retention политики (G5); автоматично изтриване на consent записи.
**Следва — Фаза 1 (идентичност и обозначения):** U2 форма с проверки, U3 бадж/данни за продавача, U4 админ преглед (с одит), R2 декларация преди поръчка, R5 GPSR полета, R1 „Как работи класирането“; плюс G6 довършване — публичните заявки към `shops_public` и отнемане на ненужните колони от `anon`, всичко **изключено по подразбиране**.

## D30. D28 Фаза 1 — идентичност, обозначения, достъп до данни (реализирана локално и в Sandbox, 2026-12-17)

Без Production промени, deployment, push, плащания, имейли, платени услуги. Всичко, което зависи от правно потвърждение, е **изключено по подразбиране** (9 правила в `legal_rules` = `false`; декларациите са неактивни; правните чернови са непубликувани).

### D30.1 Прехвърляне на публичните заявки и ограничаване на достъпа (G6)
- **SQL** `supabase/production/005j-01-public-access.sql` (НЕ е приложен в Production; отказва Production проекта без `printingbg.allow_production='yes'`; идемпотентен): column-level `SELECT` върху `shops` за `anon`/`authenticated` — **скрити** `vat_number`, `company_address`, `plan_id`, `plan_expires_at`, `plan_starts_at`, `billing_*`, всички `stripe_*` (освен публичните флагове `stripe_*connect_charges_enabled`); **`owner_id` е скрит от `anon`**, но остава четим за `authenticated`. Причина (измерена): 18 съществуващи RLS политики (conversations, orders, messages, order_items, request_offers…) оценяват `shops.owner_id` като извикващия потребител — без правото те дават `permission denied`. Скриването и за влезли потребители изисква пренаписване на тези политики (отделна задача + одит на Production политиките). Единствената политика, която анонимният каталог оценява (`listings`: „Shop owners can manage their listings“, `TO public`), е пренаписана с `SECURITY DEFINER` помощник `is_shop_owner()` (същото значение; SQL-ът отказва, ако политиката не е в очакваната форма — **Production преглед преди прилагане**).
- **Изглед `my_shop`** (само собственикът, всички колони) и разширен **`shops_public`** (явен списък, без частни колони; баджът е `NULL`, докато правилото е изключено).
- **Код:** 27 заявки с потребителски клиент и `owner_id` филтър (`dashboard/*`, `plans`, `open-shop`, `messages`, `Navbar`, `DashboardShell`, `api/listings/*`, `api/dashboard/plan-transition/*`) → `my_shop`; публичните `stores`, `stores/[slug]`, `grad/[slug]` → `shops_public` с явен списък колони; `api/orders` и `api/orders/[id]/status` вече намират `owner_id` на продавача през сървърния клиент; „В платформата от“ в магазина се взима сървърно. Страниците, които вече ползват сървърния клиент (начало, каталог, обява), не са променяни.
- **Открит факт:** на този проект **новите таблици не получават автоматично права** нито за `anon/authenticated`, нито за `service_role` → в 005j-00 и 005j-01 са добавени явни `GRANT`-ове (без тях API-тата на Фаза 0 не биха работили в Sandbox/Production). Проверете същото при Production прилагане.

### D30.2 Проверка на директния API достъп (Sandbox PostgREST, реални логини) — `scripts/sandbox-rest-access-check.mjs`, **74/74 PASS**
Като **anon**, **купувач**, **собственик (maker)** и **администратор (admin)**: `shops?select=*`/`stripe_*`/`plan_id`/`vat_number`/`company_address`/`billing_interval` → отказ; `owner_id` → отказ за anon (позволен за влезли — вж. по-горе); публичните колони и вграждането на `shops` в `listings` работят; `shops_public` без частни ключове; `audit_log`/`consent_records`/`seller_declarations`/`shop_private` скрити или само собствени (admin чете одита); `my_shop` само собственият ред + вграждане на `plans`; собственикът обновява собствения магазин, не чужд и не може да смени `owner_id` към чужд; не може сам да потвърди статуса си; admin вижда всички `seller_profiles`.

### D30.3 Реализирани функции (всички зад изключени правила)
- **U2** `SellerStatusPanel` в „Настройки → Фирма“ (тип, условни полета за търговец, активна декларация, отметка): невидим, докато `seller_type_form` е изключено **и** няма активна декларация. API: `GET /api/seller/status`, `PUT /api/seller/private` (само собственик, RLS), `POST /api/seller/declare` (от Фаза 0).
- **U3** `SellerBadge` в профила на магазина (празен, докато `show_seller_badge` е изключено или типът е „не е избран“).
- **U4** `/admin/sellers` + `PATCH /api/admin/sellers/[id]/verification` (operator+, одитирано в същата транзакция; четенето на страницата също се одитира; **не скрива и не ограничава магазини**); навигация за operator+.
- **R2** `SellerStatusNotice` преди поръчка (зад `seller_status_before_order`; текстът е чернова за юриста).
- **R5** таблица `listing_gpsr` (публично четене, запис само от собственика), `PUT /api/listings/[id]/gpsr` (404 при изключено правило; връща липсващите задължителни полета), `GpsrInfo` на обявата. **Не** се блокира публикуване на обява (изпълнение при включване — Фаза 4/след потвърждение).
- **R1** `/kak-raboti-klasiraneto` (**404 при изключено `ranking_transparency`**); текстът идва от `src/lib/ranking-info.ts`, а тест го сверява с реалните заявки (по подразбиране `promo_rank` ↓, `created_at` ↓; най-нови; цена; най-гледани; значките и планът не влияят на реда).
- **U9/R11/G11** таблица `legal_documents` (чернова/публикуван/оттеглен), публично `/legal/[slug]` само за `published` (иначе 404), `/admin/legal` за operator+; 5-те чернови са заредени **само в Sandbox** (статус `draft`, извън Git и deployment); публичен достъп — 404 (проверено).

### D30.4 Тестове
`tests/005j-phase1.test.mjs` **3/3** (GPSR валидация; ранкингът срещу реалните заявки; реален PostgreSQL: колонни права за anon/authenticated, `owner_id` политика, анонимен каталог след пренаписаната политика, собственикът управлява обявата, чужд не може, `my_shop`, обновяване на собствения магазин, `shops_public`, правилата изключени, GPSR RLS, чернови на документи невидими, Production guard). Общо със `005j-foundation`, `analytics`, `billing`, `005i-connect-status`: **35/35**. `tsc` чист; `eslint` чист. Sandbox `next build` — OK (нови маршрути в списъка); работещ локален сървър: начало/магазини/град/планове 200; `/kak-raboti-klasiraneto` 404 при изключено и 200 при включено; чернова `/legal/…` 404; `/admin/sellers` без вход → 307; `POST /api/consent` записа отказ; обява показва R2 и GPSR само при включени правила. **Върнато:** всички правила `false`, декларацията неактивна, профилите `unset/unconfirmed`, тестовите GPSR ред изтрит; локалният сървър спрян. (1 тестов ред за отказ остава в Sandbox `consent_records` — таблицата е append-only.)

### D30.5 Променени файлове
SQL: `supabase/production/005j-00-foundation.sql` (+grants, изглед), `005j-01-public-access.sql`. Код: `src/lib/foundation/{rules,gpsr}.ts`, `src/lib/ranking-info.ts`, `src/components/seller/*`, `src/components/admin/SellerVerificationTable.tsx`, `src/app/{admin/sellers,admin/legal,legal/[slug],kak-raboti-klasiraneto}`, `src/app/api/{seller/status,seller/private,admin/sellers/[id]/verification,listings/[id]/gpsr}`, 27 заявки в 23 файла (`my_shop`), `stores*`, `grad/[slug]`, обява, настройки, навигация, `api/orders*`. Тестове: `tests/005j-phase1.test.mjs`; скрипт `scripts/sandbox-rest-access-check.mjs`.

### D30.6 Блокери и следваща фаза
**Блокери:** (1) Production прилагане на 005j-00/01 — отделно одобрение, резервно копие, **преглед на реалните Production политики на `listings` и грантовете** (D30.1), миграция на 30-те магазина; (2) скриване на `owner_id` и за влезли — пренаписване на 18-те политики; (3) включване на правила, публикуване на декларации/текстове/баджове — юридическо потвърждение; (4) UI визуално е проверен само през HTML/сървър, не с влязъл потребител (панелът в настройки и админ страниците — ръчна проверка на собственика в Sandbox).
**Следва — Фаза 2 (финансова основа):** T9 Sandbox проверка на `application_fee` при direct charge → T1 регистър на фактури/кредитни известия → T2 ledger на комисионни (кумулативно закръгляване, защита от двойно връщане) → T8 тестове на инварианти.


## D31. D28 Фаза 1б и Фаза 2 — защита на `owner_id`, T9, T1, T2, T8 (локално и в Sandbox, 2026-12-17)

Само Sandbox и локално. Production, push, deployment, реални плащания, Live права и платени услуги — не са докосвани.

### D31.1 Защита на `owner_id` (приемане на Фаза 1)
- `supabase/production/005j-02-owner-id-protection.sql`: всички 18 RLS политики (`orders`, `order_items`, `conversations`, `messages`, `request_offers`, `seller_profiles`, `shop_private`, `listing_gpsr`, `shops` UPDATE) са пренаписани към SECURITY DEFINER `is_shop_owner()` със същия смисъл; функцията `protect_conversation_counters` (invoker) също; `owns_marketplace_image_path` става definer. Скриптът **прекъсва без промяна**, ако политика има неочаквана форма (защита при разлика с Production). После `owner_id` се отнема от `anon` и `authenticated`. Остава SELECT само за `service_role`; `INSERT` политиката (`auth.uid() = owner_id`) чете новия ред и не иска SELECT право.
- Проверка в Sandbox (anon, купувач, собственик, администратор): **99/99 PASS** — всеки акаунт вижда **точно** очаквания набор от поръчки, артикули, чатове и оферти (очакваното се изчислява със service ключ), собственикът променя своя ред, чужд — не; участник праща съобщение и обновява разговор (тригерът за броячи), неучастник — не; `owner_id` е отказан за anon/authenticated (и през embed).
- Тест `005j-phase1` на реален PostgreSQL: 3/3 (вкл. идемпотентност и отказ за Production на 005j-02).
- Commit `d03faba`.

### D31.2 Визуална проверка в Sandbox (автентикирани тестови акаунти, локален сървър)
- **Собственик:** `Настройки → Фирма` показва „Статут на производителя“ със 3 типа; при „Търговец – физическо лице“ се появяват условните полета (име, адрес, ЕИК/ТИН, имейл); „Декларирам…“ + запис → „Декларацията е записана. Статусът ти остава „Непотвърден“…“. Записа се `shop_private` и одит.
- **Администратор:** `/admin/sellers` (мобилен изглед, Premium Minimal) показва 11 магазина, тип, декларация и статус; смяна на статус → „В процес на проверка“ записа `seller_profiles` и ред в `audit_log`. Магазините не са скривани.
- Връщане: всички правила `false`, декларации неактивни, профили `unset/unconfirmed`, тестовите редове изтрити; сървърите (3300, помощния за вход) спрени. Не е проверен само `/admin/legal` визуално (покрит през HTTP/API в D30).

### D31.3 T9 — реална Stripe Sandbox проверка (`scripts/sandbox-application-fee-probe.mjs`, само `sk_test_`, тестови PaymentIntents на Sandbox свързан акаунт)
| Случай | Резултат |
|---|---|
| Директно плащане 10,00 € с комисионна 1,00 € | Stripe таксата за обработка (1,57 €) е за сметка на **продавача**; нето 8,43 €; комисионната се взема от баланса на продавача |
| Пълно връщане **без** `refund_application_fee` | комисионната **не се връща** (0 от 1,00) |
| Пълно връщане с `refund_application_fee=true` | връща се 1,00 € |
| 3 частични връщания (333+333+335 от 1001) с флага | кумулативно 33, 66, 100 — Stripe закръгля надолу; общо = комисионната |
| Частично връщане без флаг + отделно връщане на част от комисионната (идемпотентен ключ) | 40 от 100; повторение с ключа връща същия обект |
| Опит за връщане над остатъка | **отказан** от Stripe („…greater than unrefunded amount on fee“) |

Изводи: (1) платформата **не инициира** Stripe връщания (Live ключът няма Refunds и не трябва да получава); комисионните корекции се водят в собствения ledger и кредитни известия. (2) Ако продавачът върне със флага, Stripe вече е върнал част — ledger-ът не я кредитира повторно. (3) Закръглянето на Stripe е надолу, нашето — половин нагоре: затова ledger-ът отчита `stripe_fee_refunded_cents` отделно и никога не кредитира над комисионната.

### D31.4 T1 + T2 — SQL `supabase/production/005j-03-commission-ledger.sql` (Sandbox; Production отказва без изрично разрешение; нищо не чете новите таблици)
- Конфигурируем данъчен режим: `tax_regimes` (два **изключени** placeholder-а, ставка не е потвърдена — въпросът 15%/10% остава към счетоводителя, D29.1) и `billing_settings.issuer` (празно = издаване невъзможно). Издаване без включен режим, издател или получател се отказва.
- Ledger: `commission_charges` (cumulative `refunded_cents`, `stripe_fee_refunded_cents`, `credited_cents`, `reconcile_needed`), `commission_events` (идемпотентност по Stripe event id), `commission_entries` (append-only, `accrual`/`credit`, еднократно присвояване към документ). `commission_accrue()` — идемпотентно; противоречив повтор се отказва; 0% (наложен платеж) не създава запис. `commission_apply()` — кумулативно закръгляване (половин нагоре върху кумулативния дял, никога над комисионната), без повторно кредитиране на върнатото от Stripe, ограничение на входа до такса/плащане, спорове (`dispute_lost` = цялата комисионна); закъснял fee refund след кредит само вдига `reconcile_needed` — ръчно решение.
- Регистър: `billing_documents` (`invoice`/`credit_note`, черновa → издаден, безпропускова номерация по серия и година в същата транзакция, снимки на издател/получател, издаден документ е неизменим и не се трие), `billing_document_lines` (неизменими след издаване), `billing_commission_draft()` (един проход; записи от вече издадена фактура отиват в кредитно известие, свързано с нея; оригиналът не се променя). Всички таблици и функции — само `service_role`.
- Sandbox: приложено идемпотентно; anon → 401 на всички таблици и RPC; service_role → 200.

### D31.5 T8 — `tests/005j-ledger.test.mjs` (PGlite, 9 теста, 9/9)
Идемпотентност и противоречив повтор; кумулативно закръгляване (5 разделяния, вкл. 1 цент и 999/100) → кредитът е точно комисионната; replay, остарял и свръх-размерен събитие не променят нищо; върнато от Stripe не се кредитира пак, късен fee refund → `reconcile_needed`; изгубен спор; append-only; безпропускова номерация, неизменимост, изключен режим, конфигурируем ДДС (placeholder, не потвърдена ставка); кредитно известие към издадената фактура; браузърни роли без достъп.

### D31.6 Блокери и следваща фаза
- Не е свързано към поток: `commission_accrue/apply` още не се викат от webhook/API (T3–T5 и интеграция са Фаза 3 по D28.1); Production прилагането на 005j-00…03 иска отделно одобрение, backup и преглед на реалните политики/грантове.
- Данъчен режим, издател, ставка, нумерация и тълкуване на `reconcile_needed` — потвърждава счетоводител (D28.3).
- **Следва Фаза 3:** T3 месечна фактура + имейл (зад изключен флаг), T4 кредитно известие при връщане (webhook → `commission_apply`), T5/T6 панел и админ, T7 CSV; запазени са всички задачи D22–D28.


## D32. D28 Фаза 3 — фактуриране, кредитни известия, панели, CSV, връзка с webhook (локално и в Sandbox, 2026-12-17)

Само Sandbox и локално. Production, push, deployment, реални плащания, Live права и платени услуги — не са докосвани. Данъчните режими остават **изключени**; всичко ново е зад два изключени превключвателя.

### D32.1 Корекция на модела на комисионната (важно разграничение)
В D31 кредитът изключваше върнатото от Stripe, което оставяше фактурата завишена. Сега са три отделни числа, които никога не се събират:
- **Кредит** (`credited_cents`) — пълното намаление във фактурите/кредитните известия (счетоводен факт).
- **Върната от Stripe** (`stripe_fee_refunded_cents`) — само каквото Stripe е **отчел** като реално върнато (чете се от `application_fee.amount_refunded`, не се приема и не се създава).
- **Дължима, но невърната** (`unreturned_cents`, генерирана колона = кредит − върнато, ≥ 0) — платформата още дължи на продавача; нищо в системата не я изплаща и не се отчита като връщане.
Късно върнато от Stripe само превръща „дължима“ в „върната“ — без втори кредит. Една комисионна се начислява веднъж на плащане, независимо кое събитие (completed/async_succeeded/retry) я докладва първо.

### D32.2 Връзка с реалните webhook обработчици (`src/lib/billing/webhook.ts`, `ledger.ts`)
- Платена картова поръчка (проверена `paymentSnapshot`) → `commission_accrue`. `charge.refunded` → `commission_apply(kind=refund)` с `amount_refunded` и върнатата от Stripe част (четена от Stripe). `application_fee.refunded` → `fee_refund`. Спор със статус `lost` → `dispute_lost`.
- Превключвател `legal_rules.commission_ledger` (**изключен**; грешка при четене = изключен). Грешка на ledger **не се поглъща**: webhook връща 5xx и Stripe повтаря (всичко е идемпотентно по event id); ако събитието пристигне преди начисляването, повторението го урежда.
- D22: платена Stripe фактура за абонамент (`invoice.paid`) → чернова на документ (`billing_subscription_draft`, идемпотентна по `in_…`; превключвател `commission_invoicing`). Не се издава от webhook.
- Няма създаване на Stripe връщане, прехвърляне или изплащане (тест по сорс); Live правата не се разширяват.

### D32.3 T3/T4/U7 — фактуриране и имейл (`invoicing.ts`, `/api/cron/commission-invoices`)
- Cron (дневно, 404 без `PRINTINGBG_COMMISSION_INVOICING=true`; нищо не прави без превключвател `commission_invoicing`, конфигуриран издател `billing_settings.issuer` с `tax_regime` и **включен** режим — иначе връща причината).
- Прави чернови за предходния месец (записите се „заявяват“ еднократно; повторно пускане не намира нищо), издава фактури и **кредитни известия към вече издадена фактура** (T4; оригиналът не се променя), подава имейл през опашка `billing_document_emails` със същите защити като платения имейл (allowlist, отложено при квота, 5 опита, Live само с `PRINTINGBG_ENABLE_INVOICE_EMAIL=true`, Sandbox — записващ транспорт).
- U7: получателят се замразява в документа: декларираните лични/фирмени данни (`shop_private`) имат предимство пред старите полета; **без юридическо име не се издава** (остава чернова). Нищо не се измисля.
- Добавено в `vercel.json` (`41 6 * * *`); без ефект, докато не е включен.

### D32.4 T5/T6/T7 — панели и CSV
- Производител `/dashboard/invoices` (нов пункт „Комисионни и документи“): четири числа от D32.1 с ясни етикети, издадени документи, „Изтегли CSV“ (само собствени, магазинът идва от сесията).
- Админ `/admin/billing` (само `super_admin`, само за четене, достъпът се одитира): същите суми, списък „Невърнати или за сверяване“, документи, `/api/admin/billing/export?from&to` (одитиран, валидира датите).
- CSV: BOM за Excel, RFC 4180, десетични суми, защита от CSV injection (`'` пред `= + - @`), 20 колони (номер, тип, връзка, получател, ЕИК, режим, период, ред, сума, нето/ДДС/бруто).
- Премиум минималистичен дизайн, съществуващите компоненти `DashboardHeader/StatCard`.

### D32.5 Проверки
- **Тестове (целеви):** `005j-invoicing` (6: пари/период, U7, CSV, webhook→ledger превключвател и суми, без Stripe refund/transfer/payout, идемпотентен чернови на абонамент и права), `005j-ledger` (10, преработен за D32.1 + една начисляване на плащане), `005j-phase1`, `005j-foundation`, `billing`, `005i-connect-status`, `analytics`: **51/51**. `tsc` и `eslint` чисти.
- **Sandbox от край до край** (локален сървър, временно включени превключватели, тестови данни):
  - ledger → cron: фактури `INV-…` (комисионни нето 2,50 € след 3 записа/кредити + отделна за абонамент 5,99 €) издадени с получател „Sandbox Test ООД“, имейлите `testSent`, втори пуск → 0; късно връщане → **кредитно известие `CN-…` −1,00 € към `INV-…`**; без пропуски в номерацията.
  - Производител (`/dashboard/invoices`): начислена 3,50 €, кредит 0,60 €, върната от Stripe 0,00 €, дължима 0,60 €; CSV 3 реда само за неговия магазин. Админ (`/admin/billing`): 8,00 / 3,60 / 1,00 / 2,60; CSV за период; невалидна дата → 400.
  - **`/admin/legal`** (завършена визуална проверка): 5 чернови, раздвижени, „Чернова — непубликуван“; публичният адрес остава 404 (D30).
  - Върнато в Sandbox: превключватели и режими изключени, издател изтрит, тестовите редове на ledger/документите изтрити (с отключване на тригерите само за почистване), фирмените полета на двата тестови магазина нулирани.
- **Не е проверено:** реален Stripe Sandbox webhook до ledger през релето (връзката е покрита от тестове и код, но не от жив Stripe event); изпращане на реален имейл (Sandbox — записващ транспорт); PDF на документите (не е реализиран, документът е запис + имейл + CSV).

### D32.6 Файлове и commit
SQL: `supabase/production/005j-03-commission-ledger.sql` (D32.1), `005j-04-invoicing-flow.sql`. Код: `src/lib/billing/{ledger,invoicing,invoice-format,finance-views}.ts`, промени в `webhook.ts`, `email.ts`, `navigation.ts`; `src/app/{dashboard/invoices,admin/billing,api/cron/commission-invoices,api/dashboard/invoices/export,api/admin/billing/export}`; `vercel.json`. Тестове: `tests/005j-invoicing.test.mjs`, `005j-ledger.test.mjs`, `billing.test.mjs` (stub). Commit: `8d06544`.

### D32.7 Блокери и следващи стъпки
- **Счетоводител/юрист:** данъчен режим и ставка, издател (име, ЕИК, адрес, ДДС), серия и нумерация, дали сумата по Stripe за абонамент е с ДДС (чернови ги третират като нето), срок и момент на издаване, обработка на „дължима, но невърната“ (компенсиране със следващата фактура или Stripe връщане на комисионна — изисква решение; Live правата не се разширяват без отделно одобрение).
- **Production:** прилагане на 005j-00…04, включване на `commission_ledger`/`commission_invoicing` и env променливите — отделно одобрение, резервно копие, преглед на реалните политики и права; преди включване — Sandbox E2E с реално Stripe събитие през релето.
- **Следва (D28):** U5/U6/U8 (Connect тип/KYC, миграция на 30 магазина, тестове на миграцията), R3–R9, G2–G13; PDF на документ (ако счетоводителят изисква).

## D33. Фаза 3b (PDF, архив, абонаменти, възстановяване, реален webhook) и Фаза 4 (R3, R4, R6, R7, R8)

Само локално и Sandbox. Production, push, deploy, реални плащания и нови платени услуги: не. Всички правни превключватели остават **изключени** (редове в `legal_rules`), а периодите са конфигурируеми плейсхолдъри, **непотвърдени** от юрист.

### D33.1 PDF фактури и кредитни известия
- `src/lib/billing/pdf.ts` (`pdf-lib`, `@pdf-lib/fontkit`, шрифт Noto Sans, OFL; всички нови зависимости са безплатни). PDF се изгражда само от неизменимия снимков запис на документа. Детерминиран: дата на създаване = `issued_at`, без обектни потоци, така че един документ дава същите байтове и еднакъв sha256. Кирилицата е проверена визуално. При код на режим, завършващ на `_unconfirmed`, документът носи видимо предупреждение.
- Архив: таблица `billing_document_files` (005j-04, неизменима чрез `append_only()`, само service_role select/insert). Първото изтегляне записва байтовете и sha256; следващите се сервират от архива и при несъвпадение на хеша връщат 503.
- Защитено изтегляне `GET /api/billing/documents/[id]/pdf`: собственик на магазина или `super_admin`; неиздаден или чужд документ дава един и същ 404. Достъпът на екипа се одитира (`admin.read.billing_pdf`). Връзки „PDF“ в `/dashboard/invoices` и `/admin/billing`.

### D33.2 Защита срещу двойно фактуриране на абонаменти
- По подразбиране абонаментът се фактурира от Stripe: `billing_subscription_draft` връща `null` и регистърът не създава нищо; `billing_issue_document` отказва документ с `source_ref` (`subscription_invoiced_by_stripe`).
- Само ако `billing_settings.subscription_invoicing.source = 'register'` се създава чернова; тя е идемпотентна по Stripe `in_…` (същата фактура след издаване връща вече издадения документ, никога втори). Превключването обратно към `stripe` отново блокира издаването. Решението кой източник е истина остава за счетоводителя.

### D33.3 Надеждно възстановяване на пропуснати събития
- `src/lib/billing/reconcile.ts`, пуска се в началото на cron `/api/cron/commission-invoices` (само чете Stripe): (1) начислява платени `order_payment` плащания, липсващи в ledger (`recon:accrual:{charge}`); (2) препрочита до 20 плащания (най-отдавна проверени) за `amount_refunded`, върната такса (`applicationFees.retrieve`) и загубени спорове; (3) прилага само **растящи** стойности чрез `ledgerApply` със стабилни id (`recon:{charge}:{refunded}:{feeRefunded}`, `recon:dispute:{id}`). Повторно пускане не променя нищо.
- Колона `commission_charges.reconciled_at`.

### D33.4 Реален Stripe Sandbox webhook тест (без Stripe CLI)
Stripe CLI **не е инсталиран** (сваляне на бинарен файл изисква отделно одобрение), затова релето е заместено от `scripts/sandbox-webhook-replay.mjs`: взема **реалните** събития на Stripe Sandbox за плащането, подписва ги локално с тестови webhook тайни и ги изпраща до реалните маршрути `/api/stripe/webhook` и `/api/stripe/connect/webhook` на локален `next start`. Отказва ключ, различен от `sk_test_`. Създадени са реални Sandbox връщания на реални плащания на свързания тестов акаунт.

| Плащане | Такса | Връщане | Начислено в кредит | Върнато от Stripe | Дължимо, невърнато |
|---|---|---|---|---|---|
| ch…01VRLyXT (с `refund_application_fee`) | 0,25 € | 1,00 € | 0,10 € | 0,10 € | 0,00 € |
| ch…0llKlqgB (без флага) | 0,25 € | 1,25 € | 0,13 € | 0,00 € | 0,13 € |
| ch…0iqwXIQA (**не** е пращано по webhook; наваксано от cron) | 2,50 € | 5,00 € | 0,50 € | 0,00 € | 0,50 € |
| ch…00rNyx15 (наваксано от cron) | 0,13 € | 1,25 € | 0,13 € | 0,13 € | 0,00 € |

- Повторна доставка на същите събития: 200, без нови записи (4 записа, нето непроменено).
- Cron `reconcile`: `accrued 2, applied 2, checked 4`; втори пуск `0/0`. Така пропуснатите събития са възстановени без webhook.
- Cron направи реални документи: `INV-2026-000001` с корекция в същия документ (2,00 − 0,50 = 1,50 €), тестов имейл записан (`testSent`).
- PDF: собственик 200, `application/pdf`, 19 865 байта, `%PDF-`; втори отговор идентичен; sha256 от архива съвпада; непознат документ 404. PDF е прегледан визуално.

### D33.5 Фаза 4 (`supabase/production/005j-05-phase4.sql`, идемпотентен, отказва Production без `allow_production`)
Нови превключватели, всички изключени: `personalised_items`, `safety_reports` (`max_per_hour` 5), `terms_notice` (`min_notice_days` 15), `seller_complaints` (`response_days` 15), `legal_mail`; `withdrawal_button` получава `window_days` 14. Записите се правят само през service_role функции; потребителите четат само своите редове (RLS).
- **R3 отказ от поръчка:** `order_withdrawal_request` е идемпотентна (една заявка на поръчка), проверява купувача, срока и персонализираните стоки; **не** сменя поръчката и **не** връща пари. Имейл до купувача и производителя, потвърждение на получаването от производителя. UI: секция в „Моите поръчки“ и в „Жалби и заявки“.
- **R4 персонализирани стоки:** `listing_legal_flags` (публично четене, запис от собственика), бележка преди поръчка на публичната обява и в поръчката; изключението от отказ действа само при включен превключвател.
- **R6 сигнали за безопасност:** публична форма (лимит на час), `/admin/safety`, решение изисква мотиви, скриване на обява само по изрично решение, одит, имейл до подателя и производителя.
- **R7 условия и ограничения:** `terms_notice_create` (само публикуван документ) и `restriction_create` изискват минимален срок от конфигурацията, иначе писмено изключение от поне 10 знака; одит и имейл; `/admin/compliance`. Ограниченията се **записват и съобщават, но не се прилагат автоматично** и няма автоматично скриване на магазини.
- **R8 жалби:** `seller_complaint_submit` (5 на ден, срок за отговор от конфигурацията), отговор само веднъж и с мотиви, имейл. UI `/dashboard/complaints`.
- Имейли: `legal_mail_outbox` (идемпотентен по ключ), cron `/api/cron/legal-mail` (404 без `PRINTINGBG_LEGAL_MAIL` и без правило `legal_mail`; Live имейлите изискват `PRINTINGBG_ENABLE_LEGAL_EMAIL=true`), в Sandbox се записват, не се изпращат. Текстовете потвърждават получаване и не решават права.

### D33.6 Проверки
- **Тестове (целеви):** нов `tests/005j-phase4.test.mjs` (9: PDF валиден и детерминиран, решения за възстановяване, всички SQL функции в PGlite, роли на браузъра, маршрутите са зад правилата) и разширен `005j-invoicing` (защита от двойно фактуриране). Заедно с `005j-phase1/foundation/ledger`, `billing`, `005i-connect-status`, `analytics`: **60/60**. `tsc --noEmit` и `eslint` чисти; `next build` в Sandbox режим успешен.
- **Sandbox през локален сървър и влезли тестови акаунти:** отказ на купувач (идемпотентен, непознат ред 404, персонализирана обява = `rejected personalised`); потвърждение от производителя в UI; сигнал, решение без мотиви 400, с мотиви 200; ограничение с 5 дни срещу минимум 15 = 400, с 20 дни = 200; известие за условия 3 дни = 400, 15 дни = 200 (11 имейла); жалба и отговор; `/admin/safety`, `/admin/compliance`, `/dashboard/complaints` визуално; формата за сигнал и бележката за персонализирана стока се виждат на публичната обява (с кеш 60 с). Одитни записи за четирите вида решения; cron `legal-mail`: 10 `testSent`, повторен пуск без повторно изпращане.
- **Върнато в Sandbox:** всички правила и режими изключени, издател, настройки, документи, ledger, имейли и тестови записи изтрити, поле на компанията нулирано; обявата върната активна. Всички стартирани от мен процеси са спрени.

### D33.7 Файлове и commit
SQL: `005j-03`, `005j-04` (доработени), `005j-05-phase4.sql`. Код: `src/lib/billing/{pdf,reconcile}.ts`, `fonts/noto.ts`, `src/lib/foundation/{legal-api,legal-mail,rules}.ts`, `src/lib/email.ts`, маршрути `api/billing/documents`, `api/cron/{commission-invoices,legal-mail}`, `api/orders/[id]/withdrawal`, `api/seller/{withdrawals,complaints}`, `api/listings/[id]/legal-flags`, `api/safety-reports`, `api/admin/{safety-reports,terms-notices,restrictions,complaints}`; интерфейс `src/components/legal/*`, страници `/dashboard/complaints`, `/admin/safety`, `/admin/compliance`, `my-orders`, `listings/[id]`, `listings/[id]/edit`, навигация; `scripts/sandbox-webhook-replay.mjs`; `vercel.json`; тестове `005j-phase4`, `005j-invoicing`, `billing`. Commit: `d50f53f` (локален, не е публикуван).

### D33.8 Блокери и следващи стъпки
- **Юрист/счетоводител:** срокове (отказ 14 дни, известие 15 дни, жалби 15 дни), текстове на имейлите и бележките, формулировката в PDF и кой източник фактурира абонаментите (Stripe или регистър).
- **Релето:** Stripe CLI не е инсталиран; истинско `stripe listen` е възможно само след отделно одобрение за сваляне. Подписаното повторно изпращане на реални събития доказва маршрутите и ledger, но не и доставката от Stripe.
- **Не е автоматизирано:** връщане на пари при отказ, смяна на поръчка и прилагане на ограничения остават ръчни решения; това е умишлено.
- **Production:** прилагане на 005j-00…05, включване на превключватели и env променливи изискват отделно одобрение. Включването на `PRINTINGBG_ENABLE_LEGAL_EMAIL` също.
- **Още отворено от D28:** U5/U6/U8, R9, G2–G13.

## D34. Фаза 5 — GDPR и поверителност (G2, G3, G4, G5, G7, G8, G13; довършване на G6/G9)

Само локално и Sandbox. Production, push, deploy, реални плащания и нови платени услуги: не. **Задължително преди Production активиране (от решението по D33):** директен Stripe webhook delivery тест (реално `stripe listen`/Dashboard endpoint към публичен адрес), не само подписано повторно изпращане. Срокове и текстове са **непотвърдени**; правилата са изключени.

### D34.1 Какво вече съществуваше (без дублиране)
`consent_records` + `consent_record()` (G1, цел `marketing_email`), `audit_log`/`audit_record`, `shop_private`/`shops_public`/`my_shop` (G6), `legal_rules`, `legal_mail_outbox` + cron, `ActionForm`, `legal-api.ts` помощници, `/api/consent`, `/api/account/delete`. Фаза 5 ги използва; новото е в `supabase/production/005j-06-privacy.sql` (идемпотентен, отказва Production без `allow_production`; приложен два пъти в Sandbox).

### D34.2 Реализация
- **G2 съгласия и отписване:** профилът има избор „Маркетингови имейли“ (по подразбиране **не**) на `/account/privacy` (записва се в `consent_records`, източник `account`). Отписване с един клик: `POST /api/marketing/unsubscribe?t=…` (подписан HMAC токен, `PRINTINGBG_UNSUBSCRIBE_SECRET` ≥32 знака; без него няма токен и връзка), страница `/unsubscribe` (GET не променя нищо, само бутонът), винаги работи, **не стои зад превключвател**. Масовият имейл `/api/admin/email` (досега до всички) при включено правило `marketing_consent` праща **само** на `marketing_opted_in()` (последно решение = `granted`), с връзка и `List-Unsubscribe`/`One-Click` хедъри; без секрет отказва. Транзакционните имейли не се засягат. Правилото е изключено, т.е. днешното поведение е непроменено до решение на собственика.
- **G3 експорт:** `privacy_export()` връща само данните на самия човек (профил, адреси, магазин и частни данни, обяви, **собствените** поръчки с адрес/телефон, съобщения, отзиви, заявки, любими, съгласия, заявки по GDPR). Като продавач вижда **без** контактни данни на купувачи; без ledger/фактури/вътрешни полета. Самообслужване `GET /api/account/privacy/export` (до 5 на ден, одит с броячи) и служебен експорт за заявка „достъп/преносимост“ след потвърдена самоличност (само `super_admin`, одитиран).
- **G4 изтриване/анонимизация:** `privacy_erasure_check()` (само четене) връща **блокери**: неприключени поръчки (купувач/продавач), активен абонамент, свързан Stripe акаунт, нефактурирана комисионна, чернова на фактура, чакащо съгласуване на ledger, отворен сигнал/жалба. `privacy_erase()` изпълнява само ако: заявка „изтриване“ на същия човек, потвърдена самоличност, въведено `ERASE:<8 знака>`, празен списък блокери, `super_admin`. Анонимизира профил (имейл → `erased-…@deleted.invalid`), адреси, телефон/адрес/бележки в **собствените** му поръчки, съобщения (`[изтрито]`), заявки, любими, известия, частни данни и фирмени полета на магазина (скрит, обявите скрити). **Запазва:** поръчките като финансов запис, фактури/кредитни известия, ledger, регистъра на съгласията, одита. Входът се блокира (`ban`) и имейлът се подменя; auth потребителят **не се трие** (каскадата би засегнала магазини и финансови редове). Втори опит: `request_closed`. Стария `/api/account/delete` при включено `privacy_requests` само подава заявка за изтриване, иначе е непроменен.
- **G5 срокове и почистване:** таблица `retention_policies` (5 политики: изпратени правни имейли, прочетени известия на плана и на поръчки, адрес/телефон на купувача в приключени поръчки, бележки в приключени GDPR заявки) — всички **изключени и без срок**; минимум 30 дни; задава се само от `super_admin` (одит). `retention_run(apply)`: без правило `data_retention` не прави нищо; по подразбиране **само отчет**; `apply` е отделно действие с потвърждение. Cron `/api/cron/retention` (седмично, 404 без `PRINTINGBG_RETENTION_CLEANUP=true`) прилага само ако `auto_apply=true`. Не засяга неизменимите таблици (фактури, ledger, одит, съгласия).
- **G7 панели:** потребител `/account/privacy` (избор за имейли, изтегляне, подаване на заявка, списък със срокове); админ `/admin/privacy` (заявки: потвърждение на самоличност, приключване/отказ **с мотиви**, веднъж удължаване с мотиви, срок, просрочени в червено, експорт, панел за изтриване, политики за съхранение). Заявка по вид е идемпотентна, до 3 на ден; срокът е настройка (30 дни, непотвърдено).
- **G8 регистър на инциденти:** `/admin/incidents` (`super_admin`), таблици `security_incidents` и неизменим `security_incident_events`; срок за уведомяване от конфигурация (72 ч, **непотвърдено**, само показва дата, нищо не изпраща); затваряне изисква записани мерки; затворен е окончателен; без лични данни в текста.
- **G13 данни на купувачи:** сега продавачът вижда адрес/телефон на купувача само в **своите** поръчки (RLS непроменена, нужно за изпълнение); добавено: експортът на продавача не съдържа контакти на купувачи; адрес и телефон в приключени/отказани поръчки се занулят по политика `order_buyer_contact` (срок се определя от собственика; **суми и статус остават**); при анонимизация на купувач адресът му се чисти от всичките му поръчки. Не е променян достъпът на продавача до активна поръчка (изисква решение: изглед с по-малко колони за приключени поръчки).
- **G6/G9 довършване:** `/admin/users` (списък с имейли) вече се одитира (`admin.read.users_list`, само брой); всички нови админ страници записват `admin.read.*`; масовият имейл се одитира (`admin.broadcast`, брой и дали е приложено съгласие). Целева REST проверка на новите таблици (`scripts/sandbox-rest-access-check.mjs`): инциденти, политики, правна поща недостъпни за anon/производител/купувач/админ през API; `privacy_requests` само собствени редове; `privacy_export` и `retention_run` не се извикват от браузър роли; консенти — само собствени.

### D34.3 Проверки
- **Тестове (целеви):** нов `tests/005j-phase5.test.mjs` — 9 теста в PGlite: правила/политики изключени; заявки (идемпотентност, лимит, мотиви, един срок за удължаване, финалност); експорт (без чужди данни); изтриване (блокери, самоличност, потвърждение, запазване на финанси и съгласия, чужди съобщения/поръчки непокътнати, повторно изпълнение); инциденти; съхранение (dry run, apply само допустими, активни поръчки недокоснати); токен за отписване (подпис, подправяне, липсващ секрет); роли на браузъра; маршрутите са зад правило/роля, без `deleteUser`. С останалите набори: **69/69**. `tsc` и `eslint` чисти; `next build` в Sandbox режим успешен.
- **Sandbox през локален сървър, влезли акаунти:** избор за имейли (UI), GET на отписване без промяна, невалиден токен 400, POST → `withdrawn`; експорт 200 с 14 секции; заявки (невалидна 400, повторна същата); админ: изтриване без самоличност 409, неверно потвърждение 409, проверка без блокери, изпълнение върху **изолиран тестов потребител** (профил анонимизиран, адреси 0, заявка `completed`, вход блокиран, имейл подменен, одит `privacy.erase`), повторно 400; политика под 30 дни 400, dry run 1, apply изтри 1 от 2 (новият остана); инцидент (валидност 400, затваряне без мерки 400, отбелязано уведомяване); cron retention: без политики само отчет. REST проверка: **127/127** (беше 99).
- **Върнато в Sandbox:** правила и политики изключени, заявки, инциденти, одит на тези действия, съгласия и тестов потребител изтрити; процесите ми са спрени. Масов имейл **не е изпращан** (риск от реална доставка); логиката е покрита от source тест.

### D34.4 Запазено за правно потвърждение (не е реализирано/решено)
Начален момент на срока за отказ, изключения за персонализирани изделия и необходимите доказателства преди поръчка (какво се показва/записва и кога), срокове за отговор по GDPR и удължаване, срокове за съхранение, срок/условия за уведомяване при инцидент, основание за запазване на отзиви и регистъра на съгласията след изтриване, текстове на имейли и политика за поверителност (G11), администратор/ДЗЛ (G12), регистър на обработващите (G10).

### D34.5 Файлове и commit
SQL `supabase/production/005j-06-privacy.sql`. Код: `src/lib/foundation/{privacy,rules,legal-api}.ts`, `src/lib/email.ts`; маршрути `api/account/privacy[/export]`, `api/admin/privacy/[id][/erase|/export]`, `api/admin/{incidents,retention}`, `api/cron/retention`, `api/marketing/unsubscribe`, промени в `api/admin/email`, `api/account/delete`; интерфейс `src/components/legal/PrivacyClient.tsx`, `/account/privacy`, `/admin/privacy`, `/admin/incidents`, `/unsubscribe`, навигация, одит в `/admin/users`; `vercel.json` (`27 3 * * 0`); тестове `005j-phase5`, скрипт `sandbox-rest-access-check.mjs`. Commit: `8ed6719` (локален, не е публикуван).

### D34.6 Блокери и следващи стъпки
- Юрист/ДЗЛ решения от D34.4. Production: прилагане на `005j-00…06`, env `PRINTINGBG_UNSUBSCRIBE_SECRET`, `PRINTINGBG_RETENTION_CLEANUP`, превключватели — само с отделно одобрение; преди това директният Stripe webhook тест.
- Stripe: затварянето на Connect акаунт и отмяната на абонамент при изтриване остават **ръчни** (блокери), без нови Stripe права.
- Неизменими таблици (фактури, ledger) съдържат снимки на получателя; срокът им на пазене и анонимизация след него — за счетоводител.
- Още отворено от D28: U5/U6/U8, R9, G10–G12 (документи), G1 текст на банера.

## D35. Фаза 6 — Stripe Connect (U5, U6, U8), контролирано приключване на връзката при GDPR, корекция на G2

Само локално и Sandbox. Production, push, deploy, реални плащания, разширяване на Live Stripe правата и нови платени услуги: не. Непотвърдените правни правила остават **изключени**; законният статут на производителите **не се определя автоматично**. **Директният Stripe webhook delivery тест остава задължителен преди активиране** (тук са използвани реални Sandbox събития, подписани локално).

### D35.1 G2 — маркетингът не може да заобиколи съгласието (корекция)
Правилото `marketing_consent` е **премахнато** (миграцията го изтрива). `/api/admin/email` взима получателите само от `marketing_recipients()` (последното решение за `marketing_email` = `granted`, активен профил) за всяка аудитория; без `PRINTINGBG_UNSUBSCRIBE_SECRET` отказва. Втора защита в `sendBroadcast`: хвърля `unsubscribe_link_required`, ако за някой получател няма `https` връзка за отписване, така че никой друг извикващ код не може да прати без нея. Тестовото писмо до самия администратор носи връзка към настройките. Транзакционните имейли (поръчки, плащания, правна поща) са отделни пътища и не минават оттук. Проверено: `audience=all` без съгласили се → „Няма получатели“, нищо не се праща.

### D35.2 U5 — тип, декларация, KYC и картови плащания
- **Огледало на Stripe статуса:** `005j-07-connect.sql` добавя към `seller_profiles` `stripe_state`, `stripe_entity_type`, `stripe_type_review`, `stripe_synced_at`, `stripe_state_changed_at`. `seller_stripe_sync()` записва какво казва Stripe; при разминаване между декларирания тип (`trader_company` ↔ `company`, `hobbyist`/`trader_individual` ↔ `individual`) вдига само флаг „за преглед“ и **никога** не пише `seller_type` или `verification_status`. Одитира се само реална промяна.
- **Съществуваща инфраструктура, без дублиране:** `refreshAccount` (вече викан от onboarding, status, поръчка и webhook) записва и огледалото; `accountState` е преместено в `connect.ts` (една логика, `connect-status` го реекспортира), добавено състояние `closed`. Нито един нов Stripe запис.
- **Синхронизация и webhook:** thin събитията (`v2.core.account*`) вече стигат до огледалото през същия `refreshMappedAccount`. Нов cron `/api/cron/connect-sync` (404 без `PRINTINGBG_CONNECT_SYNC=true`, дневно, до 10 акаунта, най-стари първи) препрочита акаунтите само за четене, за да не остане магазин погрешно разрешен/блокиран при изпуснат webhook.
- **Безопасен onboarding:** при включено `seller_type_form` Stripe акаунт се създава само след декларирания тип, и на Stripe се подава съответният `entity_type` (company/individual); без правилото поведението е непроменено.
- **Ограничение на картовите плащания:** `cardEligibility()` + `loadCardEligibility()` (при грешка при четене = не е допустим). Винаги: Stripe `charges` активни и акаунтът не е затворен. **Само при включено** `card_requires_confirmed_seller`: избран тип, статус `confirmed`, Stripe състояние `enabled`, без флаг за разминаване на типа. Прилага се на сървъра в `/api/stripe/order-checkout` и върху бутона за плащане на обявата. Преди това това правило не се прилагаше никъде.
- **Админ:** `/admin/sellers` показва Stripe състоянието и забележка при разминаване на типа.

### D35.3 U6 — безопасна миграция на съществуващите магазини
`005j-07` е само добавяща и идемпотентна (отказва Production без `allow_production`), с `005j-07-rollback.sql`. Попълва огледалото само от флаговете, които `shops` вече има (`enabled`/`unknown`/`not_connected`), и никога не презаписва вече синхронизирано състояние. `scripts/connect-migration-check.mjs` (`snapshot`/`compare`/`report`, само SELECT, Sandbox маркер): отпечатъци на `shops`, `listings`, `orders` и декларирания тип/статус преди и след миграцията. **Резултат в Sandbox: SAME за 11 магазина, 49 обяви, 28 поръчки, 11 профила; миграцията е приложена повторно без разлика.** Отчет: 11 магазина, 2 свързани, 0 без профил, всички `unset/unconfirmed`; при включено правило **0** магазина биха били допустими за карта, докато собственикът/юристът не потвърди статути.

### D35.4 Контролирано приключване на Stripe връзката при GDPR заявка
Блокерът `connect_account_open` вече има път за разрешаване: `/api/admin/privacy/[id]/connect-close` (`super_admin`, заявка „изтриване“ с потвърдена самоличност, въведено `UNLINK:<8 знака>`). `check` е само четене: поръчки в процес, чакащо съгласуване на ledger и **отворени спорове в Stripe** (четене със съществуващия ограничен ключ; неуспешна проверка блокира). `execute`: архивира връзката (`connect_link_archive`, неизменима), занулява акаунта и флаговете на магазина, огледалото става `not_connected`, праща известие (`connect_closed`). **Няма Stripe запис:** акаунтът е на производителя (Full Dashboard), платформата няма право да го затваря; не се местят пари; без нови права. След това блокерът за изтриване на акаунта отпада. Панел в `/admin/privacy`.

### D35.5 Проверки (U8)
- **Тестове (целеви):** нов `tests/005j-phase6.test.mjs` — 6 теста: матрица на допустимост; миграция върху „наследена“ схема (непроменени данни, идемпотентност, rollback); синхронизация и флаг за разминаване, одит само при промяна; приключване на връзката (самоличност, потвърждение, блокери, архив, окончателност, чужд магазин/вид заявка); получатели на маркетинг и роли на браузъра; source проверки (сървърно прилагане, onboarding, без Stripe запис при приключване, синхронизацията не пише тип/статус, G2). Актуализирани `005i-connect-status` (затворен акаунт → `closed`), `billing` (stub за допустимост) и `005j-phase5`. Заедно с останалите набори: **75/75**; `tsc`/`eslint` чисти; `next build` в Sandbox режим успешен; REST проверка 127/127.
- **Реален Stripe Sandbox:** cron `connect-sync` (2 акаунта, 2 синхронизирани, повторно също) → `enabled/individual` и `info_required`; **реални v2 thin събития** на акаунта, подписани с локален секрет и доставени по 2 пъти: 200/200, без странични ефекти; един запис в одита за реалната промяна. Поръчка с правило ON: тип неизбран → 409; `trader_individual` + `confirmed` → 200 и Stripe Checkout (Sandbox); след смяна на декларацията на `trader_company` (Stripe казва individual) → 409 (флаг за преглед). Onboarding: без тип 409; с `trader_company` → реален Sandbox акаунт с `entity_type=company`, огледало `info_required/company`, без флаг. Приключване на връзката: проверка с реално четене на спорове (чист акаунт → без блокери; магазин с 4 неприключени поръчки → блокиран), грешно потвърждение 409, изпълнение → акаунтът архивиран, магазинът без акаунт, известие на опашката, повторна проверка 404.
- **Върнато в Sandbox:** правила изключени, типове/статуси `unset/unconfirmed`, заявки, поща, архив, тестови checkout записи и одит изтрити, количеството на обявата върнато (0), огледалото върнато към изходното. Процесите ми са спрени. Остава един неизползван тестов Stripe акаунт (Sandbox), създаден от проверката на onboarding.
- **Не е проверено:** реално завършване на KYC от производител, Production прилагане, директна доставка на webhook от Stripe до публичен адрес (задължителна преди активиране).

### D35.6 Файлове и commit
SQL `supabase/production/005j-07-connect.sql`, `005j-07-rollback.sql`, правка в `005j-06-privacy.sql`. Код: `src/lib/foundation/card-eligibility.ts`, `src/lib/billing/{connect,connect-status}.ts`, `src/lib/foundation/{privacy,legal-mail,rules}.ts`, `src/lib/email.ts`; маршрути `api/stripe/order-checkout`, `api/stripe/connect/onboard`, `api/admin/privacy/[id]/connect-close`, `api/cron/connect-sync`, `api/admin/email`; интерфейс `/admin/sellers`, `/admin/privacy`, страница на обявата, `PrivacyClient`; `vercel.json` (`53 4 * * *`); `scripts/connect-migration-check.mjs`, `scripts/sandbox-webhook-replay.mjs thin`; тестове `005j-phase6` и коригираните. Commit: `e5f3ce9` (локален, не е публикуван).

### D35.7 Блокери и следващи стъпки
- **Юрист/счетоводител:** кой статут е „потвърден“ и дали да се изисква за карта (правилото остава изключено), допустимост на любители, съответствие тип↔Stripe entity (дали „физическо лице“ в Stripe е допустимо за `trader_company`).
- **Production:** прилагане на `005j-00…07`, env `PRINTINGBG_CONNECT_SYNC`, превключватели — само с отделно одобрение; преди активиране директният Stripe webhook delivery тест (реален endpoint) и еднократен `connect-migration-check report` срещу Production (само четене, с отделно одобрение).
- Затварянето на самия Stripe акаунт остава на производителя; платформата само прекратява връзката.
- Още отворено от D28: R9 (DAC7), G10–G12 (документи), G1 текст на банера, неизменими снимки на получателя във фактури.

## D36. Фази 7–8: DAC7 (условно), документация, закъснели финансови събития, Production runbook

Само документи и проверки в Sandbox. Production, push, deployment, реални плащания и нови платени услуги: не. Нищо правно не е публикувано. Придружаващи файлове: `docs/mission-005j-legal-package.md` (въпроси, G10, G11/G12, G1) и `docs/mission-005j-production-runbook.md`.

### D36.1 Фаза 7 — DAC7 / R9: **условна задача, изключена, не се събират ТИН/ЕГН**
**Статус:** правилото `dac7_reporting` остава `DISABLED`; няма код, таблици или полета за DAC7. Приложимостта (оператор на отчитаща платформа, прагове, изключения, първа отчетна година, срок) е въпрос Ю2 и **не е потвърдена**; фактите за прагове/срок от D27 са непроверени срещу официален текст.

**Техническа спецификация (за изпълнение само след потвърждение):**
1. **Обхват на дейностите.** Единица за отчет: производител (магазин) × календарна година × тримесечие. Източник `orders` (`shop_id`, `total_amount`, `platform_fee`, `payment_method`, `status`, `created_at/completed_at`):
   - **Карта** (`card`, `billing_checkouts` paid): възнаграждението е известно и проверимо в Stripe (`charge`, `amount`, `fee`); възстановяванията идват от ledger (`commission_charges.refunded_cents`, `commission_entries`), спорове загубени — `dispute_lost`.
   - **Наложен платеж** (`cod`) и **лична среща** (`in_person`): платформата не вижда плащането; налично е само поръчана сума и статус `completed`, потвърден от страните. Това е слабо доказателство → въпрос С4/Ю2: дали и как се включват (само `completed`, по `completed_at`, сума = `total_amount`, с отбелязан източник „декларирано“).
   - **Индивидуални поръчки** (заявка → приета оферта → поръчка): включват се като обикновени поръчки по `payment_method`; **[да се потвърди]**, че всяка приета оферта създава ред в `orders` с `total_amount`.
   - Изключват се: `new`, `cancelled`, отказани/върнати изцяло (нетно ≤ 0).
2. **Брой и сума:** на тримесечие — брой отчетни дейности и нетна сума в EUR (тип плащане отделно), такси/комисиони, удържани от платформата (`platform_fee`).
3. **Данни за идентификация на продавача (само ако Ю2 потвърди):** име/фирма, адрес, дата на раждане (ФЛ), държава на пребиваване, ТИН/ЕГН/ЕИК, ДДС номер, финансов идентификатор. **Платформата не ги събира сега.** Варианти (решава юрист): (а) форма за собствено събиране — изисква основание, минимизация, криптиране, отделен достъп, одит (`audit_record`), срок на пазене и изтриване; (б) данните остават само в Stripe KYC (платформата ги не вижда — вероятно недостатъчно). До решение: полето за ТИН **не съществува**.
4. **Предложен модел (не се създава сега):** изглед само за четене `dac7_activity_by_seller_year` (агрегати, без лични данни) + таблица-регистър `dac7_seller_data` (RLS само `super_admin`, неизменяем журнал на промени, без достъп на `anon/authenticated`) + документ за изход (структуриран файл по официалната схема **[?]**), генериран ръчно от админ, никога автоматично изпращан.
5. **Контроли:** правилото е ключ за всичко; „suppress“ за изключени (под праг) продавачи по правилото на юриста; одит на всеки достъп; задържане срещу изтриване на данни за GDPR (`privacy_erasure_check` да получи блокер `dac7_retention`) в рамките на срока по закон **[?]**; уведомление към производителя за събираните данни (политика, G11).
6. **Проверка преди активиране:** тест върху Sandbox данни (карта, наложен, лична среща, частичен/пълен refund, спор), равнение с ledger, сухо изпълнение.

### D36.2 Фаза 8 — документация (всичко в `mission-005j-legal-package.md`, статус ЧЕРНОВА)
G10 регистър на обработващите (Supabase, Vercel, Stripe, Resend, Google GA4/GTM, регистратор на домейн) с цел, данни, място, роля, срок, DPA — всички неизвестни са **[?]**. G11/G12 структура на политика за поверителност и администратор (без правен текст). G1 проект на текст за съгласие с бисквитки (запазва двата равнопоставени избора; **не е внесен в кода**). Единен кратък пакет: **10 въпроса към юриста и 5 към счетоводителя**, всеки с функцията, която блокира.

### D36.3 Production runbook (`mission-005j-production-runbook.md`)
Пълен ред: предусловия → съвместимост стара/нова версия → preflight и backup → dark deployment → миграции 00…07 → превключване → feature flags (8 стъпки с условия) → задължителен webhook тест → kill switch → GO/NO-GO. **Находка (P1, отворена):** 005j-01/02 отнемат `select` върху `shops` и `owner_id` от браузърните роли; `main` не ползва `shops_public`/`my_shop` (0 препратки срещу 39 в новия код), така че старият сайт **може** да се счупи, ако 01/02 се приложат преди превключването, а новият код **изисква** изгледите от 01. Препоръка: разделяне на 01 на добавяща (01a) и отнемаща (01b) част; 01b+02 само в прозореца на promote. Старият код не е тестван срещу новата схема (отделна задача). Липсват rollback скриптове за 00–06 (възстановяване = флагове + grants от снимка + backup); има за 07.

### D36.4 Приключване на Stripe връзка: закъснели събития, възстановявания, задължения, история
Проверено **в реален Sandbox** (магазин `Staging Synthetic Maker`, акаунт Sandbox, връзката в `shops` временно занулена, после възстановена):
- **Закъснели webhook събития** (4 реални събития за 1 плащане + втори плащане): всички `200`; обработката ги разрешава през `billing_checkouts.account_id`, не през `shops`.
- **Неприключени възстановявания/такси:** с изключена връзка ledger приложи реални refund-и от Stripe при reconcile: `accrued 2, applied 4, checked 4, failed 0`; частични суми 125 и 100 (+10 такса) се върнаха правилно, `reconcile_needed=false`.
- **Налични задължения:** `connect_unlink_check` блокира при поръчки в процес и чакащо ledger съгласуване; допълнително — отворени спорове в Stripe (при неуспешна проверка също блокира). Затворени/платени записи не се променят.
- **Исторически финансови записи:** `connect_unlink` не пише в `billing_*`, `commission_*`, `orders`, `listings` (тест върху сорса на функцията); старият акаунт се пази в неизменяемия `connect_link_archive`. Нов тест в `tests/005j-phase6.test.mjs` (7/7).
- **Известно ограничение:** `sellerFinance` (табло на производителя) използва текущия акаунт на магазина за баланс/детайли — след прекъсване показва история от `billing_checkouts`, но баланс/нетни суми от Stripe са „няма данни“. Безопасно (не греши), но е по-малко информативно; по желание — следваща малка корекция (да ползва `account_id` от записа).
- Sandbox върнат: връзката на магазина и флаговете възстановени, правилата изключени, ledger редовете изтрити (`commission_*`; те бяха празни преди проверката), сървърът ми спрян.

### D36.5 Тестове
`tests/005j-phase6.test.mjs` 7/7; `tsc`/`eslint` чисти за променените файлове. Няма нов код в приложението във Фази 7–8 (само документи); общ набор от D35 непроменен (75/75 + новият тест).

### D36.6 Последователност за Production (кратко; подробно в runbook)
(1) ⛔ юридически/счетоводни отговори (пакетът) · (2) решение P1 + тест на стария код · (3) ⛔ preflight + backup + PITR · (4) пробно изпълнение на копие · (5) ⛔ dark deployment без promote · (6) ⛔ миграции 00,03–07, после 01a · (7) ⛔ прозорец: 01b+02 → promote → smoke · (8) ⛔ директен Stripe webhook тест, записан тук · (9) ⛔ флагове един по един с наблюдение · (10) DAC7 само след Ю2.

### D36.7 Оставащи блокери
Юридически Ю1–Ю10 и счетоводни С1–С5; P1; липсващи rollback за 00–06; webhook тест (Stripe CLI не е инсталиран); реално завършване на KYC от производител; Production одобрения; R9 остава условна. Commit: `bcdcf55` (локален, не е публикуван).

## D37. Production Release Preparation (Local/Sandbox; 005J не е започната)

Production, push, deployment, реални плащания и нови платени услуги: не. Бизнес моделът, цените и плановете не са променяни. Файлове: `docs/mission-005j-production-runbook.md` (преписан), `docs/mission-005j-legal-package.md` (допълнен в т. 6).

### D37.1 Реклами и промоции без плащане (т. 8) — **намерена и затворена една дупка**
`scripts/sandbox-ads-access-check.mjs` (27 проверки с реални токени на anon, купувач, производител през PostgREST и Storage). Резултат преди корекцията: **26/27**; потребителите **не могат** да създават/активират/удължават/трият `ad_campaigns`, да пишат `ad_daily_stats`, да викат `record_ad_event`, да качват в `ad-images`, да сменят `top_at` или `plan_id` (триггерите на `shops`). **Дупка:** собственик на обява можеше да постави `listings.is_featured=true` (значка „Промо“) директно през API без плащане (`promo_rank/promo_until` бяха защитени, `is_featured` не). Корекция: `005i-02-protect-featured.sql` (един тригер; браузърните роли не могат да променят/задават `is_featured`, администратор/service_role — да; съществуващите стойности не се пипат; `005i-02-rollback.sql`). След корекцията **27/27**. Админ маршрутите `/api/admin/ads*` изискват `operator` (тест върху сорса); `/api/ads/event` само увеличава агрегиран брой за вече активна кампания. Няма платежен поток за реклами (005J). Отворено: `005i-02` е независим малък хардънинг, може да влезе в Production преди 005j (нужно одобрение).

### D37.2 P1 решен: expand/contract (т. 1)
`005j-01` и `005j-02` вече **не отнемат нищо** (expand); цялото отнемане (`SELECT` върху частни колони на `shops` и `owner_id`) е в новия `005j-08-contract-shops-columns.sql`, който отказва да върви без expand стъпките и се прилага **само след като старата версия не се сервира**. `005j-08-rollback.sql` връща table-level `SELECT`. PGlite тестът (`005j-phase1`) проверява: expand състояние (старите четения `owner_id`, `plan_id`, `*` работят, новите изгледи също), contract, rollback на contract, повторно contract, идемпотентност.

### D37.3 Rollback на 005j-00…07 без загуба (т. 2)
`005j-rollback.sql`: **не изтрива нищо** — всичките 31 нови таблици (фактури, ledger, съгласия, заявки, одит, инциденти…) се **преместват с редовете им** в схема `rollback_archive_<час>` (нова за всяко изпълнение); маха се само изгледи, policies на новите таблици, функции (без cascade: останала зависимост прекратява цялото) и тригерът на `shops`; неизменяемите guard функции остават. Преди нея: `005j-08-rollback`. Тествано върху Sandbox със семенни данни: **38 основни таблици идентични (брой + хеш), 31/31 нови таблици архивирани без изгубен ред**, повторен rollback и повторно „forward“ минават. Намерен и поправен дефект в първата версия (повторен rollback се сблъскваше с индекси в общата архивна схема → сега схема за всяко изпълнение; транзакцията се върна безопасно). `scripts/sandbox-migration-chain.mjs` (apply/fingerprint/compare).

### D37.4 Съвместимост стара ↔ нова версия (т. 3)
Стар сайт = `main` (`53f9102`) build в Sandbox режим; нов = този клон; `scripts/sandbox-compat-check.mjs` с реални сесии (anon, купувач, производител, админ; ~28 страници на версия):
| Схема | Стар сайт | Нов сайт |
|---|---|---|
| baseline (след rollback) | **0 грешки** | n/a (изисква 005j) |
| междинна (expand: 00…07) | **0 грешки** | **0 грешки** |
| финална (expand + 08 contract) | **5 грешки** (`/stores` 500, `/stores/<slug>` 500, 3 страници на таблото 307) | **0 грешки** |
Извод: стъпка 08 е безопасна само след изваждане на старата версия (в runbook-а е последна). Маршрути, които не съществуват в `main` (7), са отбелязани като „няма във версията“, не като успех. Ограничение: проверени са страници (четене), не всички действия на запис на стария сайт.

### D37.5 История след прекратена Stripe връзка (т. 4)
`sellerFinance` вече чете плащанията през **акаунта, записан на всяко платено плащане** (`billing_checkouts.account_id`), а не през текущата връзка на магазина; баланс в изчакване се показва само при връзка. `/dashboard/payments` показва бележка при прекратена връзка. Тест (мокнат Stripe/DB): без връзка се вижда пълният разчет (`net 2146`, `platform 250`), без повикване на баланс. Затваря ограничението от D36.4.

### D37.6 Директен Stripe Sandbox webhook delivery тест (т. 5) — **ИЗПЪЛНЕН, PASS (Sandbox)**
С вашето одобрение свалих официалното Stripe CLI **v1.56.4** (github.com/stripe/stripe-cli, \`stripe_1.56.4_windows_x86_64.zip\`, 12 MB) в нова папка в scratchpad; SHA-256 съвпада с официалния \`stripe-windows-checksums.txt\` (\`e27545a8…12c8bb6\`). Нищо не е инсталирано системно.
\`scripts/sandbox-webhook-delivery-test.mjs\` (3 рунда, всеки с различен секрет, защото приложението отказва еднакви): **Stripe реално подписва и доставя** към локалния build:
| Рунд | Endpoint | Доставки (реални събития от Sandbox акаунта) | Променено тяло |
|---|---|---|---|
| platform | \`/api/stripe/webhook\` | \`checkout.session.completed\`, \`customer.subscription.updated\` → **200, 200** | **400** |
| connect | \`/api/stripe/connect/webhook\` | \`charge.succeeded\` (свързан тестов акаунт) → **200** | **400** |
| thin | \`/api/stripe/connect/thin-webhook\` | \`v2.core.account.updated\` ×2 (промяна и възстановяване на display name на тестовия акаунт) → **200, 200** | **400** |
Изход 0. Корекции по пътя в скрипта (не в приложението): CLI изисква \`--events\`; \`v2.core.account*\` не е валидно име (изброени са 8-те точни); изчаква \`Ready!\`; маскира \`whsec_\`. **Разкрито:** първото изпълнение отпечата в моя изход CLI тестовия подписващ секрет на Sandbox (test mode, валиден само за CLI сесията; не е Production/Live секрет); лог файлът е изтрит, скриптът вече маскира секретите. **Страничен ефект в Sandbox:** тестът промени \`display_name\` на синтетичния Connect акаунт; поради грешка в първата версия на скрипта остана „Sandbox test“ и ръчно е върнат на „Staging Synthetic Maker“ (оригиналната стойност не беше записана — вероятно е била празна); метаданните и тагът на магазина са запазени. \`stripe trigger\` записа тестови събития в \`billing_events\` на Sandbox (идемпотентен журнал). **Остава задължително:** Live „Send test event“ към трите Live destination-а преди Live плащания.

### D37.7 Runbook (т. 6)
Преписан с **действителните endpoints**: Live `/api/stripe/live/platform`, `/live/connected`, `/live/accounts` (thin); Sandbox `/api/stripe/webhook`, `/connect/webhook`, `/connect/thin-webhook`; старият Live `/api/stripe/webhook` = 410. (Предишната версия D36 посочваше грешни Live пътища.) Последователност: `005i-02` → expand 00…07 → dark deployment → promote → наблюдение → изваждане на старата версия → contract `08`; rollback таблица; флагове; cron-ове; GO/NO-GO.

### D37.8 Правен пакет (т. 7)
Добавени **Ю11–Ю20, С6–С12 и Б1–Б6** от D19/D28/D3, които липсваха (роля на платформата, чл. 6a, бутон за отказ при подновяване, P2B, гратисен период, отговорност, ставка 15%/10%, правна форма, ДДС/чл. 97а, „по занятие“, осигуровки/ЗСч, refund и данъчна основа, такси на Stripe, бизнес решения за срокове и типове).

### D37.9 Тестове и commits
Целеви: `005j-phase6` (9 теста), `005j-phase1` (3, разширен), `billing` (17), `005j-phase5`/`foundation`/`invoicing`/`ledger`/`phase4`/`005i-connect-status` — всички 0 грешки; `tsc` и `eslint` чисти. Sandbox: REST достъп 127/127, реклами 27/27. Общи одити и успешни стари тестове не са повтаряни. Sandbox върнат (правила изключени, семенни и архивни схеми изтрити, сървърите ми спрени). **Разкрито:** докато изпълнявах теста на rollback, изтрих Sandbox архив със стари тестови редове от предишни фази (5 чернови на правни документи, 1 декларация, 1 запис за номерация/имейл на фактури, 1 съгласие); това са само Sandbox тестови данни, Production не е засегнат, могат да се създадат наново. Commit: `80186a4` (локален, не е публикуван).

### D37.10 Финален статус GO / NO-GO
- **Технически (Local/Sandbox): ГОТОВО.** Миграции 005i-02 и 005j-00…08 имат expand/contract ред, rollback без загуба и проверена съвместимост.
- **Production: NO-GO до изпълнение на предусловията.** Блокират: (1) Live „Send test event“ към трите Live destination-а (Sandbox тестът е изпълнен — D37.6); (2) Production preflight и backup/PITR (отделно одобрение); (3) пробно изпълнение на копие на Production; (4) писмено одобрение на всяка ⛔ стъпка от runbook-а.
- **Условно GO (след т. 1–4):** `005i-02`, expand 00…07, dark deployment, promote — без активиране на функции.
- **NO-GO за активиране** на правила/плащания (карти за производители, фактуриране, retention, DAC7, Live абонаменти) до отговорите Ю1–Ю20, С1–С12, Б1–Б6.
- Други остатъци: R9 (условна), реален KYC на производител, тест на стария сайт за действия на запис, потвърждение на региони/DPA в G10.

## D38. Production Preflight & Backup (само за четене върху Production; 2026-12-17)
Само четене: фиксирани каталожни заявки в `READ ONLY` транзакция (`scripts/production-launch-readonly.mjs database`, нов `scripts/production-d38-readonly.mjs` — фиксиран набор заявки, без редове с данни). Backup през одобрения launcher (`-Mode backup`). Нито една SQL мутация, deployment, push, имейл, плащане, Live webhook или нов разход. Няма синтетични събития към Live endpoints.

### D38.1 Какво е действително публикувано
| Елемент | Стойност |
|---|---|
| Production deployment | `dpl_Dmtp7FiyMKQj7rJ7hqornutqzmCR`, **Ready**, създаден 2026-12-16 23:50 (EET), източник **CLI** (авто-deploy от Git е изключен), alias `www.3dprintingbg.com` отговаря 200 през Vercel (fra1) |
| Commit на deployment-а | `0bf1149` („docs(005I-D): Production Connect UI PASS…“), клон `redesign/mission-005a-premium-minimal` |
| Локален HEAD | `7d81c16` — `0bf1149` е негов предшественик; **29 локални commit-а (D31–D38) не са публикувани** (нищо от 005J не работи на Production) |
| Production DB | Supabase `gyzjiwuaczfjrkztwjzm`, PostgreSQL 17.6, TLS verify-full към Supabase CA, `transaction_read_only=on`, не е Sandbox (няма `billing_sandbox`) |
| Размер / обекти | 34 MB; 72 потребители, 30 магазина, 72 обяви, 21 поръчки, 23 реда, 2 кредитни транзакции, 320 обекта в Storage; 38 таблици в `public`, **RLS включен на всички 38**, 50 политики (public+storage), 20 тригера, 52 функции в каталога; разширения: pg_cron, pg_stat_statements, pg_trgm, pgcrypto, supabase_vault, uuid-ossp |
| Състояние на схемата | 005i (автоматизации) **приложена**; **005i-02 НЕ е приложена**; **нито един обект на 005j-00…08** (няма `audit_log`, `seller_profiles`, `commission_charges`, `shops_public`, `is_shop_owner`, няма `rollback_archive_*`) → няма и таблица `legal_rules`, т.е. **всички правила/флагове на 005J са неактивни по конструкция** |
| Потвърден пропуск (P-промо) | `guard_listing_entitlements()` на Production **не** съдържа проверка за `is_featured` (само `is_request_order`, `promo_rank`, `promo_until`) → продавач може сам да постави „Промо“; `shops` е със SELECT за `anon`/`authenticated` върху всичките 40 колони включително `owner_id`; `ad_campaigns` има само SELECT за `authenticated` |
| Vercel env (само имена, стойности не са четени) | 26 имена, вкл. `PRINTINGBG_ENABLE_LIVE_CARD/CONNECT/CREDITS/SUBSCRIPTIONS`, `PRINTINGBG_ENABLE_PAID_EMAIL`, `PRINTINGBG_BILLING_LIFECYCLE`, `PRINTINGBG_FINANCIAL_HEALTH`, `PRINTINGBG_LIVE_PORTAL`, `STRIPE_MODE`. **Стойностите не са проверявани в тази сесия** (последно потвърдени от собственика в предишните етапи) |

### D38.2 Резервно копие
`D:\printingbg-recovery\backups\pre-005j-20261217-045447` — нова празна директория извън репото и извън облачна синхронизация, **EFS криптирана** (Encrypted), ACL само потребителят, SYSTEM, Administrators. Съдържание: `database.dump` (pg_dump 18.7, custom формат, един експортиран snapshot, 2 397 747 B), `database-manifest.json`, `storage-snapshot.json` (320 обекта).
- SHA-256 на dump = стойността в манифеста (`10f73767…85903e8d`) ✔
- `pg_restore --list`: 1 271 записа; политики, функции, тригери присъстват, липсващи таблици: 0 ✔
- Редове по данни в dump-а за `shops` 30, `listings` 72, `orders` 21, `order_items` 23, `profiles` 72, `credit_transactions` 2 = манифеста и каталожните броячи ✔
- Схемата от dump-а е възстановена успешно в изолирана база (D38.4). **Пълно възстановяване на ДАННИТЕ не е репетирано** (няма локален PostgreSQL сървър; пренасянето на лични данни към Sandbox облак е недопустимо). Остава за **отделно одобрение** (изолиран Windows/VM host, `scripts/recovery/*`).
- Storage обектите (файловете) не са в dump-а; в архива е само инвентарът. Binary копие на Storage не е правено (не е поискано).

### D38.3 Възстановяване и PITR (без включване на платени добавки)
- Сървърът има `archive_mode=on`, активен `archive_command` (WAL-G), `pg_stat_archiver`: **39 977 архивирани WAL файла, 0 неуспешни**, последен ≈ 5 минути преди проверката; `wal_level=logical`, `data_checksums=on`. Това е **косвено** доказателство за работещо WAL архивиране.
- **Не мога да потвърдя** от базата дали е платен PITR add-on, нито ден/срок на Supabase дневните копия: това се вижда само в Dashboard → Database → Backups (изисква вход на собственика). Нищо не е включвано и не е правена заявка за add-on. Докато не е потвърдено, **единствено гарантираното възстановяване е днешният криптиран dump** + ръчен rollback на SQL (D38.5).

### D38.4 Репетиция на миграциите върху изолирано копие (`scripts/production-d38-copy-rehearsal.mjs`)
Копие = **само схема** от днешния Production dump (без нито един ред Production данни), във временна база `d38_copy` на Sandbox клъстера (38 таблици, същият брой както Production). `auth`/`storage` са тези на Sandbox хоста (ограничение). Синтетични потребители/магазин, ролите `authenticated` и `anon` с реални JWT claims, RLS и grants както в Production.
| Стъпка | Резултат |
|---|---|
| Базова линия (Production схема), стара версия | 12/13 операции; „купувач вмъква директно поръчка“ е **отказан и на Production** (004c-14, по дизайн; поръчките са през RPC) |
| `005i-02` | приложена; продавач за `is_featured=true` → **BLOCKED 42501**; редакция на заглавие остава разрешена; admin/service път разрешен; **стара версия 12/13 (без регресия)** |
| expand `005j-00…07` | всичките 8 файла приложени; 38 → 71 таблици; **стара версия 12/13 (без регресия)**: запис в магазин, обява, профил, заявка, любими, разговор; публично четене на магазини/обяви/планове |
| contract `005j-08` | приложена; **стара версия 9/13**: счупени са запис на `shops` (UPDATE), четене на собствен магазин и публично четене на `shops` — „permission denied for table shops“ → **потвърдено: старият код не трябва да работи след 08** |
| `005j-08-rollback` | `shops` SELECT и `owner_id` върнати; **стара версия отново 12/13** |
| re-contract → `005j-rollback` директно от contract състояние | успешно: 71 → 38 таблици, `shops` SELECT върнат, 31 нови таблици преместени в `rollback_archive_*` (без изтриване) |
| forward → rollback (×2) | и двете успешни; нов архив за всяко изпълнение |
| `005i-02-rollback` | връща функцията към днешното състояние; продавач отново **може** да постави `is_featured` (= Production сега) |
Нито една стъпка не е прилагана върху Production. Копието `d38_copy` е изтрито след тестовете.

### D38.5 Безопасен ред при rollback след contract (потвърден)
1. Спри трафика към новите функции (feature flags/правила OFF; платените имейли и сесии изключени — без промяна на данни).
2. Ако 005j-08 е приложена: **първо** `005j-08-rollback.sql` (връща SELECT на `shops`/`owner_id`; старият сайт работи отново), после при нужда `005j-rollback.sql` (атомарен, данните се **преместват**, не се изтриват).
3. Върни кода (предишния Ready deployment `0bf1149`, Instant Rollback във Vercel).
4. `005i-02-rollback.sql` само ако е изрично решено (връща пропуска за „Промо“).
5. При загуба на данни извън тези стъпки: dump `pre-005j-20261217-045447` (+ PITR, ако е потвърден).
Проверено на копието: 08-rollback без 005j-rollback, 005j-rollback директно от contract, повторен forward след rollback.

### D38.6 Блокери и GO/NO-GO
- **GO за отделно одобрение на Production миграцията `005i-02` (и само нея):** една `create or replace function`, затваря „безплатно Промо“; без промяна на данни; репетирана, откат готов; старият сайт не е засегнат (12/13 = базова линия). **Не е приложена.** Изисква вашето изрично одобрение.
- **NO-GO за 005j-00…08 на Production:** (1) потвърждение на PITR/дневни копия в Dashboard; (2) репетиция на **възстановяване на данни** от dump (изолиран host, ваше одобрение); (3) Live „Send test event“ към трите Live destination-а (не е правено); (4) 005j-08 едва след като новият сайт е публикуван и старият изведен; (5) push + deployment на новия код със собствено одобрение; (6) отговорите Ю1–Ю20, С1–С12, Б1–Б6 преди активиране на правила; (7) стойностите на Vercel флаговете да се потвърдят от собственика.
- Commit на D38: `eb84c42`. Нищо не е pushed/deployed; Production неизменен (единствените операции са четене и локален backup).

## D39. Production миграция 005i-02 (одобрена от собственика; приложена 2026-12-17)
Одобрено е **единствено** `supabase/production/005i-02-protect-featured.sql`. Приложена с `scripts/production-apply-005i-02.mjs --apply`, в **една транзакция**, след проверка, че живата `guard_listing_entitlements()` съвпада с проверената в D38 (md5 на нормализирания текст `5eba0f4d…`). Без други миграции, deployment, push, плащания или промяна на данни.
| Проверка | Резултат |
|---|---|
| Функция преди промяната = D38 | ✔ |
| Брой обяви / промотирани (`is_featured`) / с `promo_rank>0` — преди | 72 / **0** / 0 |
| Същото след промяната + отпечатък на (id, is_featured, promo_rank, promo_until) за всички обяви | 72 / 0 / 0, **отпечатъкът е идентичен** → съществуващи обяви не са променени |
| Тригер `guard_listing_entitlements` | включен (`O`), commit успешен |
| Повторна проверка след commit | живата функция вече **не** съвпада с D38 (т.е. новата е в сила) |
Поведенческа проверка на Production (`scripts/production-verify-005i-02.mjs`; всяка проба в транзакция, която **винаги се връща назад** — данни не са променени):
- собственик на обява опитва `is_featured=true` през ролята `authenticated` → **БЛОКИРАНО (42501)**;
- същият редактира заглавие/цена → **разрешено** (нормалното редактиране работи);
- административен/service път (не-`authenticated`) задава `is_featured=true` → **разрешено** (запазен).
Rollback при нужда: `supabase/production/005i-02-rollback.sql` (връща старата функция; не засяга данни).
**Статус:** пропускът за безплатно „Промо“ е затворен на Production. Всички блокери от D38.6 за 005j-00…08 остават; нищо друго не е променяно. Commit: виж git историята (`feat(005J): D39`).

## D40. Recovery Readiness (2026-12-17; без промени на Production)
### D40.1 Supabase Dashboard (само четене, влязъл собственикът)
- **Scheduled backups:** „Free Plan does not include project backups“ — **Supabase не държи никакви резервни копия** на този проект (Pro дава до 7 дни).
- **Point in time:** „PITR is a Pro Plan add-on“, от ~100 $/месец — **недостъпен**; нищо не е включвано, без нови разходи.
- **Извод:** докато проектът е на Free, **единственото възстановимо копие е нашият криптиран dump**. Затова непосредствено преди всяка Production миграция се прави нов backup (същият launcher), а този от D38 е проверено възстановим (D40.3). Прекъснатият WAL архив в D38.3 не е заместител.

### D40.2 Локална среда (одобрена от собственика)
Официалният безплатен PostgreSQL **17.6-1** (EDB, `get.enterprisedb.com`, Windows x64 binaries ZIP, 314,6 MB; съвпада с `Content-Length`). EDB не публикува контролна сума, а изпълнимите файлове не са Authenticode-подписани → **целостта е потвърдена само частично**: официален HTTPS хост, размер, `postgres --version` = 17.6 (като Production), записан SHA-256 на ZIP: `d378882abd001a186735acd6f6ba716bca6ccd192e800412d4fd15ed25376b3e`. Работна папка **EFS-криптирана** (`D:\printingbg-recovery\d40-rehearsal`), `initdb` в нея, слушане само на `127.0.0.1:54329`, без услуга и инсталация. **След теста сървърът е спрян (0 процеса), папката с binaries и временната база е изтрита; оригиналният backup е непокътнат** (SHA-256 `10f73767…`, 3 файла, криптирани).

### D40.3 Пълна репетиция на възстановяването от D38 backup (реални данни, само локално)
`pg_restore` на `database.dump` в празна база с `--no-owner`; нужните Supabase роли са създадени като `nologin`. Грешките при възстановяване (25) са само от разширенията, липсващи в обикновен PostgreSQL: `pg_cron` (схема `cron`, 15 GRANT/данни/sequence) и `supabase_vault` (`vault.*`) — **не засягат нито една таблица на приложението**.
| Проверка | Резултат |
|---|---|
| Редове: потребители 72, профили 72, магазини 30, обяви 72, поръчки 21, редове 23, съобщения 0, кредити 2, Storage обекти 320, кофи 3 | **= манифеста** (всички) |
| Структурен подпис на Production (read-only, `scripts/production-d40-signature.sql`) срещу възстановеното: колони, ограничения (178), индекси (87), политики (43), RLS включен (38/38), тригери (32), grants, брой функции (114) | **MATCH на всички md5** |
| Хеш на кода на функциите | съвпада за 113 от 114; **единствената разлика е `guard_listing_entitlements()`** — точно промяната на одобрената 005i-02 (backup-ът е преди нея) |
| Ограничения | 178 = Production; 1 е `NOT VALID` и в двете среди (преди-съществуващо) |
| RLS поведение | роля `anon` вижда 55 от 72 обяви (публичните) и **0 поръчки** |
Реални лични данни не са напускали машината; в Sandbox облака не е качвано нищо. Остава неверифицирано: възстановяване на **Storage файловете** (няма binary копие, само инвентар) и на `cron`/`vault` съдържанието (изисква Supabase среда).

### D40.4 GO / NO-GO
- **GO (условно, за отделно одобрение) за expand миграциите `005j-00…07` на Production.** Основание: чисто допълващи (нови обекти, нищо не се оттегля); старият сайт 12/13 = базова линия (D38.4); атомарен данни-запазващ rollback, изпробван 3 пъти на копие; backup, доказано възстановим. Условия: (1) **нов** криптиран backup непосредствено преди; (2) прилагане с guard `allow_production`, файл по файл в транзакция и проверка на подписа след всеки; (3) без deployment, без `005j-08`, правилата остават OFF; (4) собственикът приема, че на Free план няма облачен fallback.
- **NO-GO:** `005j-08` (само след deploy на новия код и изтегляне на стария); активиране на правила/плащания; Live „Send test event“ (още не е правен); push/deployment; Ю1–Ю20, С1–С12, Б1–Б6.
- **Следваща стъпка:** одобрение от собственика за Production expand `005j-00…07` по горните условия (препоръка: преди това да реши дали да премине на Pro заради дневни копия — това е негово решение и разход, не е извършвано).

## D41. Production expand миграции 005j-00…07 (одобрени от собственика; приложени 2026-12-17)
Одобрено: само `005j-00…07` (без `005j-08`), Supabase остава на Free, липсата на облачен fallback е приета. Без deployment, push, активиране на правила, плащания и разходи.
**Backup непосредствено преди:** `D:\printingbg-recovery\backups\pre-005j-expand-20261217-053600` — EFS-криптирана папка извън репото; `database.dump` 2 398 767 B, SHA-256 `842e2b9c…cf511af35e` = манифеста, `pg_restore --list` 1 286 реда, 1 271 записа, липсващи таблици 0; броячи = 72/72/30/72/21/23/0/2/320/3. Пълното възстановяване е репетирано в D40 с идентичен метод върху предходния dump.
**Изпълнение** (`scripts/production-apply-005j-expand.mjs --apply`): 8 файла, **всеки в отделна транзакция**, guard `allow_production`, преди и след всеки файл проверка; при несъответствие — rollback на файла и спиране. Проверките: хеш и брой редове на **всички** съществуващи колони на 13 основни таблици (profiles, shops, listings, orders, order_items, credit_transactions, credit_balances, plans, request_offers, billing_*, order_notifications), `auth.users`=72, `storage.objects`=320, RLS на всички таблици, нито едно правило не е включено, политиките на старите таблици не са променени.
| Файл | Резултат | Данни непроменени | Политики на стари таблици |
|---|---|---|---|
| 005j-00-foundation | приложен | ✔ | непроменени |
| 005j-01-public-access | приложен | ✔ | променени (очаквано: достъп до `shops`, както в репетицията) |
| 005j-02-owner-id-protection | приложен | ✔ | променени (очаквано) |
| 005j-03-commission-ledger | приложен | ✔ | непроменени |
| 005j-04-invoicing-flow | приложен | ✔ | непроменени |
| 005j-05-phase4 | приложен | ✔ | непроменени |
| 005j-06-privacy | приложен | ✔ | непроменени |
| 005j-07-connect | приложен | ✔ | непроменени |
Нито един файл не се провали, нищо не е връщано.
**Състояние на Production след това (само четене):** 69 базови таблици (38 + 31 нови), **0 без RLS**, `shops_public` и `audit_log` съществуват; `legal_rules`: 18 реда, **0 включени**; защитата на `is_featured` е в сила; `shops` остава със SELECT за `anon`/`authenticated` вкл. `owner_id` (**contract 005j-08 НЕ е приложена**); няма `rollback_archive_*`; 72 обяви, 30 магазина (непроменени). Старият сайт (deployment `0bf1149`): `/`, `/listings`, `/stores`, `/blog` отговарят 200 (`/pricing` е 404 и в този build — няма такъв маршрут).
**Rollback при нужда:** `005j-rollback.sql` (с `allow_production`; данните се преместват в `rollback_archive_*`, не се трият), после при нужда backup `pre-005j-expand-…`.
**Блокери/статус:** `005j-08` — NO-GO до deploy на новия код и изтегляне на стария; правилата остават OFF; Live „Send test event“ не е правен; push/deployment — не; Ю1–Ю20, С1–С12, Б1–Б6 — чакат.
**Следваща стъпка:** одобрение за **dark deployment** на новия код (само deploy, всички правила и Live флагове изключени, без активиране; предварително ще подготвя списък на env стойностите, които не трябва да се променят, и smoke проверка).

## D42. Dark deployment на новия код (одобрен от собственика; 2026-12-17)
`vercel deploy --prod --skip-domain` — Production deployment **без promote и без пренасочване на домейна**; без 005j-08, push, плащания, разходи.
**Преди deployment**
- Пакет: нов `.vercelignore` изключва `.env*`, `.claude`, `/docs` (вкл. правния пакет и всички вътрешни отчети), `/supabase`, `/scripts`, `/test`, `/tests`, `prototype.html`, `SETUP.md`, `*.sql`, `*.dump`, `*.zip`, `*.pem`, `*.log`. Backup файловете са извън репото (`D:\printingbg-recovery`) и не могат да влязат. Първият опит (**`dpl_FLW3JAqvj1BnzdwwBGzHzB3tX3C7`, ERROR**, build не мина, нищо не е обслужено) показа, че непривързаният шаблон `supabase` изключваше и `src/lib/supabase/*`; шаблоните са вързани към корена (`/supabase` и т.н.). Грешният deployment остава като неуспешен запис без ефект.
- Скан за секрети (отделна команда) върху 378 файла на пакета (Stripe live/test/restricted ключове, `whsec_`, JWT, пароли в connection string, Resend ключове, private key блокове): **0 находки**.
- Флагове: всички нови env ключове на кода са **незададени → изключени по подразбиране** (`PRINTINGBG_COMMISSION_INVOICING`, `_CONNECT_SYNC`, `_ENABLE_INVOICE_EMAIL`, `_ENABLE_LEGAL_EMAIL`, `_LEGAL_MAIL`, `_RETENTION_CLEANUP`; кодът изисква точно `true`); правилата в `legal_rules` — 18, **0 включени**. Съществуващите `PRINTINGBG_BILLING_LIFECYCLE`, `PRINTINGBG_FINANCIAL_HEALTH` и Live флаговете **не са пипани**. Env не е променян.
**Резултат**
| Елемент | Стойност |
|---|---|
| Deployment | **`dpl_HcjAcLSscincfjTWXtDLWbYbifC4`**, `3dprinting-marketplace-1ky8534f1-boogy1.vercel.app`, **READY**, target production, **aliases: нито един** |
| Източник | CLI, клон `redesign/mission-005a-premium-minimal`, commit в метаданните `98edb7d` (+ `.vercelignore`, добавен в D42, commit по-долу) |
| Публичният домейн | `www.3dprintingbg.com` остава на **`dpl_Dmtp7FiyMKQj7rJ7hqornutqzmCR`** (предишния); `/`, `/listings`, `/stores`, `/blog` — 200 |
| Build | компилира се успешно (18 s); `Stripe Live runtime account verified: acct_1UmJusA0wL1SSeuB` |
| Маршрути в build | 3-те Live webhook пътя (`/api/stripe/live/platform|connected|accounts`), 4 нови cron пътя (`commission-invoices`, `legal-mail`, `retention`, `connect-sync`), `/legal`, `/account/privacy`, `/dashboard/payments`, `/stores/[slug]` — присъстват |
| Файлове на deployment-а | само `src` и build изход; без `docs`, `supabase`, `scripts`, `.env` |
**Smoke проверки без заобикаляне на защитата:** deployment URL-ът е зад Vercel Deployment Protection (302 към `vercel.com/sso-api` за всички пътища, вкл. webhook и cron) — **не е заобикаляно** (без bypass токен, без SSO), затова runtime проверки на страниците не са правени; потвърдени са build, маршрутите, липсата на alias и непроменения домейн. Не са създавани финансови записи, не са пращани събития към Live endpoints. Cron задачите на Vercel се изпълняват само за deployment-а зад домейна → новите cron-ове **не работят**, докато не бъде promote-нат (и дори тогава са 404 без флаг).
**Какво остава непроверено (изисква вход на собственика):** runtime smoke на новия deployment — отваряне на `https://3dprinting-marketplace-1ky8534f1-boogy1.vercel.app` в браузъра със Vercel SSO сесия (`/`, `/stores`, `/listings`, `/legal`, `/dashboard`, вход) и/или Vercel Dashboard → Deployments. Rollback на публичния сайт не е нужен (той не е засегнат); deployment-ът може да се изтрие без последствия.
**Следваща стъпка:** одобрение за **promote** (Instant promote/alias към `www`) на `dpl_HcjAcLSscincfjTWXtDLWbYbifC4` — препоръчвам първо собственикът да направи SSO runtime smoke. След promote: старият deployment `dpl_Dmtp7…` остава за Instant Rollback; **005j-08 не се прилага** до отделно одобрение след стабилен период.

## D43. Promote на новия код към www (одобрен от собственика; 2026-12-17)
**Предварителен smoke:** невъзможен по дизайн — `src/proxy.ts` връща 403 „Този код не е лицензиран за този домейн“ за всеки хост освен `www.3dprintingbg.com`, дублиращите хостове и localhost (SSO сесията не променя това). Защитата **не е променяна и не е заобикаляна**. Собственикът потвърди promote с проверки веднага след него и rollback при критична регресия.
**Promote:** `vercel promote dpl_HcjAcLSscincfjTWXtDLWbYbifC4` → „Success“; `www.3dprintingbg.com` вече сочи към него (`vercel inspect`). Предишен deployment за Instant Rollback: `dpl_Dmtp7FiyMKQj7rJ7hqornutqzmCR` (непроменен, налице). Env не е променян; 005j-08 не е прилагана; правилата са OFF; без push и плащания.
**Проверки след promote (всички от публичния интернет, без вход):**
| Област | Резултат |
|---|---|
| Публични страници | `/`, `/listings`, `/stores`, `/blog`, `/plans`, `/faq`, `/privacy`, `/how-it-works`, `/login`, `/register`, `/robots.txt`, `/sitemap.xml` — **200**; `/open-shop` 307 (изисква вход); `/legal` 404 (има само `/legal/[slug]`, както в кода) |
| Защитени панели без сесия | `/dashboard`, `/dashboard/payments`, `/admin`, `/account`, `/account/privacy` — **307 към вход**; в браузъра `/dashboard` → форма за вход; `/messages` 200 с покана за вход |
| Cron без тайна | `expire-plans`, `billing-lifecycle?task=notify`, `financial-health` — **401**; `commission-invoices`, `legal-mail`, `retention`, `connect-sync` — **404** (флагът е изключен, както е замислено); `paid-order-email` — 404 (преди-съществуващо състояние на флага, не е променяно) |
| Webhook защити (неподписан POST) | `/api/stripe/live/platform`, `/connected`, `/accounts` — **400** (отказва неподписано); старият `/api/stripe/webhook` — **410**; Sandbox `/api/stripe/connect/webhook` — **404** в Live |
| Админ/API | `POST /api/admin/email` — **401**, GET 405; `/api/account/export` — 404 (няма такъв маршрут) |
| Логове | `vercel logs --level error --since 15m` за новия deployment: **няма записи** |
| Cron конфигурация | `vercel.json` на новия deployment: 10 cron записа (старите 6 + `commission-invoices`, `legal-mail`, `retention`, `connect-sync`); след promote стават активни, но 4-те нови връщат 404 (флаговете липсват), нищо не се изпълнява |
Не е създаван финансов запис, не са пращани синтетични събития към Live. **Критична регресия: не е установена → rollback не е изпълняван.**
**Непроверено (изисква вход на собственика):** вътрешността на потребителския и административния панел (след вход: `/dashboard`, `/dashboard/payments`, `/admin`, `/account/privacy`, редакция на обява, поръчки) и дали Live Stripe webhook-ите получават **реален** „Send test event“ от таблото на Stripe (не е правено; блокира Live плащанията, не публичния сайт). При проблем в панелите: `vercel promote dpl_Dmtp7FiyMKQj7rJ7hqornutqzmCR` връща предишния deployment (схемата е съвместима, 005j-08 не е прилагана).
**Статус:** новата версия е публична; Live плащания, правила, фактуриране, DAC7 и имейли остават изключени до отговорите Ю1–Ю20, С1–С12, Б1–Б6. **Следваща стъпка:** собственикът влиза и преглежда панелите (или ми дава указание да ги обхождам в браузърния панел след негов вход), после Live „Send test event“ към трите destination-а.

## D44. Целева проверка след Production внедряването (2026-12-17)
**Вход:** страницата за вход е защитена с Cloudflare Turnstile; не е променяна и не е заобикаляна. Собственикът потвърди, че влиза успешно през нормалния си Chrome. Обходът на панелите след вход е **ръчен, от собственика** (списък по-долу); аз не съм влизал, не съм създавал поръчки, плащания или финансови записи, нямам Production SQL мутации, push, deployment, env или разходи.
**Само четене (Production):**
| Проверка | Резултат |
|---|---|
| Старият код не обслужва трафик | последният запис на `dpl_Dmtp7…` е **05:42:19** (EET), преди promote; новият `dpl_HcjAc…` обслужва от **05:45:16** — 50 записа, всички `info`, **0 грешки**; `www` сочи към новия |
| Условия на `005j-08` | `is_shop_owner`, `shops_public`, `my_shop` съществуват; **0** политики извън `shops` четат `owner_id` (нито в `storage`); **0** други изгледа върху `shops`; единствената политика на `shops` със `owner_id` е собствената му UPDATE/INSERT (не се влияе от column grants на SELECT); 4 функции с `owner_id`/`shops` не са изпълними от `authenticated` (само service/backend); правила включени: **0**; `rollback_archive_*`: 0 |
| Съвместимост на новия код с 005j-08 | Sandbox матрицата (D37.3) е с 0 грешки за новия код при приложена 08; на Production не е изпълнявана (08 не е приложена) |
| Съвместимост на стария код | старият код **се чупи** при 08 (D38.4) — безопасно само защото вече не получава трафик; при rollback към `dpl_Dmtp7…` първо трябва `005j-08-rollback.sql` |
| Cron, webhook и API защити, публични страници | от D43 — непроменени |
**Ръчен списък за собственика след вход (само разглеждане, без създаване на нищо):**
1. Потребител: `/account`, `/account/privacy` (GDPR: експорт/заявка — само преглед на страницата), `/favorites`, `/messages`, поръчки в `/account`.
2. Производител: `/dashboard`, `/dashboard/listings` + отваряне на редакция на обява (без запис), `/dashboard/orders`, `/dashboard/payments` (финансов панел, бележка за връзка със Stripe), `/dashboard/settings` / магазин, `/dashboard/plan`.
3. Публична страница на собствен магазин `/stores/<slug>` — без скрити полета (VAT, адрес, планове).
4. Администрация: `/admin` (табло), потребители, обяви, поръчки, `/admin` секциите за правни документи/правила (правилата да са OFF), одит.
5. Знак „Промо“ не може да се постави от производител (005i-02 вече е в сила).
За всяка страница: зарежда се без 500/„permission denied“, данните ви са видими. При проблем — не се прилага 005j-08.
**Статус и следваща стъпка:** всичко автоматично проверимо е зелено; ръчният обход е предусловие за 08. **Искане за отделно одобрение на `005j-08`:** една транзакция с `allow_production`, нов криптиран backup непосредствено преди, проверка след нея (колонни права, `owner_id` скрит за `anon`, нови страници/RLS по Production без регресия), rollback `005j-08-rollback.sql`; без други миграции, deployment, push, плащания и правила.

## D45. Production contract миграция 005j-08 (одобрена от собственика; приложена 2026-12-17)
Ръчният обход на 11-те страници след вход е потвърден от собственика (без проблеми). Одобрена е **само** `005j-08-contract-shops-columns.sql`. Без други миграции, deployment, push, правила, плащания, разходи.
**Backup непосредствено преди:** `D:\printingbg-recovery\backups\pre-005j-08-20261217-055424` — EFS-криптирана, извън репото; SHA-256 на `database.dump` = манифеста (`8c3b822f…be13c18`); 1 614 записа, 1 629 реда в `pg_restore --list`, липсващи таблици 0; броячи 72/72/30/72/21/23/0/2/320/3.
**Прилагане** (`scripts/production-apply-005j-08.mjs --apply`): една транзакция с guard `allow_production`; проверка вътре в нея преди commit, при несъответствие — rollback (не се наложи). Резултат: **committed**.
| Проверка (anon / authenticated / service) | Преди | След |
|---|---|---|
| Таблично SELECT върху `shops` за `anon` и `authenticated` | да | **не** |
| `owner_id` за `anon` / `authenticated` | да / да | **не / не** |
| `plan_id`, Stripe идентификатори, `vat_number` | четими | **недостъпни** |
| Публични колони (`name`, `slug`, …) за `anon` и `authenticated` | да | **да** |
| `service_role` SELECT | да | **да** |
| `authenticated` UPDATE на собствен магазин (колонни права) | да | **да** |
| Хеш на всички редове в `shops`; брой магазини/обяви | — | **идентични** (30 / 72) |
**Поведение на Production** (пробите в транзакции, винаги връщани назад; роли `anon` и `authenticated` с реалните права на собственик на магазин):
- `anon`: публични колони → OK; `owner_id` → **отказано (42501)**; `shops_public` → OK; `vat_number` → **отказано**.
- `authenticated`: публични колони → OK; `owner_id` → **отказано**; `plan_id`/Stripe → **отказано**.
- Собственик: `my_shop` (собствени частни данни) → OK (1 ред); редакция на магазин → OK; редакция на собствена обява (RLS през `is_shop_owner`) → OK; собствени поръчки и обяви → OK.
- Администрация/backend (service path): пълен ред от `shops` → OK.
**Сайт:** `/`, `/listings`, `/stores`, `/blog`, `/plans`, `/login`, `/category/resin` и страница на магазин (`/stores/homeforge3d-i1fm`) — **200**; логове на `dpl_HcjAc…` за последните 15 минути: 50 заявки, **0 грешки/5xx**. Старият deployment **не е връщан** (SQL rollback не беше нужен). **Регресия: няма.**
**Rollback при нужда:** `node scripts/production-apply-005j-08.mjs <config> <ca> --rollback` (= `005j-08-rollback.sql`: връща table-level SELECT; данните не се променят); едва след това, ако е нужно, `vercel promote dpl_Dmtp7…` (старият код изисква възстановените права).
**Статус:** Production е на пълната схема 005i-02 + 005j-00…08 и новия код; правилата и Live плащанията остават изключени. **Следваща стъпка:** одобрение за **GitHub синхронизация** (push на `redesign/mission-005a-premium-minimal`; преди това отделна команда за скан за секрети върху историята/файловете; без force-push; Vercel авто-deploy остава изключен).

## D46. GitHub синхронизация (одобрена от собственика; 2026-12-17)
**Scan (отделна команда, преди push):** добавените редове на всичките 40 нови commit-а (Stripe `sk_`/`rk_`/`whsec_`, JWT, пароли в connection string, Resend, private key, AWS/GitHub токени) — **0 находки**; нови файлове от вида dump/zip/pem/env/log/csv/pdf/backup — **0**; имейлите в добавените редове са тестови/`example.invalid` или публичният контакт `noreply@…`/адресът за сигнали, който вече е в публичния код на `main`. Backup файловете са извън репото; Production credentials не са в репото.
**Непублични правни чернови:** `docs/mission-005j-legal-package.md` беше в 40-те локални commit-а → **изключен от историята, която се качва** (временен клон `d46-push-tmp` с `git filter-branch` само над `origin/main..HEAD`; файлът не съществува в нито един качен commit). Локалният клон `redesign/mission-005a-premium-minimal` остава непроменен и съдържа файла; **неговата история се различава от тази на `origin/main`** (същото съдържание минус този файл) — затова от него не бива да се прави push; бъдещите синхронизации да са от `d46-push-tmp`/`origin/main`. `docs/mission-005j-production-runbook.md` и този отчет са в `main` (вътрешни, без секрети/лични данни).
**Push:** `22d11aa..2f0044d  d46-push-tmp -> main` — **fast-forward**, без force; 40 commit-а; `origin/main` = `2f0044db4fb01cae84937e7f06d0418f6c69802a`.
**Съответствие с Production:** `git diff 98edb7d origin/main -- src vercel.json package.json package-lock.json next.config.ts` = **празен** (98edb7d е commit-ът в метаданните на deployment-а; `.vercelignore` също е на `main`); единствената разлика спрямо локалния HEAD е изключеният правен файл. Vercel auto-deploy остава изключен (`vercel.json`): след push **не е създаден нов deployment**; `www` е на `dpl_HcjAc…`, последните записи са нашият deployment и неуспешният `ogrpkmavl` (D42). Без SQL, env, нов deployment, плащания.
**Отворени точки / следваща стъпка:** (1) Live „Send test event“ към трите destination-а; (2) решение за Supabase Pro (дневни копия) — разход, решава собственикът; (3) отговори Ю1–Ю20, С1–С12, Б1–Б6; (4) последваща контролирана активация на правилата една по една (без плащания). Този отчет с D46 е локален commit (не е качван в `main`; при желание — отделно одобрение за още един fast-forward).

## D47. Final Live Stripe Readiness (само четене; 2026-12-17)
**База за разработка:** `origin/main` = `2f0044d`. Старият локален клон `redesign/mission-005a-premium-minimal` (с непубличния правен пакет и различна история) е запазен непроменен; локалният клон `d46-sync` сочи към `2f0044d` и е основата за бъдещи промени. **Push от старата история не се прави.** (Този отчет и скриптът `scripts/production-d47-stripe-readonly.mjs` са локален commit на стария клон; няма push.)
**Live webhook destinations (restricted `rk_live_` ключ, само GET; без секрети в изхода):**
| Destination | URL = Production endpoint | Статус | Тип / обхват | API версия | Събития |
|---|---|---|---|---|---|
| `3DPrintingBG-Live-Platform` (`we_1UmxGy…`) | `https://www.3dprintingbg.com/api/stripe/live/platform` ✔ | **enabled** | snapshot, `@self` | `2026-11-18.endive` | 20 (checkout.session.*, payment_intent.payment_failed, invoice.*, customer.subscription.*, subscription_schedule.*, application_fee.*) |
| `3DPrintingBG-Live-Connected` (`we_1UmxJm…`) | `…/api/stripe/live/connected` ✔ | **enabled** | snapshot, `@accounts` | `2026-11-18.endive` | 11 (checkout.session.*, payment_intent.payment_failed, charge.refunded, charge.dispute.*) |
| `3DPrintingBG-Live-Accounts` (`ed_61Vw…`) | (v2 thin; URL не се връща от API — съответствието е по име/обхват) | **enabled** | thin, `@self` | — | 8 (v2.core.account*) |
Трите са разрешени и сочат към маршрутите на новия deployment (`/api/stripe/live/*`, потвърдени в D43: неподписан POST → 400; старият `/api/stripe/webhook` → 410). Трите тайни са различни (приложението отказва еднакви).
**История на доставките:** ключът **няма право** да чете `events` (403 „Permission denied“) — **правата не са разширявани**. Косвени доказателства: `billing_events` = **0** реда, `billing_checkouts` = 0, `billing_objects` = 0; в Live не е имало платежна активност. **Няма доказателство за нито една успешна подписана Live доставка.** Sandbox доставката (D37.6, официално CLI) е доказана, но не заменя Live (различни секрети).
**Предложение за безопасен тест (изисква ваше одобрение; нищо не е правено):** Stripe Dashboard → Developers → Workbench → Event destinations → всеки от двата snapshot destination-а → „Send test event“ с тип **`checkout.session.expired`**. Основание от кода (`handleEvent`): събитие без `metadata.printingbg_ref` не намира `billing_checkouts` запис → функцията връща веднага; **не се записва ред, не се вика Stripe API, няма финансов, имейл или данов ефект**; успехът е HTTP 200, видим в „Event deliveries“ на destination-а (доказва подписа с Live тайната). Забележки: (а) на `Connected` примерното събитие може да няма `account` → приложението отказва с 400 **след** проверка на подписа — това също е валидно доказателство за подпис, но е „неуспешна“ доставка; (б) на `Platform` не се изпращат `invoice.paid`, `customer.subscription.*`, `charge.*`, `application_fee.*` (извикват Stripe API/книга); (в) **thin `Accounts` не се тества** (приложението извлича събитието по id от Stripe; примерен id → грешка и повторни опити) — подписът му ще се докаже при първото реално Connect свързване (005I-E, под наблюдение). Изпълнява го собственикът в таблото (аз не пращам събития към Production).
**Оставащи реални блокери пред 005I-E (само тези):**
1. **Live „Send test event“ към двата snapshot destination-а** (т. по-горе) — липсва доказателство за подписана Live доставка. Thin се доказва при първото реално Connect свързване.
2. **Отговори Ю1–Ю20, С1–С12, Б1–Б6** (правен/счетоводен пакет) — без тях правилата за фактуриране, retention, DAC7 и платени сценарии остават изключени.
3. **Включване на правилата и флаговете една по една** с контрол (`PRINTINGBG_COMMISSION_INVOICING`, `_CONNECT_SYNC`, `_ENABLE_INVOICE_EMAIL`, `_LEGAL_MAIL` …; `PRINTINGBG_UNSUBSCRIBE_SECRET` още не е зададен) — отделни одобрения, не са блокер за теста.
4. **Приет риск:** Supabase Free — без облачно копие/PITR; преди всяка Production промяна нов локален криптиран backup (решение на собственика, D40).
Преди-съществуващи условия за Live плащания от по-ранните етапи (Live цени/продукти, портал, лимити) не са преглеждани повторно в D47.

## D48. Live Workbench: наличност на „Send test event“ и точен Accounts endpoint (само четене; 2026-12-17)
Проверено в Stripe Dashboard (Live акаунт `acct_1UmJusA0wL1SSeuB`, Workbench → Event destinations), без натискане на действия.
- **Точни endpoint-и:** `3DPrintingBG-Live-Platform` → `https://www.3dprintingbg.com/api/stripe/live/platform` (Active); `3DPrintingBG-Live-Connected` → `…/api/stripe/live/connected` (Active); **`3DPrintingBG-Live-Accounts` → `https://www.3dprintingbg.com/api/stripe/live/accounts` (Active)** — съвпада с маршрута на Production (`src/app/api/stripe/live/accounts/route.ts`). Платформата: snapshot, API `2026-11-18.endive`, 20 събития, описание „Production platform billing, subscriptions, checkout and application fees.“; тайната е скрита (не е разкривана).
- **„Send test event“ в Live: НЕ е наличен.** Страницата на destination-а (Overview) няма такъв бутон; менюто „Overflow“ съдържа само **Disable, Roll secret, Delete** (потенциално разрушителни, не са натискани); панелът за локален listener казва „Switch to a sandbox to set up a local listener“, т.е. симулация на събития е само в sandbox.
- **История на доставките (Workbench):** `3DPrintingBG-Live-Platform` — „Event deliveries: Total 0, Failed 0“ за седмицата 11–17.12 (съвпада с `billing_events` = 0 в D47). Няма Live доставки до момента.
- **Безопасен начин за тест в Live:** **няма** без финансов страничен ефект — единствените пътища са реално Live събитие (реално плащане/абонамент/Connect връзка) или „Roll/Disable“ на destination (променя Production и може да прекъсне доставки). Затова **проверката е оставена за контролирания пилот 005I-E/005I-F**: първата реална доставка ще се провери в „Event deliveries“ (очаквано 200) и в `billing_events`/`financial-health`; thin `Accounts` — при първото реално Connect свързване. Не са създавани или изпращани синтетични събития, не са променяни Stripe права, destinations или тайни; без deployment, SQL, push и разходи.
- **Промяна на блокерите от D47:** т. 1 (Live „Send test event“) е заменена с **наблюдавана първа реална доставка в пилота** (с готовност за rollback: флагове OFF, destinations остават; при неуспешна доставка — спиране на пилота). Останалите блокери: Ю1–Ю20, С1–С12, Б1–Б6; контролирано включване на флаговете; приетият риск „Supabase Free“.

## D49. Final Business Configuration (решения на собственика; локално, нищо не е прилагано на Production; 2026-12-17)
**База:** `origin/main` = `2f0044d`; непубличният правен пакет и старата история са отделно (локален клон `redesign/mission-005a-premium-minimal`, без push от него). Файловете на D49 са локален commit на стария клон и се пренасят върху `d46-sync` при следващата синхронизация (с отделно одобрение).
### D49.1 Оператор (изрично одобрено от собственика)
Проектът се развива като **физическо лице**; ЕООД/ЕТ не се разглеждат; фактурите за инфраструктурата са на физическото лице; няма лична регистрация за стопанска дейност; платформата функционира като **посредник**. **Правният и данъчният режим остават за професионално потвърждение** — нищо от тези решения не е правно/данъчно потвърждение; правилата за ДДС/фактуриране остават изключени. Стек: Supabase Free, Vercel Pro, Resend Free (без нови разходи).
### D49.2 Регистър на одобрените бизнес решения и състояние на реализацията
| № | Решение | Състояние в кода / документацията |
|---|---|---|
| Б1 | 30-дневен гратисен период | **Налично:** `plan_transition.grace_days` по подразбиране 30 (005g); гратисният период **не е стартиран** (старт — отделно решение) |
| Б2 | Скриване, не изтриване над лимита | **Налично:** `hidden_reason='plan_limit'`, данните се запазват |
| Б3 | 30 дни за потвърждение на производителите | **Ново (конфигурация):** правило `seller_confirmation` `{window_days: 30}`, изключено; автоматично изпълнение на срока — **не е реализирано** (условие за пилота) |
| Б4 | 30-дневно предизвестие | **Ново (конфигурация):** `terms_notice.min_notice_days` 15 → **30**, правилото остава изключено; механизмът е от R8/Фаза 4 |
| Б5 | Любители и търговци по закон | **Налично:** декларация на производителя + правила (изключени); правният статус — **непотвърден (Ю)**, не се определя автоматично |
| Б6 | Ясни обозначения на статута | **Налично:** `show_seller_badge` (изключено) |
| Ф1 | 10% комисионна върху изделията без доставка | **Налично:** `COMMISSION.cardBps = 1000`, база = цена × количество (доставката не е част) |
| Ф2 | 0% при наложен платеж | **Налично:** `cashOnDeliveryBps = 0`; комисионна се начислява само при карта |
| Ф3 | Stripe таксата за производителя | **Налично:** директно плащане на свързания акаунт + `application_fee_amount` (платформата получава само комисионната) |
| Ф4 | Пропорционално възстановяване, без двойно | **Налично:** книга с кредитни известия (D32/D33), идемпотентни събития |
| Ф5 | Крайни цени на абонаментите | **Налично, без промяна:** Free 0 € / 3, Build 4,99 € / 10, Build Pro 9,90 € / 25, Business 24,90 € / неограничени (`src/lib/plans/catalog.ts`) |
| Ф6 | Обобщено месечно фактуриране | **Налично:** `commission-invoices` (флаг и правило изключени) |
| Ф7 | Карти първоначално само за потвърдени търговци със завършена Stripe верификация | **Налично:** `card_requires_confirmed_seller` + `card-eligibility.ts` (изключено до пилота) |
| Ф8 | Маркетингови имейли само със съгласие | **Налично:** запис на съгласия и отписване (D34) |
| О1 | Хибридна система за рекламации през поръчките | **Ново:** `order_complaints` (купувач → само собствена поръчка; един отворен случай на поръчка; отговор само от собственика на магазина; достъп по RLS) |
| О2 | Напомняне 48 ч, ескалация 72 ч (вътрешни цели) | **Ново:** `order_complaints_sweep` маркира `reminded_at` (≥48 ч) и `escalated` + запис в одита (≥72 ч); срокът е в правилото `order_complaints` (`reminder_hours`, `escalation_hours`); **не изпраща имейли** — изпращането и екраните са следваща стъпка |
| О3 | Скриване на опасни изделия при риск | **Налично:** модерация/скриване от администрация и `safety_reports` (изключено) |
| О4 | Избор на обяви; без избор — най-старите | **Ново (корекция):** при липса на избор оставаха **най-новите**; `005k-01` пренарежда на **най-старите** (`created_at asc`); изборът на производителя остава първи |
| О5 | Контролирано изтриване на акаунти | **Налично:** GDPR процес (D34), без автоматично изтриване |
| О6 | Хибридна верификация (Stripe + админ при несъответствие) | **Частично налично:** `connect-sync` + админ ограничения/рекламации; **изрична опашка за несъответствия — не е изградена** (условие за пилота) |
| — | Транзакционни известия; максимална автоматизация с ръчна намеса | **Налично** (плащания/планове/поръчки; изключения през админ) |
### D49.3 Реализирани компоненти (само действително липсващите)
`supabase/production/005k-01-d49-business-decisions.sql` + `005k-01-rollback.sql` (**не са прилагани на Production**; всеки Production run изисква `allow_production` и одобрение): (1) О4 — пренаписва 4 съществуващи функции (`plan_transition_preview`, `plan_transition_apply`, `plan_transition_reactivate`, `billing_enforce_shop_limit`), **идентични с оригиналите освен наредбата**; (2) B3/B4/О1/О2 — конфигурация (всички правила изключени); (3) `order_complaints` + `order_complaint_submit/respond` + `order_complaints_sweep` (SECURITY DEFINER, само `service_role`, RLS за четене). Rollback: връща наредбата „най-новите“, премества таблицата в `rollback_archive_d49` (данните се запазват) и връща 15 дни. **Не са правени:** API маршрути/екрани за рекламации, имейли за напомняне, автоматично изтичане на срока Б3 — оставени за пилота; няма автоматично изтриване на данни.
**Важно:** докато `005k-01` не е приложена, Production запазва най-новите при лимит. Гратисният период не е стартиран, затова няма ефект; **миграцията трябва да се приложи ПРЕДИ старт на гратисния период**.
### D49.4 Тестове (само за промените)
`tests/005k-d49.test.mjs` — **3/3 PASS** (PGlite): 4-те функции = оригиналите освен наредбата, rollback = оригиналите; конфигурация 30/30/48/72, всички правила изключени, повторимост; рекламации (изключване на чужд купувач, един отворен случай, 47 ч → нищо, 49 ч → напомняне веднъж, 73 ч → ескалация веднъж + одит, отговор само от собственика, достъп по роли, без директен запис/извикване от браузъра). Допълнително: `005k-01` е приложена и върната на Sandbox базата (реална схема) без грешки (функции 2 → 0, notice 30 → 15; временната архивна схема изтрита). Без повторни общи одити.
### D49.5 Отделяне: одобрени бизнес решения ≠ непотвърдени юридически/счетоводни въпроси
Горните решения са **бизнес и оперативни** (одобрени от собственика). **Остават непотвърдени и не се приемат за решени:** Ю1–Ю20 (правен статус на любител/търговец и посредник, задължения за информация/отказ/рекламации, GPSR, DAC7, retention, правни документи и срокове) и С1–С12 (ДДС/данъчен режим на физическо лице и комисионните, фактури/кредитни известия, счетоводно третиране на Stripe такси, ставки). Съдържанието на правните чернови остава в непубличния правен пакет (не в `main`). Числата 30 дни, 48/72 ч са **вътрешни параметри**, не правни ограничения; законовите права на потребителите не се стесняват.
### D49.6 Условия за контролирания пилот 005I-E (оставащи)
1. Отговори Ю1–Ю20, С1–С12 (без тях правилата остават OFF; пилот без включено фактуриране/правила само при изрично решение).
2. Прилагане на `005k-01` (след одобрение, нов backup, преди старт на гратисен период).
3. Автоматичен срок Б3 и опашка за несъответствия по О6; екрани/API/имейл за рекламациите (О1/О2).
4. Първа **реална** Live доставка на webhook (D48): наблюдение в „Event deliveries“ и `billing_events`; thin `Accounts` — при първото Connect свързване; rollback = флагове OFF.
5. Ограничен кръг производители; `PRINTINGBG_UNSUBSCRIBE_SECRET` и необходимите флагове — по един, с отделно одобрение; картите първо само за потвърдени търговци (Ф7).
6. Приет риск: Supabase Free без облачно копие — нов локален криптиран backup преди всяка промяна.
**Следваща стъпка:** одобрение за (а) Production прилагане на `005k-01`, (б) екрани/API/имейл за рекламациите, (в) Б3/О6 автоматизации — в тази последователност, преди пилота.

## D50. Контролирана Production миграция 005k-01 (одобрена от собственика; 2026-12-17)
**Резултат: приложена успешно в една транзакция; всички проверки минаха.** Без deployment, push, плащания, имейли, активиране на правила, старт на гратисен период или разходи. Ю1–Ю20 и С1–С12 **не** се приемат за решени.
### D50.1 Backup
Нов локален криптиран (EFS, `cipher` потвърден „E“) backup извън репото: `D:\printingbg-recovery\backups\pre-005k-20261217-d50\` (`pg_dump -Fc`, схема `public`, 951 записа в архива, SHA-256 `c81f677b…`, `pg_restore -l` чете архива; съдържа данните на `listings` и функцията `plan_transition_apply`; брой: shops 30, listings 72, orders 21, profiles 72). Скрипт: `scripts/production-d50-backup.mjs`. Предишните backup-и са запазени. Supabase Free: няма облачно копие.
### D50.2 Preflight (само четене, `scripts/production-apply-005k-01.mjs`)
- Четирите функции (`plan_transition_preview`, `plan_transition_apply`, `plan_transition_reactivate`, `billing_enforce_shop_limit`) на Production са **идентични с очакваната основа** от `005g-02`/`005h-01` (сравнение на тялото; по 1 екземпляр).
- Зависимости налице: `legal_rules`, `orders`, `audit_record`, `is_shop_owner`; `order_complaints` не съществува; правила 18, **0 включени**; `terms_notice` = 15; фаза `not_started`, гратисният период **не е стартиран**.
- **Влияние върху billing lifecycle:** магазини над сегашния лимит — **0** → `billing_enforce_shop_limit` няма какво да скрие, промяната на наредбата не засяга текущите обяви. Няма `pg_cron` задачи, които да викат тези функции; cron маршрутът `plan-transition` връща 404 (флагът е изключен). **Внимание за бъдещето:** при старт на гратисния период **6 магазина** са над бъдещия лимит (Free = 3) — за тях ще важи изборът на производителя, а без избор остават **най-старите** обяви (решение О4). Преди старта да се прегледа `plan_transition_preview` за тези 6 магазина и да се уведомят производителите.
- Отпечатъци (брой + md5) на 14 таблици преди промяната: shops, listings, orders, order_items, profiles, credit_transactions, billing_*, commission_charges, plan_transition(+choices), seller_complaints, legal_rules.
### D50.3 Прилагане
Една транзакция със защита `allow_production`; при несъответствие — автоматичен rollback (не се наложи). След промяната, **преди commit**: 4-те функции = новата дефиниция (наредба „най-старите“); `order_complaints` с RLS и 1 политика; функциите — без `execute` за `anon`/`authenticated`, с `execute` за `service_role`; таблицата — само SELECT за `authenticated` (без insert/update/delete), нищо за `anon`; правила 20 (+2: `seller_confirmation` 30 дни, `order_complaints` 48/72 ч), **0 включени**; `terms_notice` 30; рекламации 0; гратисен период не е стартиран; отпечатъците на всички 14 таблици (без `legal_rules`, чийто брой стана 18→20) **непроменени**. Commit.
### D50.4 Проверки след commit
Повторен preflight: 4-те функции = новата дефиниция, `order_complaints` съществува; брой shops 30 / listings 72 / orders 21 (непроменени). Публични маршрути: `/`, `/listings`, `/plans`, `/stores`, `/login` → 200; `/dashboard`, `/admin` → 307 (без сесия); cron `plan-transition` → 404; `/api/stripe/webhook` GET → 405 (не е изпращано събитие; deployment не е променян). Тестове: локалните `tests/005k-d49.test.mjs` 3/3 от D49 (без повторение); Production проверката горе е целевата.
### D50.5 Rollback (ако потрябва)
`supabase/production/005k-01-rollback.sql` (функциите към „най-новите“, таблицата към `rollback_archive_d49` с данните, `min_notice_days` 15, изтрива само изключените нови правила). Не е нужен rollback на deployment (кодът не е променян).
### D50.6 Оставащи блокери за пилота 005I-E
1. Ю1–Ю20 и С1–С12 — непотвърдени; правилата остават OFF; Live пилот с фактуриране/правила — само след потвърждение.
2. API/екрани/имейл за рекламациите (О1/О2) и автоматичен срок Б3 / опашка по О6 — не са изградени (таблицата и sweep функцията са готови, но нищо не ги вика).
3. Старт на гратисен период — отделно решение, след преглед на 6-те засегнати магазина.
4. Първа реална Live webhook доставка (D48) и `PRINTINGBG_UNSUBSCRIBE_SECRET`; флагове един по един.
5. Приет риск Supabase Free: нов локален backup преди всяка промяна.
**Следваща стъпка:** одобрение за реализация на API/екрани/имейл за рекламациите (локално, с тестове), после преглед на засегнатите магазини преди гратисния период.

## D51. Пълна система за рекламации по поръчки (локално; без Production SQL, deployment, push, имейли; 2026-12-17)
**Основа:** нов локален клон `d51-complaints` (отделен worktree `C:\Users\welle\.codex\worktrees\d51-complaints\3dprinting_marketplace`) от `d46-sync` = `origin/main` `2f0044d` + само файловете на D49/D50 (`005k-01*`, тест, скриптове). Старата история и непубличният правен пакет не са докоснати и не се публикуват. Правилото `order_complaints` остава **OFF**: всички маршрути връщат 404, интерфейсът не се показва, cron прескача. Сроковете 48/72 ч са **вътрешни цели**; купувачът може да ескалира или приключи по всяко време.
### D51.1 Какво е изградено (върху съществуващото: `legal_mail_outbox`/`drainLegalMail`, `ActionForm`, `ruleEnabled`, `cronGate`, `audit_record`, `staffGate`-модел)
| Изискване | Реализация |
|---|---|
| 1. API | `POST /api/order-complaints` (подаване), `GET /api/order-complaints/[id]` (преглед+история+доказателства), `…/respond` (производител), `…/close` (купувач „решено“), `…/escalate` (купувач), `POST /api/admin/order-complaints/[id]/decide` (администратор, по желание приключва) |
| 2. Купувач | Блок „Рекламация“ в детайлите на поръчката (`my-orders`): форма, статус, история, доказателства, „Проблемът е решен“, „Насочи към администратор“ |
| 3. Производител | Същият компонент в `dashboard/orders?order=…`: история, статуси, отговор |
| 4. Админ опашка | `/admin/order-complaints` (ескалирани; operator+; всяко четене в одита); връзка в менюто |
| 5. Доказателства | Частен bucket `order-complaint-evidence` (private, 5 MB, PNG/JPEG/WebP/PDF, **без** политики в `storage.objects`); качване през сървъра след проверка на страната в БД, content sniffing, случайно име, макс. 8 на рекламация; сваляне само чрез 60-секунден signed URL след проверка на достъпа; при отказ от БД обектът се изтрива |
| 6. Известия | История на събитията е опашката: `notified_at` на събитие; `flushComplaintNotices` → съществуващия `legal_mail_outbox` (нов вид `order_complaint`), dedupe `ocev:<събитие>:<buyer/seller>`; матрица: подадена→двете; отговор→купувач; напомняне 48 ч→производител; ескалация/решение→двете; приключена от купувача→производител; доказателство→без имейл. Админът не се мейлва (Resend Free) — вижда опашката |
| 6. Напомняне/ескалация | `order_complaints_sweep` (преработена): 48 ч напомняне и 72 ч ескалация, по веднъж, със събитие в историята и одит `system` |
| 7. Cron/outbox/квоти | `GET /api/cron/order-complaints` (404 без `PRINTINGBG_ORDER_COMPLAINTS=true`/`CRON_SECRET`; constant-time; прескача при OFF правило; идемпотентен), запис във `vercel.json` на 30 мин. Изпращането остава в съществуващия `legal-mail` worker (retry, MailDeferred при квота, allowlist). **Нов дневен бюджет** `mailBudget` (`PRINTINGBG_MAIL_DAILY_CAP`, по подразбиране 40 писма/ден от 100 на Resend Free), прилаган в `drainLegalMail` за целия legal outbox; при изчерпване редовете остават `pending` |
| 8. История/одит | `order_complaint_events` (buyer/seller/admin/system) + `audit_record` за всяка промяна (с реалната роля на администратора), админ прегледът се записва |
### D51.2 Сигурност и конкурентност
Самоличността идва само от сесията (никое поле от заявката не е actor/buyer); правата се решават в SECURITY DEFINER функциите (само `service_role`): купувач на поръчката / собственик на магазина / персонал. Чужд потребител получава същия 404 като за несъществуващ id (без изтичане). Собственик на магазин не може да рекламира собствена поръчка. Атомарни `UPDATE … WHERE status IN …`; дублирано подаване → `already_open` (уникален индекс); двоен отговор/приключване → само един успява; затворена рекламация е окончателна; RLS: страните четат само своето; `anon`/`authenticated` без директен запис и без достъп до функциите. Без отворени паралелни системи: `seller_complaints` (производител→платформа) е непроменена.
### D51.3 Файлове
SQL: `supabase/production/005k-02-order-complaints-system.sql` + `005k-02-rollback.sql` (**не са прилагани на Production**; изискват `allow_production`). Код: `src/lib/foundation/order-complaints.ts`, `order-complaints-api.ts`, 8 маршрута, cron, `components/complaints/*`, `admin/order-complaints/page.tsx`; промени: `rules.ts` (+`order_complaints`), `legal-mail.ts` (+вид, бюджет), `email-delivery.ts` (+`mailBudget`), `navigation.ts`, `my-orders`/`orders` страници, `vercel.json`.
### D51.4 Тестове (само за новото)
`tests/005k-d51.test.mjs` **9/9 PASS** (PGlite = истински PostgreSQL): затворени права и частен bucket; жизнен цикъл с роли/IDOR и точна история+одит; конкурентни заявки; sweep 48/72 ч по веднъж; доказателства (лимит 8, затворена, достъп по роли, RLS); известия (dedupe по събитие и получател, повторение след „срив“, пропуснат имейл не блокира, неутрален български текст); чисти помощници (валидация, sniffing — .exe отказан, бюджет на квотата); маршрути/UI (правило първо → 404, без самоличност от заявката, cron защита, signed URL, админ само персонал); rollback. Заедно с `005k-d49`, `005j-phase4`, `005j-foundation`: 22/22 минават (1 пропуснат от рамката), `tsc` и `eslint` чисти. Приложена и върната на **Sandbox** с реалната Supabase схема (13 функции, bucket private, 0 storage политики, правило OFF); архивните схеми са изтрити, празният частен bucket остава в Sandbox (SQL не може да го изтрие).
### D51.5 Ограничения и блокери
- **Не е проверено в браузър/E2E** (правилото е OFF, а Production не е променян); UI е само типово/линт проверен. **Не е качван реален файл в Storage** (само код и SQL тестове) — първият реален тест е в пилота.
- `billing_cron_runs` допуска само известни имена на задачи, затова записът за `order-complaints` (като при `legal-mail`) е best-effort и може да не се вижда в health таблото — отделна малка корекция при желание.
- Ю1–Ю20 и С1–С12 непотвърдени → правилото `order_complaints` остава OFF; текстовете на имейлите са неутрални и не обещават правен резултат.
- Преди включване: прилагане на `005k-02` (нов backup + одобрение), env `PRINTINGBG_ORDER_COMPLAINTS=true`, `PRINTINGBG_LEGAL_MAIL=true`, `PRINTINGBG_ENABLE_LEGAL_EMAIL=true`, правилата `legal_mail`/`order_complaints` — всяко отделно одобрение.
**Следваща стъпка:** одобрение за (а) преглед на промените и локален браузърен преглед на екраните със seed данни, (б) Production миграция `005k-02` по процедурата от D50 (backup, preflight, една транзакция), (в) включване по един флаг в пилота 005I-E.

## D51.1 + D52. Валидация на рекламациите и автоматизирана верификация на производители (локално; без Production промени)

**Статус:** всичко е направено локално и в Sandbox. Production SQL, deploy, push, реални плащания и писма: **не**. Всички нови правила и автоматизации са **изключени**. Ю1–Ю20 и С1–С12 остават непотвърдени; правен статут не се определя автоматично. Работен клон: `d51-complaints` (върху `origin/main` 2f0044d).

### Еднократна read-only проверка на Production
- Планираният cron за финансово здраве от 05:23 UTC на 17.12.2026 е **успешен**: `health` стартиран 05:23:36.349, успех 05:23:36.460, без грешка, 0 поредни неуспеха. `limits` и `reconcile`: по 57 пуска, 0 неуспеха.
- `storage.objects`: 7 политики, всички ограничени по bucket (`listing-images`, `shop-images`). **Няма широки политики**; нито една не засяга `order-complaint-evidence`.

### D51.1 — валидация на рекламациите
1. **Браузърен/HTTP E2E в Sandbox** (`scripts/sandbox-e2e-complaints.mjs`, отказва всичко освен Sandbox ref `hyhy…`): реални Auth сесии на купувач, производител, администратор и външен потребител срещу локален `next dev`; изолирани данни `E2E-D51`, пълно почистване и възстановяване на правилата. **71/71.** Покрива: правило OFF = 404/пропуснат cron; матрица 401/403/404/409/400 и IDOR; реално качване и сваляне на доказателство (sha256 съвпада през подписан URL); отхвърлен фалшив `.png` и файл над 5 MB; прякo четене/листване/запис в Storage с anon и с JWT на купувач/производител/външен = отказ; без осиротели обекти; страници по роли; cron 48 ч напомняне / 72 ч ескалация по веднъж; 13 известия с уникални ключове (напомнянето само към производителя); запис, одит и история.
2. **Реален проблем 1 (поправен):** администраторската опашка беше празна — (а) embed `shop:shops(name)` върху таблица без FK; (б) `service_role` нямаше SELECT на новите таблици. Поправка: страницата взима имената отделно; `005k-02` получи `grant select … to service_role`; тестът е допълнен.
3. **Реален проблем 2 (поправен):** конкурентност на дневния лимит за писма. Състезание с 4 едновременни worker-а и лимит 3: с **старата** логика всеки „изпращаше“ едни и същи 3 реда (дублирани извиквания към доставчика; общият брой остана 3 само благодарение на idempotency ключа). Поправка в `005k-03`: атомарен `legal_mail_claim` (advisory lock, брои изпратени + в процес, `FOR UPDATE SKIP LOCKED`, 5-мин. lease); `drainLegalMail` го ползва и винаги освобождава claim-а. **След поправката:** 4 worker-а, лимит 3 → ред по ред изпратени 3, **0 дублирани опита**. Остава споделеният лимит `PRINTINGBG_MAIL_DAILY_CAP` (по подразбиране 40 от 100/ден на Resend Free).
4. **Реален проблем 3 (поправен):** `billing_cron_runs` има CHECK върху имената на задачите; пусканията на `legal-mail` и `order-complaints` тихо се отказваха и мониторингът никога не ги виждаше. `005k-03` разширява ограничението (+`seller-verification`).
5. **Здравен мониторинг:** `legal_health_summary()` (SQL) се слива във `financialHealth`; нови проверки: изчакващи/неуспели/заклещени писма, неизпратени известия по рекламации и верификации, ескалирани рекламации >72 ч, случаи на преглед >7 дни. Очакваните задачи (`legal-mail` 900 с, `order-complaints` 1800 с, `seller-verification` 86400 с) се изискват **само при включен съответен флаг**. Липсваща функция (непримeнена миграция) не чупи отчета.

### D52 — автоматизирана верификация на производители
**Принципи:** срокът е 30 дни от **официалното уведомяване** (`notified_at`), не от регистрацията; просрочието е **само сигнал** — не променя магазини, обяви, планове, профили или плащания и не потвърждава автоматично; Stripe `entity_type` **никога** не задава правен статут (само вдига причина „несъответствие“ за преглед от човек); картови плащания остават под съществуващото правило `card_requires_confirmed_seller` (потвърден + завършен Stripe).
- **SQL `005k-03-verification-mail-claim-health.sql` (+ `005k-03-rollback.sql`):** `seller_verification_cases` и `seller_verification_events` (RLS: собственикът вижда само своя случай и само видимите за него събития; запис само през функции за `service_role`), `seller_verification_start/_batch/sweep/decide/pending_notices/mark_notified`, `legal_mail_claim`, `legal_health_summary`. Причини: `not_declared`, `stripe_problem`, `stripe_not_complete`, `entity_type_mismatch`, `no_profile`, `deadline_passed`. Статуси: чака производителя / нужен преглед / готов за потвърждение / потвърден / приключен. Напомняния 15/7/1 дни (правило `seller_confirmation`, `reminder_days`), всяко по веднъж; след дълъг престой се праща **едно** напомняне. Повторимо инсталиране; rollback архивира данните в `rollback_archive_d52`.
- **Код:** `seller-verification.ts` (неутрални текстове без санкции, поставяне в съществуващия `legal_mail_outbox` с ключ `svev:<event>`), `POST /api/admin/seller-verification/notify` (само super_admin + изрично `NOTIFY`, до 50 за заявка, идемпотентно), `…/[id]/decide` (потвърди / поискай информация / приключи; бележка ≥10 знака; потвърждение минава през `seller_set_verification`, отказва без декларирана форма), cron `/api/cron/seller-verification` (`PRINTINGBG_SELLER_VERIFICATION=true`, всеки ден 04:37 UTC), админ страница `/admin/seller-verification` (причини, статус, срок, история, форма), панелът на производителя показва срока и поискана информация. Реалната роля на всеки администратор се записва в историята и одита.
- **Хибридна проверка:** синхронизираното от Connect състояние + декларацията дават причини; несъответствие → „нужен преглед“; пълна картина → „готов за потвърждение“; решението винаги е на администратор.

### Тестове
- `tests/005k-d52.test.mjs` — 10/10 (PGlite): инсталация/повторимост/затворени за браузъра функции; прозорец 30 дни и идемпотентност; напомняния по веднъж + просрочие без никаква промяна (отпечатъци на магазини/обяви/профили еднакви); хибридни причини, състезание при потвърждение (точно един успех), одит; RLS; известия (ключове, неутрален текст, срив/повторение); claim на писма (споделен лимит между 3 едновременни worker-а, lease, hold); здраве; маршрути/cron/UI; rollback.
- `tests/005k-d51.test.mjs` 9/9, D49, 005j фаза 4/5/6 — общо 49/49 в целевия пакет. `tsc` и `eslint src` — чисто.
- **Sandbox E2E на верификацията** (`scripts/sandbox-e2e-verification.mjs`): **42/42** — правило OFF, роли 401/403, официално уведомяване (30 дни, повторно = 0), RLS по реални JWT, напомняния/просрочие, отпечатъци непроменени, хибрид, решения, паралелно потвърждение (200+404), одит, известия само към собственика (записващ транспорт, 0 реални писма), страница.
- Повторен E2E на рекламациите след промените: 71/71. Състезание за писма: 0 дубликата.
- Целият пакет `tests/*.test.mjs`: 180 теста, 161 успешни, 16 пропуснати, **3 неуспешни — не са от тази работа**: `admin-roles` (маршрути `billing/export`, `complaints/[id]` — файлове, които не съм пипал) и `shop-order-authorization`. Те идват от базата `origin/main`; не са поправяни (извън обхвата), препоръчва се отделна проверка.

### Ограничения и блокери
- Ю1–Ю20 и С1–С12 непотвърдени → правилата `order_complaints` и `seller_confirmation` остават OFF; нищо не се налага автоматично след срока.
- `notified_at` = момент на поставяне в опашката; доставката на писмо може да закъснее (лимит 40/ден, Resend Free).
- Празният Sandbox bucket `order-complaint-evidence` остава (директно изтриване в Storage е забранено).
- Не е правен визуален преглед с екранни снимки; HTTP/сесиен E2E е изпълнен.
- Не е включван нито един Production флаг, правило или cron.

### Ред за прилагане (след отделно одобрение; нищо от това не е направено)
1. Нов локален шифрован backup (Free план: няма PITR) → preflight (хешове, RLS, права).
2. `005k-02` (една транзакция) → проверка → `005k-03` (една транзакция) → проверка на функциите, RLS, ограниченията и че всички правила са OFF.
3. Env флагове във Vercel (всички изключени до пилота): `PRINTINGBG_ORDER_COMPLAINTS`, `PRINTINGBG_SELLER_VERIFICATION`, `PRINTINGBG_LEGAL_MAIL`, `PRINTINGBG_ENABLE_LEGAL_EMAIL`, `PRINTINGBG_MAIL_DAILY_CAP`.
4. Общ deploy на клон `d51-complaints` (scan за тайни като отделна команда; без публикуване на старата история и на нелегалния пакет); cron записите в `vercel.json` идват с deploy-а.
5. Пилот по един флаг: първо рекламации, после верификация; официалното уведомяване (`NOTIFY`) само след потвърдени Ю/С и ръчно одобрение.
6. Rollback при нужда: `005k-03-rollback.sql` след връщане на предишната версия на кода.

## D53. Финална техническа стабилизация (локално; без Production промени)

**Статус:** локално и в Sandbox. Production SQL, deploy, push, плащания, реални писма, активиране на правила: **не**. Всички правила остават OFF. Ю1–Ю20 и С1–С12 непотвърдени. Клон `d51-complaints`. Financial Health не е проверяван повторно.

### 1. Трите неуспешни теста
**Доказано наследени от `origin/main` (2f0044d):** върху чист worktree на `origin/main` падат същите 3. Не са от D49–D52. Причините бяха реални (остарели тестове, не слаба сигурност):
- `admin-roles` ×2: тестът обхожда всички `api/admin` маршрути, но списъкът с очаквани роли беше от преди по-късните мисии; маршрутите зад общите gate-ове (`staffGate`, `adminGate`) или с `hasMinRole` не бяха описани. **Поправка без отслабване:** добавени са 16 маршрута с изрично очаквана минимална роля (`billing/export` super_admin, `sellers/[id]/verification` operator, `complaints/[id]` operator, incidents/retention/terms-notices/privacy export-erase-connect-close super_admin и др.); `required()` разпознава gate-овете с техните роли по подразбиране; нов тест проверява, че всеки общ gate сам чете сесията, сравнява ранга с `hasMinRole` и връща 401/403 (и че минималната му роля по подразбиране е очакваната). Проверката „роля преди достъп до данни“ остава за всеки маршрут.
- `shop-order-authorization`: маршрутът за смяна на статус вече определя собственика през admin клиент върху `shops` (`owner_id` не е четим за browser роли — това е по-строго), а тестът още подаваше `owner_id` през поръчката. Мокът е приведен към реалния контракт (отделно четене на собственика); проверките 400/403/303 и „без запис при чужд потребител“ са непроменени.

### 2. Началото на 30-дневния срок — вече не е „на опашка“
- Случаят се създава **без срок** (`notified_at`/`deadline_at` = null, състояние `pending_notice`). Състояния на известието: `pending_notice → queued → sent → delivered`, или `failed` (включително когато няма адрес за изпращане).
- Срокът тръгва **само** когато известието се счита за дадено според конфигурируемия критерий `notice_basis` в правило `seller_confirmation`: **`sent` (по подразбиране; доставчикът го е приел)**, `delivered` (изисква потвърждение за доставка) или `queued` (не се препоръчва). Началото на срока = момент на изпращане/доставка, не на поставяне в опашката. До тогава няма напомняния и не може да има просрочие.
- Неуспешна доставка → събитие `notice_failed`, причина „Известието не е доставено — срокът още не тече“, предупреждение в здравния отчет; администраторът може да поиска **повторно известие** (`resend_notice`, само при `failed`). По-късно връщане (bounce) не мести срок, който вече тече.
- `delivered`: добавени са `legal_mail_outbox.delivered_at` и `legal_mail_mark_delivery()` за бъдещ Resend webhook; **webhook няма**, затова `delivered` е недостижимо, докато не се добави (критерият остава конфигурируем до правно потвърждение).
- Започването на официално уведомяване изисква включена форма за тип производител (`seller_type_form`), иначе 409 — иначе известието би искало действие, което производителят не може да извърши (**реален UI проблем, открит при прегледа**).
- Тестове: PGlite (queued/failed/без адрес/sent/delivered/queued-basis, повторно известие, bounce след старт) и Sandbox E2E 48/48 (вкл. „queued ≠ уведомен“, старт след „sent“).

### 3. Дневен email бюджет и другите workers
- Намерени други потребители на същия Resend акаунт: имейли за фактури (`billing_document_emails`), известия за планове (`plan_notifications.email_sent_at`) и директни имейли за поръчки (не се записват никъде).
- `legal_mail_claim(limit, cap, total_cap)` вече брои и изпратеното от другите workers днес (`mail_other_sent_today()`; липсваща таблица = 0) и спазва **общ таван** `PRINTINGBG_MAIL_DAILY_TOTAL` (по подразбиране 80 от 100), освен собствения лимит за правни писма (40). Остава резерв за непроследимите директни писма; правните писма отстъпват, а не изчерпват квотата. Здравен отчет: `mail_quota_near` при ≥90 отчетени писма.
- Тестове: 3 едновременни workers, лимит 3 → 3 общо; други workers 50 + таван 55 → 5; Sandbox: 4 worker-а → 3 изпратени, 0 дублирани опита.

### 4. Локален визуален преглед (вграден браузър, Sandbox, изолирани данни)
Прегледани на 375 px и 1280 px: админ „Потвърждение на производители“ (опашка, състояние на известието, форма), админ „Рекламации“, купувач — рекламация към поръчка (история, форма за доказателство), без хоризонтално препълване (единственото „препълване“ е вече съществуващата хоризонтално скролираща лента с табове). **Отстранен един реален проблем:** текстът за срока в панела на производителя и в администрацията предполагаше дата още преди срокът да тръгне — вече показва „срокът още не тече / започва от получаването на известието“. Не е правен редизайн. Ограничение: панелът на производителя (`SellerStatusPanel`) се показва само при включена форма `seller_type_form` и активна декларация, които в Sandbox са изключени/без публикуван текст → визуално не е заснет, проверен е по API и типове.
Данните за прегледа са изтрити; правилата в Sandbox са отново OFF.

### 5. 16-те пропуснати теста
- 8 са PGlite тестове, които изискват **частните базови миграции** (`supabase/migrations/001…`, git-игнорирани, не се публикуват): `005g/005h/005i` postgres, `005j-foundation`, `005j-phase1`, `authorization-followups`, `billing-postgres`, `production-billing-postgres`. Копирах ги локално от стария worktree (игнорирани от git) и ги изпълних локално: **21/21 без пропуск**. Не са пускани към Production.
- 8 са `seo.test.mjs`: изискват `SEO_TEST_ORIGIN` (работещ сайт). Изпълнени срещу локален production build: 9/13 минават; 4 падат само защото очакват канонична схема/хост `https://www.3dprintingbg.com` (локалният е `127.0.0.1`) — среда, не дефект; не са насочвани към Production.

### 6. Финален пакет за общо внедряване (005k-02 + 005k-03) — подготвен, НЕ приложен
**Съвместимост с текущия deployment:** и двете миграции са само разширяващи (нови таблици/колони/функции, разширени CHECK списъци, нов частен bucket); заменените функции (`order_complaint_submit/respond`, `order_complaints_sweep`) са със същите сигнатури и няма код в текущия deployment, който да ги вика; нови права само за `service_role` (и собственикът чете своя случай). Старият код продължава да работи; новият код (без включени флагове) също — всичко е зад изключени правила и флагове.
**Скрипт:** `scripts/production-apply-005k-02-03.mjs` — по подразбиране само read-only preflight; `--apply 02|03|both` и `--rollback 03|02|both`, **една транзакция на миграция**, откат при всяко несъответствие, проверки: 01 приложена, 02/03 не са приложени, нито едно правило не е включено, отпечатъци на shops/listings/orders/profiles/seller_profiles/plans/outbox/фактури/известия **непроменени**, RLS, права, bucket private и без политики за него, конфигурация на правилото. Работи с `--target sandbox|production` (Production изисква точния ref).
**Репетиция в Sandbox:** rollback 03→02, после apply 02→03 със скрипта: всички проверки OK, двойно прилагане е отказано („вече приложена“), правилата — 0 включени.
**Rollback без загуба на данни (обратен ред: първо 03, после 02):** историята на рекламациите и верификациите се архивира в `rollback_archive_d51/d52` (повторен rollback → архив с времеви печат вместо грешка — **поправено**), самата `order_complaints` остава, възстановява се поведението от D50, разширените CHECK списъци остават безвредни. Тест „joint rollout“ с данни: rollback и повторно прилагане, всички правила OFF.
**Безопасна последователност (след отделно одобрение):** (1) нов локален шифрован backup — Free план, няма PITR; (2) preflight; (3) `--apply 02`; (4) `--apply 03`; (5) env флагове във Vercel, всички изключени; (6) общ deploy (scan за тайни като отделна команда; без стара история и непубличния правен пакет); (7) пилот по един флаг: рекламации, после верификация (`seller_type_form` трябва да е включено преди `NOTIFY`); (8) при проблем — спиране на флаг, при нужда предишна версия на кода, после `--rollback both`.

### Тестове и билд
- Целеви: admin-roles + shop-order-authorization 11/11; D52 12/12; D51 9/9; D49, 005j фази 4–6.
- Sandbox E2E: рекламации **71/71**, верификация **48/48**, състезание за писма 0 дубликата.
- **Един финален пълен пакет** (`tests/*.test.mjs`, с локалните частни миграции): 193 теста, **185 успешни, 0 неуспешни, 8 пропуснати** (само SEO, изискват работещ сайт). `tsc` — чисто; `eslint` — 0 грешки, 6 предупреждения (стари/тестови, незначителни).
- **Production build** (`next build`, Sandbox среда, режим production): успешен; новите маршрути са в изхода.

### Блокери и следващи стъпки
- Ю1–Ю20, С1–С12; решение за `notice_basis` (препоръка `sent` до добавяне на webhook за доставка); при желание за `delivered` — Resend webhook (отделна задача).
- Одобрение за Production: backup → preflight → 02 → 03 → флагове → deploy → пилот.
- `SellerStatusPanel` да се види визуално при включена декларация (пилот).
- 4-те SEO теста да се пуснат срещу реалния сайт след deploy (само четене).

## D54. Контролирано внедряване в Production, Фаза A: миграции 005k-02 и 005k-03 (одобрено от собственика)

**Резултат: И ДВЕТЕ МИГРАЦИИ СА ПРИЛОЖЕНИ И ПРОВЕРЕНИ. Кодът не е внедряван, нищо не е публикувано, всички правила и флагове са OFF.** Без deployment, push, плащания, реални писма, официално уведомяване, гратисен период или разходи.

1. **Backup (преди всякакви промени):** нов локален криптиран (EFS) `pg_dump` на схема `public`: `D:\printingbg-recovery\backups\pre-005k-02-03-20261217-d54`. Цялост: `pg_restore -l` чете архива, 966 записа, SHA-256 `ac0be519…f041`; съдържа данните на `listings` и `plan_transition_apply`. Брой към момента: shops 30, listings 72, orders 21, profiles 72. Предишните backup-и са запазени.
2. **Preflight (само четене, чрез `production-apply-005k-02-03.mjs`):** 005k-01 приложена; 02 и 03 не са приложени; 20 правила, 0 включени; нови правила `order_complaints` и `seller_confirmation` налични и OFF; bucket липсва; няма политики за него; `order_complaints` 0 реда; отпечатъци на 12 таблици записани.
3. **Съвместимост с текущия deployment:** текущият код (`origin/main`) не извиква нито `order_complaint*`, нито `legal_mail_claim`, нито `seller_verification*`; с `legal_mail_outbox` работи само чрез select/update на съществуващи колони. Миграциите са разширяващи (нови таблици/колони/функции, по-широки CHECK списъци); старият worker остава работещ.
4. **005k-02 — отделна защитена транзакция: COMMIT.** Данните на 12-те пазени таблици непроменени (touched = []); RLS включен на `order_complaint_events` и `order_complaint_evidence`; bucket `order-complaint-evidence` **private**, лимит 5 242 880 B; права: `anon`/`authenticated` без достъп до новите таблици и функции, `service_role` с достъп; 0 включени правила.
5. **005k-03 — отделна транзакция: COMMIT** (първата вече беше потвърдена, така че нямаше нужда да се спира). touched = []; RLS на `seller_verification_cases/events`; собственикът чете само своя случай; функциите (`legal_mail_claim`, sweep, decide, `legal_health_summary` и др.) затворени за `anon`/`authenticated`; конфигурация на `seller_confirmation`: `window_days 30`, `notice_basis "sent"`, `reminder_days [15,7,1]`; 0 включени правила.
6. **Независима проверка след внедряването (само четене):** shops 30, listings 72, orders 21, profiles 72, seller_profiles 30 — **равни на backup-а**; outbox 0; рекламации 0; случаи 0; гратисен период **не е стартиран**; bucket `order-complaint-evidence`: private; политики на `storage.objects`: 7 (същите, всички по bucket на обяви/магазини, **0 за новия bucket**); автоматизациите продължават: `limits` 57→60 пускания, `reconcile` 61, `health` 1, `notify` 1 — **0 поредни неуспеха**; billing lifecycle и financial health не са пипани.
7. **Публични маршрути (www.3dprintingbg.com):** `/`, `/listings`, `/login`, `/robots.txt`, `/sitemap.xml` — 200; новите страници/API (`/admin/seller-verification`, `/api/admin/seller-verification/notify`) — 404, както се очаква, докато кодът не е внедрен. Vercel логове за грешки за последния час: няма.
8. **Състояние при провал:** не е възникнал; няма частично приложена миграция. Rollback (при нужда, по ред 03 → 02) е `--rollback both` със същия скрипт и не губи данни (архивни схеми).

**Подготвен общ deployment (НЕ изпълнен, чака отделно одобрение):** източник `d51-complaints` (HEAD с D53; старата история и `docs/mission-005j-legal-package.md` не се публикуват). Ред: (а) scan за тайни като отделна команда; (б) push на чист клон/без стара история по одобрена процедура; (в) ръчен Production deploy (автоматичен deploy е изключен), без promote преди проверка; (г) env: `PRINTINGBG_ORDER_COMPLAINTS`, `PRINTINGBG_SELLER_VERIFICATION`, `PRINTINGBG_LEGAL_MAIL`, `PRINTINGBG_ENABLE_LEGAL_EMAIL` — всички неустановени/`false`; `PRINTINGBG_MAIL_DAILY_CAP=40`, `PRINTINGBG_MAIL_DAILY_TOTAL=80`; (д) проверка: старите маршрути, `/api/cron/*` връща 404 при изключен флаг, новият код стартира без активни правила; (е) обратен ход: предишният deployment е достъпен за promote.

**Оставащи условия преди активиране (потвърдени от собственика):** Resend webhook за доставка/bounce с надеждна обработка на `failed` преди официални уведомления; потвърден критерий `notice_basis`; общ контрол на имейл квотата (частично: таван 80 за правните писма; директните писма за поръчки не се отчитат); визуален преглед на `SellerStatusPanel`; Ю1–Ю20 и С1–С12.

## D55. Контролиран Production deployment (тъмен, без promote; одобрено от собственика)

**Резултат: нов Production deployment е създаден и е READY, но НЕ е промотиран.** `www.3dprintingbg.com` продължава да сочи към предишния deployment. Без Production SQL, push, плащания, писма, уведомяване, активиране на правила или платени услуги. Миграциите 005k-02/03 не са прилагани повторно.

**Целостта на отчета:** при D54 единният отчет беше съкратен от 1912 на 112 реда (грешка в моята редакция: заместването на статус реда режеше до първия CRLF в LF файл). Възстановен е пълният текст от комит `9cf9939` (1912 реда, всички исторически секции D1…D53 без загуба), актуалният начален статус е запазен (след D55), D54 и D55 са добавени.

1. **Git основа и commit:** клон `d51-complaints`, основа `origin/main` = `2f0044d` (merge-base съвпада), внедрен commit **`13733681bdd7ad89498c065ce7d7f07747089b85`** (чисто работно дърво). Вместо директория с локални файлове deployment-ът е от **чист `git archive` на този commit**, така че `.next`, `.env*`, `node_modules`, локалните частни миграции и локалните резултати не могат да попаднат в пакета.
2. **Отделен scan на пакета за качване (399 файла):** шаблони за Stripe live/test ключове, `whsec_`, JWT, `sb_secret_`, db URL с парола, Resend ключ, private key, присвоени пароли/токени, пътища/имена на машината, непубличния правен пакет — **0 находки**. Единствените съвпадения са публичният контактен имейл в страниците, ID на платформения Stripe акаунт и ref на Production в `sandbox-db.ts` — **файлове, неизменени спрямо `origin/main`** (вече публични в сегашния deployment). Файлове `*.sql/*.dump/*.zip/*.pem/*.log/.env`, backup, handover, runbook, legal-package в пакета: **няма**. Историята на Git не се качва (CLI качва файловете, не историята).
3. **`.vercelignore`:** изключва `.env*`, `/docs`, `/supabase`, `/scripts`, `/tests`, `*.sql`, `*.dump`, `*.zip`, `*.pem`, `*.log` и др.; пакетът съдържа само `src`, `public` и конфигурационни файлове.
4. **Флагове:** в Production env няма никой от новите флагове (`PRINTINGBG_ORDER_COMPLAINTS`, `PRINTINGBG_SELLER_VERIFICATION`, `PRINTINGBG_LEGAL_MAIL`, `PRINTINGBG_ENABLE_LEGAL_EMAIL`, `PRINTINGBG_MAIL_DAILY_*`) → всичко OFF; `PRINTINGBG_BILLING_LIFECYCLE` и `PRINTINGBG_FINANCIAL_HEALTH` са непроменени. Не е променян никакъв env.
5. **Deployment:** `vercel deploy --prod --skip-domain` (без promote).
   - **ID: `dpl_37jqnWTXV3eJqyUCNue5LsG8HbN3`**, URL `3dprinting-marketplace-3j0t22lmv-boogy1.vercel.app`, target production, статус **READY**, регион fra1, build 1 мин (компилиране 35 s, без грешки; само npm предупреждения).
   - Предишният (активен) deployment: `dpl_HcjAcLSscincfjTWXtDLWbYbifC4` (`…-1ky8534f1-boogy1…`) — `www` все още сочи към него (проверено с `vercel inspect www.3dprintingbg.com`).
6. **Проверка на новия deployment:** адресът му е зад Vercel защита (SSO) и зад заключването на домейна в `proxy.ts` (не са заобикаляни и не са променяни), затова страниците връщат 403/302 извън `www`. През `vercel curl` крон маршрутите `/api/cron/order-complaints`, `/api/cron/seller-verification`, `/api/cron/legal-mail` връщат **404** (флаговете са изключени — безопасното поведение). Поведението при изключени правила (404 на всички нови маршрути, пропуснати cron-ове, без UI блокове) е доказано от Sandbox E2E (D51.1/D52) и от D53; пълна проверка на страниците на новия код чрез домейна е възможна само след promote. `www` — 200, публичните маршрути (`/`, `/listings`, `/robots.txt`, `/sitemap.xml`) — 200 преди и след deployment-а.
7. **Cron-ове:** записите в `vercel.json` на новия deployment (legal-mail, order-complaints, seller-verification и др.) стават активни **само при promote**; докато deployment-ът не е на домейна, действащите cron-ове остават тези на сегашния.
8. **Rollback процедура.**
   - *Преди promote (сега):* нищо не е променено за потребителите; deployment-ът може просто да се игнорира или изтрие (`vercel remove dpl_37jq…`), без последствия.
   - *След promote:* `vercel rollback dpl_HcjAcLSscincfjTWXtDLWbYbifC4` (или `vercel promote` на предишния) връща предишния код за секунди; базата остава на 005k-02/03 (разширяващи, съвместими със стария код). Ако трябва и базата: първо връщане на кода, после `scripts/production-apply-005k-02-03.mjs --rollback both` (без загуба на данни, архивни схеми) — след отделно одобрение и нов backup.
9. **Не е направено:** promote/пренасочване на `www`, промяна на env, включване на правила/флагове, Production SQL, push.

**Оставащи блокери за активиране (запазени):** Resend delivery/bounce webhook с надеждна обработка на `failed`; потвърден `notice_basis`; общ контрол на имейл квотата; визуален преглед на `SellerStatusPanel`; Ю1–Ю20 и С1–С12. **Следваща стъпка (отделно одобрение):** promote на `dpl_37jq…` към `www` и проверка на новия код при всички OFF.

## D56. Контролиран promote в Production (одобрено от собственика)

**Резултат: `www.3dprintingbg.com` сочи към `dpl_37jqnWTXV3eJqyUCNue5LsG8HbN3`; без регресия.** Без нов deployment, Production SQL, push, плащания, писма, уведомяване, промяна на правила, домейн защита, SSO или Turnstile.

1. **Преди promote:** deployment READY (target production, commit `13733681`, чист `git archive`); от новите флагове в Production env няма нито един (0 съвпадения); `BILLING_LIFECYCLE`/`FINANCIAL_HEALTH` непроменени. Базови данни: shops 30, listings 72, orders 21, profiles 72, billing_documents 0, 0 включени правила.
2. **Promote:** `vercel promote dpl_37jq…` — успех за 3 s; `vercel inspect www` → `dpl_37jqnWTXV3eJqyUCNue5LsG8HbN3`.
3. **Маршрути на `www`:** `/`, `/listings`, `/login`, `/robots.txt`, `/sitemap.xml` — 200; защитените (`/admin`, `/admin/order-complaints`, `/admin/seller-verification`, `/dashboard/my-orders`, `/requests/new`) — 307 към вход; `/api/seller/status` — 401.
4. **Нови функции при OFF правила:** `POST` към `/api/order-complaints`, `/api/order-complaints/<id>/respond`, `/api/admin/seller-verification/notify`, `/api/admin/order-complaints/<id>/decide` — **404**; новите cron маршрути `/api/cron/order-complaints`, `/api/cron/seller-verification`, `/api/cron/legal-mail` — **404** (флагове изключени); съществуващите `financial-health`, `billing-lifecycle`, `expire-plans` — 401 без тайна (защитени).
5. **Cron и автоматизации:** след promote `reconcile` (11:22:32) и `limits` (11:26:23) са се изпълнили успешно на новия deployment, **0 поредни неуспеха** (reconcile 62, limits 62); `health` — последно успешно 05:23:36 (дневен, следващият 05:23 UTC), `notify` 1. Billing lifecycle и Financial Health не са пипани.
6. **SEO тестове срещу реалния домейн (само четене):** `SEO_TEST_ORIGIN=https://www.3dprintingbg.com` → **13/13 успешни** (преди пропуснати).
7. **Логове и данни:** Vercel error логове (30 и 15 мин след promote) — няма; данните след promote: shops 30, listings 72, orders 21, правила включени 0, outbox 0, случаи 0, гратисен период не е стартиран — **без промяна**.
8. **Rollback (не е нужен):** `vercel rollback dpl_HcjAcLSscincfjTWXtDLWbYbifC4` (секунди). SQL миграциите не се връщат без отделно одобрение.

**Инцидент в моята работна среда (без ефект върху Production):** при почистване на временния worktree `_base` в D53 изтриването на junction `node_modules` е изтрило `node_modules` в `d51-complaints` и в стария worktree. Възстановено с `npm ci --ignore-scripts` (667 пакета, от lock файла; без разходи) в двата worktree-а; кодът и Git са незасегнати.

**Оставащи блокери за активиране (запазени):** Resend delivery/bounce webhook с надеждна обработка на `failed`; потвърден `notice_basis`; общ контрол на имейл квотата; визуален преглед на `SellerStatusPanel`; Ю1–Ю20 и С1–С12.

## D57. Синхронизация с GitHub (одобрено от собственика)

**Резултат: `main` е синхронизиран с Production кода; fast-forward, без force.** Без Production SQL, deployment, промяна на флагове, плащания, писма, разходи; не са изтривани worktree директории или junction-и.

1. **Основа:** `origin/main` = `2f0044d` (непроменен след fetch); 8 локални commit-а D49–D56 върху него.
2. **Scan на изходящите промени** (добавените редове, без `docs/`): Stripe/Supabase/Resend ключове, `whsec_`, JWT, db URL с парола, private key, присвоени пароли, пътища на машината, ref на Sandbox, `acct_`, непубличен правен пакет/чернови — **0 находки**; единствените имейл адреси са тестови (`@example.test`, `@x.test`); файлове `.dump/.zip/.pem/.env/.log`: няма (единственото със „backup“ в името е скриптът `production-d50-backup.mjs` — без данни и тайни). Непубличният правен пакет не е проследяван в Git и не присъства в историята на изходящия commit.
3. **Чиста история:** новият клон е създаден от `origin/main` и съдържа **един** commit (`6b2ca444`), съставен от дървото на внедрения `13733681` **без папка `docs/`** (вътрешните отчети, вкл. този, не се публикуват). Старата история (8-те commit-а, старият клон) не е публикувана. Съдържание: 47 файла (+2451/−13): код D49–D53, миграции `005k-01…03` с rollback, скриптове за внедряване и Sandbox проверка, тестове, `vercel.json`.
4. **Push:** `git push origin HEAD:main` → `2f0044d..6b2ca44` (fast-forward; предварително `merge-base --is-ancestor` потвърден; без `--force`).
5. **Идентичност на runtime кода:** `git diff --cached 13733681 -- src public package.json package-lock.json next.config.ts vercel.json .vercelignore tsconfig.json` = празно (преди commit); GitHub `main` и Production `dpl_37jq…` се строят от един и същ runtime код.
6. **Автоматичният deployment е изключен и не е създаден нов:** `vercel.json` `git.deploymentEnabled.main=false`; след push (и изчакване) най-новият deployment остава `dpl_37jq…` (19 Ready Production, без промяна на броя), `www` → `dpl_37jqnWTXV3eJqyUCNue5LsG8HbN3`.

**Бележка:** оставащите локални клонове (`d51-complaints`, старият `redesign/mission-005a-premium-minimal`) остават само локално; работният клон за push е `d57-sync` (в worktree `d51-complaints`).

**Оставащи блокери (запазени):** Resend delivery/bounce webhook; потвърден `notice_basis`; общ контрол на имейл квотата; визуален преглед на `SellerStatusPanel`; Ю1–Ю20 и С1–С12.

## D58. Завършване на имейл инфраструктурата (локално; без Production, deployment, push, имейли, Live webhook)

**Резултат: всичко е изградено и проверено локално и в Sandbox; нищо не е публикувано или приложено в Production.** Работен клон `d57-sync` (основа `origin/main` `6b2ca444`), commit `998a245` (21 файла, +1137/−29), не е публикуван. Документацията на Resend е прочетена от официалните страници (webhooks: introduction, event types, verify requests, bounced, failed, retries-and-replays).

### 1. Resend webhook (`POST /api/webhooks/resend`)
- **Неактивен (404), докато няма `RESEND_WEBHOOK_SECRET`.** Ред: лимит на размера (64 KB, иначе 413) → подпис върху **оригиналния низ на тялото** → разбор → база.
- **Подпис (Svix):** подписано съдържание `svix-id.svix-timestamp.тяло`, HMAC-SHA256 с base64 ключа след `whsec_`, сравнение в постоянно време с всеки `v1,…` запис; неверен/липсващ подпис, друг секрет, непозната версия → 400. Реализирано ръчно с `node:crypto` (без нова зависимост), покрито с тестове.
- **Replay защита:** `svix-timestamp` извън ±5 минути → 400. **Идемпотентност:** `svix_id` е уникален в базата — повторна/повторена доставка → `duplicate`, без втори запис.
- **Събития:** `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.suppressed` (→ bounced), `email.failed`, `email.complained`; `opened/clicked/received/scheduled` и непознати се игнорират (200). Пази се само тип, `email_id`, време и клас на bounce — **без адреси, теми и текст**; логовете не съдържат лични данни.
- **Състояния и последователност:** `sent < delayed < delivered < bounced/failed < complained`. По-високо състояние печели; късно закъснялото „sent/delayed“ след „delivered“ е `history_only`; **bounce след delivered (или delivered след bounce) е противоречие** — историята се пази и редът се маркира `delivery_conflict`. Събития преди свързването с писмото се пазят като `orphan` и се прилагат по реда на настъпване при записване на provider ID.
- **Връзка с реалния provider message ID:** работникът на правната поща записва върнатия от Resend ID в `legal_mail_outbox.provider_message_id` веднага след изпращане (`legal_mail_set_provider_id`).
- **Мониторинг:** `GET /api/admin/email-delivery` (оператор+; 401/403 иначе) — броячи по състояние, конфликти, бюджет, опашка и последните 50 събития (без адреси); плюс нови проверки в `legal_health_summary`/Financial Health (bounce 24 ч, забавяне >1 ч, конфликти, orphan >1 ч, изпратени без събития >2 ч, 90% от дневен/месечен бюджет, опашка).

### 2. Официални уведомления
- **Състояния:** `pending_notice → queued → sent → delayed → delivered`, или `bounced`/`failed`. Началото на 30-дневния срок остава според `notice_basis` (текущ по подразбиране `sent`); **препоръчителен технически критерий е `delivered`** — записан само като данни (`notice_basis_recommended`), **не е приет за юридически потвърден и не е включен**.
- **Недоставено известие** (bounced/failed преди старт): срокът **не тръгва**, **няма просрочие и санкция**; администраторът може да го изпрати отново (**веднъж за всеки провал — без дублиране**).
- **Противоречие след старт на срока** (bounce след delivered): записва се `notice_conflict`, случаят става „нужен е преглед“, напомнянията и „просрочие“ се спират, **историята се пази**; администраторът го затваря с бележка (`resolve_notice_conflict`) и той не се вдига повторно.
- Нищо извън случая не се променя (магазини, обяви, профили, планове — доказано с отпечатъци в тестовете и Sandbox E2E).

### 3. Единен контрол на имейл квотата (`PRINTINGBG_EMAIL_BUDGET=on`)
- **Всички изпращачи през Resend** минават през един атомарен бюджет: правна поща, фактури, платени поръчки, плановите известия, **директните писма** (потвърждение на поръчка, статус, промяна на план, сигнал за обява) и масовото съобщение. Резервиране → изпращане → потвърждение/освобождаване (регистър `email_budget_ledger`, advisory lock; 30 едновременни заявки при лимит 20 → точно 20 успешни).
- **Дневен и месечен лимит** (по подразбиране 100/ден и 3000/месец = Resend Free), с **приоритети**: critical 100%, high 90%, normal 75%, bulk 50% от лимита. Резервация без потвърждение изтича за 10 мин.
- **При достигната квота:** работниците с опашка отлагат (`MailDeferred`, без изразходван опит); **важните директни писма (critical/high) отиват в трайна опашка** (`email_direct_queue`, дедупликация, лизинг, backoff 5/10/20… мин, до 6 опита, стабилен idempotency ключ на Resend, текстът и адресът се изтриват след изпращане) и се изпращат от нов cron `/api/cron/email-queue` (404 без флага); нормалните/масовите се пропускат, никога над лимита.
- **Безопасно по подразбиране:** без флага поведението е старото; ако бюджетът е недостъпен (напр. миграцията не е приложена) писмото **пак се изпраща** (fail-open), а 429 на Resend се класифицира както досега. Старите ограничения (`PRINTINGBG_MAIL_DAILY_CAP` 40 / `..._TOTAL` 80) остават допълнително.
- **Външни изпращачи (ограничения):** приложението **не може да види** писма, изпратени извън кода му: имейли на Supabase Auth, ако е настроен Resend SMTP (**не съм могъл да проверя без достъп до таблото; нужна е проверка от собственика**), ръчни/тестови изпращания от таблото на Resend, други приложения със същия API ключ. За тях е заделен резерв `external_daily=5`, `external_monthly=100` (редактируеми в `email_budget_settings`). Индикатор: събития от webhook за непознати съобщения се отчитат като `orphan` и дават предупреждение.

### 4. SellerStatusPanel — реален визуален преглед (Sandbox, тестова декларация v9999)
- Desktop 1280 и mobile 375; реални данни за случаи „чакащ със срок“ и „просрочен“, останалите състояния чрез същия компонент с подменен отговор на `/api/seller/status`: без случай, чакащ, **просрочен**, преглед, **бележка от администратор (дълга)**, срок още не тече, профил в процес/ограничен/потвърден. Проверени текстове, пренасяне, излизане извън рамката (0), бутон 44 px, без хоризонтален скрол.
- **Установен и поправен 1 проблем:** изречението завършваше с „г..“ (двойна точка след датата `8.01.2027 г.`). Поправено (`verificationText`). Други проблеми не са установени. Админ страницата показва новите състояния („Известието е върнато (bounce)“, „Противоречиви данни за доставката…“).

### 5. Тестове и резултати
- **`tests/005k-d58.test.mjs` — 10/10:** подпис (валиден, променено тяло, друг секрет, стар/бъдещ timestamp, няколко подписа, липсващи хедъри), разбор (без лични данни, игнорирани/повредени), история (дубликати, разместени, orphan, противоречия, права на браузърните роли), състояния на известия (delayed/bounced преди и след старта, без просрочие, еднократно повторно изпращане, затваряне на конфликт), бюджет (конкурентност, дневен/месечен, приоритети, изтичане, външен резерв), бюджет в TypeScript (flag off, release, fail-open), опашка (дедупликация, лизинг, backoff, 6 опита, изтриване на данните), webhook маршрут край-до-край (404 без секрет, 400/413/500, replay), статични проверки (всеки Resend вик е бюджетиран, предишните миграции не са редактирани) и **rollback** (повтаряем, таблиците се архивират, 005k-03 поведението се връща).
- **Целеви regression (12 файла): 95/95** (005k-d49/d51/d52/d58, 005i, 005j, 005g, admin-roles, shop-order-authorization). Поправени 2 теста заради новия код (мок на бюджета, списък на админ маршрутите).
- **Sandbox E2E** (`scripts/sandbox-e2e-email.mjs`, реален локален сървър + Sandbox база, запис-транспорт, подписани тестови събития, **без реални писма**): **46/46** — фалшив/чужд/липсващ подпис, стар timestamp, 413, delayed→delivered→стартиране на срока, повторение със същия svix id, закъсняло „sent“, bounce след старт → преглед без просрочие, мониторинг без адреси и роли, разрешаване, опашка при бюджет 2 (изпратени 2, третото отложено, после изпратено, без дубликати).
- **`tsc --noEmit` чист; production build (`next build`, Sandbox среда) успешен**, новите маршрути са в изхода.
- Sandbox: приложена `005k-04` (два пъти — повтаряема); правила/профил/бюджет върнати. **Бележка:** таблицата на декларациите е само-за-добавяне; остава 1 неактивен тестов ред v9999. При чистенето по грешка изтрих запазения файл със състоянието и върнах правилата на `false` по известното им начално състояние (проверено: 0 случая, 0 активни декларации, 0 включени правила).

### 6. Миграция и rollback
- `supabase/production/005k-04-email-delivery-and-budget.sql` — **само разширяваща**, с защита за Production (`allow_production`), повтаряема; не пипа 005k-01…03. Заменя 4 функции със същите подписи (`seller_verification_status_for/sweep/decide`, `legal_health_summary`).
- `005k-04-rollback.sql` — връща функциите към 005k-03 и **архивира** (не трие) новите таблици в `rollback_archive_d58`; приложението се връща първо (старият код не вика новите функции).

### 7. Ограничения и допускания
1. **Нищо не работи в Production**, докато собственикът не одобри: backup + прилагане на `005k-04`, Live webhook в Resend (URL `https://www.3dprintingbg.com/api/webhooks/resend`, събития sent/delivered/delivery_delayed/bounced/failed/complained/suppressed), `RESEND_WEBHOOK_SECRET`, `PRINTINGBG_EMAIL_BUDGET=on` и **нов deployment** (нов cron `email-queue` е във `vercel.json`).
2. Документацията на Resend не посочва кои HTTP кодове са „успех“ (използваме 2xx) и че повторенията имат нов `svix-timestamp`; ако повторение пренесе стария час, след 5 мин ще получи 400 (ръчно повторение от таблото го подписва наново). Прозорецът е константа (`WEBHOOK_TOLERANCE_SECONDS`).
3. Историята на доставките е свързана с писмата само за **правната поща** (официални известия). Фактури, плановите известия, платените поръчки и директните писма също отчитат бюджета, но събитията за тях се пазят като `orphan` история (достатъчно за мониторинг, не променят състояния).
4. Резервация, чийто работник е спрял след изпращане, но преди потвърждение, се освобождава след 10 мин — възможно е еднократно подценяване с 1 единица.
5. `complained` (спам жалба) се записва, но не променя състоянието на известието.
6. Каналът Resend webhook е на ниво акаунт: събития от външни изпращачи пристигат като `orphan`.
7. Ю1–Ю20 и С1–С12 остават непотвърдени; **не е стартирано официално уведомяване**; `notice_basis` не е променян.

### 8. Следващи стъпки (всяка с отделно одобрение)
1. Преглед на `005k-04` и backup; прилагане в Production (скрипт по образеца на D54) и проверка.
2. Създаване на Live webhook в Resend + секрет във Vercel (`RESEND_WEBHOOK_SECRET`); тест с Resend тестови адреси (`delivered@`/`bounced@resend.dev`), без клиентски писма.
3. Проверка дали Supabase Auth ползва Resend SMTP; при „да“ — увеличаване на `external_*`.
4. Нов deployment (включва `email-queue` cron), после `PRINTINGBG_EMAIL_BUDGET=on`; наблюдение на `/api/admin/email-delivery`.
5. Юридическо решение за `notice_basis` (препоръка: `delivered`); Ю1–Ю20 и С1–С12; чак тогава официално уведомяване.

## D59. Финално заздравяване на имейл системата и готовност за миграция (локално)

Без Production SQL, deployment, push, реални писма, Live webhook, активиране на правила и разходи. Основа `d57-sync` `998a245`; миграцията `005k-04` още не е прилагана в Production, затова е допълнена на място (не е „вече приложена“ миграция).

1. **Бюджет при недостъпна система (flag ON):** вече **fail-closed** — при грешка в бюджета се хвърля `MailDeferred` (повторен опит след 5 мин), нищо не се изпраща. Работниците задържат реда си; важните директни писма (critical/high) отиват в трайната опашка, а ако и тя е недостъпна, грешката се връща на извикващия (не се губи тихо). Flag OFF: старото поведение (дори без ключ за идемпотентност на директните писма). Тест: недостъпен бюджет → 0 изпращания.
2. **История на доставките за всички категории:** регистърът на бюджета носи `provider_message_id` за всяко приемане от Resend (поръчки, статуси, планове, фактури, платени поръчки, опашка), а `email_event_apply` свързва събитията през него → резултат `tracked` със `source` и състояние на доставка в регистъра (същата наредба на състоянията). Само **наистина непознати ID-та** остават `orphan` (външни изпращачи); събитие, дошло преди потвърждението, се осиновява при `commit`. Правната поща остава в `legal_mail_outbox`. Ограничение: при изключен бюджетен флаг няма регистър, следователно такива събития остават `orphan`.
3. **Срив между приемане и потвърждение:** непотвърдена резервация се брои **консервативно 24 ч** (писмото може да е прието), стабилен ключ (`legal-mail/<id>`, `plan-notification/<id>`, `direct-queue/<id>`, за директни — хеш на съдържанието) се подава и на Resend, и на регистъра: повторен опит **преизползва** резервацията (без двойно броене; провайдърът де-дублира писмото). `email_budget_reconcile` (вика се от cron `email-queue`) затваря резервации >24 ч като `expired`; health предупреждава за „stale“ резервации.
4. **Supabase Auth SMTP — не можах да проверя** (няма достъп до таблото; публичните API отговори не показват SMTP; настройките не са пипани). **Вашата проверка:** Supabase Dashboard → проект `gyzjiwuaczfjrkztwjzm` → *Authentication* → *Emails* → таб *SMTP Settings*: ако „Enable custom SMTP“ е включено и хостът е `smtp.resend.com` — Auth писмата (регистрация, възстановяване на парола) тратят квотата на Resend, невидими за бюджета; тогава увеличете `external_daily/external_monthly` в `email_budget_settings`. Ако е изключено — ползва се вграденият имейл на Supabase (отделна квота). Допълнително: Resend → *Emails* → писма с подател/ключ, различен от приложението.
5. **Липса на доставка и противоречия блокират просрочието:** доказано с тестове — просрочие **не** се слага при `delayed`, при `bounced`, при противоречиви събития и (ново) когато писмото има provider ID, но **48 ч няма никакво събитие** (мълчалив/неработещ webhook). При потвърдена доставка поведението е както преди; без provider ID (без webhook) — непроменено. `notice_basis` не е променян (`sent`; препоръка `delivered` само като данни).
6. **Production скрипт** `scripts/production-apply-005k-04.mjs` (по образеца на D54): по подразбиране само preflight; `--dry-run` (прилага, проверява, **връща**), `--apply`, `--rollback`; една транзакция, `allow_production` само вътре в нея; отказва при липсваща 005k-03, вече приложена 04, включено правило или променен `notice_basis`; пръстов отпечатък на 12 таблици (за таблиците, които само получават колони — върху старите колони) трябва да е непроменен; последваща проверка: RLS, без достъп на anon/authenticated, права само за service_role, **подписите, които вика текущият deployment** (`legal_health_summary`, `seller_verification_sweep/decide/status_for`) съществуват и отговарят в старата форма, `billing_cron_runs` приема `email-queue`, бюджет 100/3000, 0 включени правила. Резултат в Sandbox: dry-run ✔ (върнат), apply ✔, повторно apply → отказ, rollback ✔ (005k-03 възстановен), reapply ✔; данните непроменени. **Съвместимост:** текущият deployment `dpl_37jq…` не вика нови функции и ползва същите сигнатури; новите колони/таблици са добавъчни; стар код + нова схема работят (потвърдено от тестове на старите сценарии върху схемата с 04). Rollback: `--rollback` (функциите към 005k-03, таблиците се архивират в `rollback_archive_d58*`).
7. **Точна последователност за Production** (всяка стъпка — отделно одобрение; Free план без PITR):
   1. Нов локален backup (по D50 скрипта) и проверка на размера/данните. 2. `node scripts/production-apply-005k-04.mjs <config> <ca>` (preflight) → `--dry-run` → преглед → `--apply`. 3. Проверка: `legal_health_summary()` без грешка, `billing_cron_runs`, 0 включени правила, deployment `dpl_37jq…` отговаря нормално (публични маршрути, cron 401/404). 4. Проверка на Supabase Auth SMTP (т.4) и при нужда корекция на `external_*`. 5. Нов deployment от публикуван `main` (първо push на `d57-sync` с fast-forward по D57 правилата, без вътрешните отчети); `vercel.json` добавя cron `email-queue`; пази се rollback цел `dpl_37jq…`. 6. В Resend → *Webhooks* → *Add Endpoint* `https://www.3dprintingbg.com/api/webhooks/resend`, събития: `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.failed`, `email.complained`, `email.suppressed`; копирайте *Signing Secret* (`whsec_…`) директно във Vercel → Settings → Environment Variables → `RESEND_WEBHOOK_SECRET` (Production; без да се показва в чат). 7. Redeploy/promote, така че секретът да влезе в сила; endpoint без секрет остава 404. 8. **Контролиран тест:** от Resend таблото „Send test event“ (подписан тест) → ред в `email_provider_events` с `orphan`; след това ЕДНО писмо до `delivered@resend.dev` и ЕДНО до `bounced@resend.dev` (Resend тестови адреси, без клиентски писма) през нарочно създаден служебен ред/скрипт → проверка на `tracked`/`applied`, `/api/admin/email-delivery`, health. 9. Чак след успешен тест: `PRINTINGBG_EMAIL_BUDGET=on` + redeploy; наблюдение 24 ч (стари лимити `PRINTINGBG_MAIL_DAILY_*` остават). 10. Rollback при проблем: махане на флага/секрета (мигновено, старо поведение); при нужда `--rollback` и предишен deployment.
8. **Тестове:** `tests/005k-d58.test.mjs` **12/12** (2 нови D59 + 2 обновени); целеви regression (005k-d51/d52, 005i-automation, admin-roles) **39/39**; `tsc` чист; **production build успешен** (маршрутите `email-queue`, `webhooks/resend` в изхода). Sandbox схемата е синхронизирана с финалната `005k-04` чрез самия скрипт. Визуалният преглед и несвързаните тестове не са повтаряни.
9. **Остава:** Ю1–Ю20 и С1–С12 непотвърдени; `notice_basis` не е активиран; Live webhook, миграция, deployment и флагове — не са правени.

## D60. Контролирана Production миграция на имейл системата (005k-04 приложена)

Одобрено от собственика. Без deployment, push, промяна на env, Live webhook, реални писма и разходи. Всички проверки по-долу са само четене освен самото прилагане.

1. **Backup:** `D:\printingbg-recovery\backups\pre-005k-04-20261217-d60` (EFS „E“, извън репото, `pg_dump -Fc`, схема `public`): 1048 записа, `pg_restore -l` чете архива, SHA-256 `5c79e207…e6ad2`, съдържа `listings` и `plan_transition_apply`; shops 30, listings 72, orders 21, profiles 72. Предишните backup-и са запазени.
2. **Preflight (само четене):** 005k-03 приложена, 04 не; 0 включени правила; `notice_basis` `sent`; отпечатъци (брой + md5) на 13 защитени таблици записани.
3. **Dry-run с rollback:** `--dry-run` приложи, изпълни всички проверки и върна транзакцията: `touched = []`, `post.ok = true`, състоянието след това — 04 не е приложена.
4. **Прилагане:** `--apply` — една транзакция, COMMIT. `touched = []` (данните на защитените таблици непроменени), RLS включен на 4-те нови таблици, `anon`/`authenticated` без достъп до таблиците и функциите, само `service_role`; подписите, които вика текущият deployment (`legal_health_summary`, `seller_verification_sweep/decide/status_for`, `legal_mail_claim`), съществуват и отговарят в старата форма (плюс новите ключове `delivery`, `budget`, `direct_queue`); `billing_cron_runs` приема `email-queue`; 0 правила.
5. **Потвърждение след прилагането (отделни четения):** бюджет `100/ден`, `3000/месец`, външен резерв `5/100`; `email_provider_events` 0, `email_budget_ledger` 0, `email_direct_queue` 0; shops 30, orders 21 (както преди); `legal_health_summary().delivery` и `.budget` отговарят (нули, `stale_reserved` 0); `notice_basis` `sent`; 0 включени правила.
6. **Публични маршрути и здраве:** началната страница 200; `/api/webhooks/resend`, `/api/cron/email-queue`, `/api/admin/email-delivery` — 404 (старият код ги няма; webhook без секрет е 404 и в новия). Billing Lifecycle: крон задачите `limits` (последно 12:11 UTC) и `reconcile` (12:07 UTC) минават без последователни грешки (65 изпълнения, 0 провала) и след миграцията. **Production логове:** `vercel logs` не върна записи (CLI филтрира по клон и не намери такива за `main`/текущия клон) — **логовете не бяха прегледани**; грешки не са наблюдавани по другите канали. Отворено: преглед на Vercel Runtime Logs от таблото.
7. **Едно общо внедряване вместо три (безопасно и технически възможно):** `RESEND_WEBHOOK_SECRET` и Resend endpoint могат да се подготвят ПРЕДИ deployment-а, защото миграцията вече е в Production, а текущият код не слуша на този URL (404). Ред: (а) push на `d57-sync` към `main` с fast-forward по D57 (без вътрешните отчети); (б) в Resend → Webhooks създава се endpoint `https://www.3dprintingbg.com/api/webhooks/resend` със събитията `email.sent, email.delivered, email.delivery_delayed, email.bounced, email.failed, email.complained, email.suppressed`, копира се `whsec_…` директно във Vercel `RESEND_WEBHOOK_SECRET` (Production, без показване); до deployment-а доставките на Resend получават 404 и се повтарят (до 8 опита) — безопасно, но стари повторения могат да изтекат, затова (б) се прави непосредствено преди (в); (в) ЕДИН deployment от `main` (носи кода, крона `email-queue` и секрета); (г) проверка: Resend „Send test event“ → подписан ред в `email_provider_events`, неподписан → 400, `/api/cron/email-queue` без ключ → 401/404; (д) флагът `PRINTINGBG_EMAIL_BUDGET=on` остава ИЗКЛЮЧЕН, докато не бъде одобрен — после само нова промотирана версия на env (бърз rollback = махане на флага). Не се правят отделни deployment-и за секрет и за флаг, ако (б) и (в) се извършат в един прозорец и флагът се включи с един последен redeploy при одобрение.
8. **Контролиран тест** `scripts/production-email-controlled-test.mjs`: една транзакция с ВИНАГИ rollback — без писма, без webhook, без официални уведомления, без правила. Проверява върху реалната схема: доставка → `applied`, късно `delayed` → `history_only`, повторение на същото `svix-id`, bounce след доставка → `conflict`, писмо извън правния outbox → `tracked` (с източник), събитие преди потвърждението → осиновяване при commit, непознат ID → `orphan`, повторен опит със същия ключ → `reuse`, статус на бюджета, 0 правила. Резултат в Sandbox: 12/12, след rollback 0 остатъчни редове. **Не е пуснат в Production** (по желание, като част от стъпка г).
9. **Състояние на ограниченията:** EMAIL_BUDGET OFF; секрет липсва; Live webhook не е създаван; deployment/push не са правени; правила, плащания и гратисен период изключени; `notice_basis` не е пипан; проверката на Supabase Auth SMTP — от собственика (Authentication → Emails → SMTP Settings); Ю1–Ю20 и С1–С12 непотвърдени.

## D61. Resend webhook и Production конфигурация (одобрено от собственика)

Без deployment, Production SQL, писма, промяна на `notice_basis`, промяна на API ключа и разходи. `005k-04` не е прилагана повторно.

1. **GitHub синхронизация:** чист клон `d61-sync` от `origin/main` `6b2ca444` с ЕДИН commit `b4338360` (дървото на `d57-sync`, 23 файла, +1335/−29; `docs/` непроменена спрямо `origin/main`, т.е. без вътрешните отчети и частните документи). Scan на 1335 добавени реда: ключове Stripe/Supabase/Resend, `whsec_`, JWT, db URL с парола, private key, присвоени пароли, лични пътища, ref на Sandbox, `acct_`, имейл адреси; файлове `.dump/.zip/.pem/.env/.log` — **0 находки**. `git push origin d61-sync:main` → `6b2ca44..b433836`, fast-forward (`merge-base --is-ancestor` потвърден), без force. Старата история не е публикувана. След push няма нов deployment (автоматичният е изключен): `www` остава `dpl_37jq…`, 20 Production deployment-а както преди.
2. **Resend webhook:** през Dashboard, преди това списъкът беше празен (няма дубликат). Един endpoint (`bfef6c73-79fb-43e4-a541-3502e6a09ef7`) към `https://www.3dprintingbg.com/api/webhooks/resend`, събития: `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.failed`, `email.complained`, `email.suppressed`; статус Enabled. Формата няма опция за неактивен endpoint, затова интервалът до deployment трябва да е кратък: дотогава маршрутът връща 404 и Resend повтаря доставките (до 8 опита) — безвредно, а приложението още не праща писма с активен бюджет. API ключът не е пипан.
3. **Секрет:** `RESEND_WEBHOOK_SECRET` — Vercel, тип Secret (чувствителна), среда само Production; копирана от Dashboard на Resend и поставена от собственика (автоматизираният клипборд между таблите не работи, затова стойността не е минавала през сесията ми). `vercel env ls` потвърждава наличието (Production). Коректността на стойността ще се докаже чак с подписан тест след deployment.
4. **Vercel Runtime Logs (Dashboard):** за последното денонощие (16 дек 14:18 – 17 дек 14:18): Info 0, Warning 0, Error 0, Fatal 0 — няма записи. Request Logs не са отваряни.
5. **Supabase Auth SMTP (само четене):** проект `3dprinting-marketplace` (`gyzjiwuaczfjrkztwjzm`) → Authentication → Emails → SMTP Settings: „Enable custom SMTP“ е **изключено**. Auth писмата (вход, възстановяване) минават през вградената услуга на Supabase, не през Resend → не харчат квотата на Resend. Нищо не е променяно.
6. **Deployment commit:** `b4338360` (`origin/main`). Какво носи: webhook маршрут, крон `email-queue` (`19-59/15 * * * *`), бюджет (OFF без флаг), проследяване на доставките, health, админ преглед. Пред-проверки (вече направени): build и целеви тестове на `d57-sync` дървото (идентично с `b4338360`), миграцията е в Production. **Ред за следващото одобрение:** (а) `vercel deploy --prod` от чист чекаут на `b4338360` по процедурата от D56 (с `.vercelignore`), (б) без автоматично пренасочване докато проверките не минат: промотиране на новия deployment към `www` чак след тях, (в) проверки: `/` 200; `/api/webhooks/resend` без подпис → 400, а не 404 (секретът е зареден); подписан тест от Resend Dashboard („Send test event“ на webhook-а) → ред в `email_provider_events` (`orphan`); `/api/cron/email-queue` без ключ → 401/404; Financial Health и Billing Lifecycle без нови грешки; Runtime Logs без грешки. (г) `PRINTINGBG_EMAIL_BUDGET` остава OFF, докато не бъде отделно одобрен.
7. **Rollback:** текущ deployment `dpl_37jqnWTXV3eJqyUCNue5LsG8HbN3`. Ако новият deployment е с проблем: Vercel → Promote/`vercel rollback dpl_37jq…` (или не се промотира, ако е създаден без `--prod` алиас); при проблем само с webhook — изтриване/изключване на endpoint-а в Resend и/или махане на `RESEND_WEBHOOK_SECRET` (маршрутът отново връща 404); бюджетът се връща с махане на флага (ако е бил включен). SQL rollback (`production-apply-005k-04.mjs --rollback`) е само с отделно одобрение; схемата е добавъчна и старият код работи със нея.
8. **Отворено за собственика:** подписан тест след deployment; Ю1–Ю20 и С1–С12; потвърждение на `notice_basis`; включване на `PRINTINGBG_EMAIL_BUDGET`.

## D62. Production deployment и валидиране на webhook (одобрено от собственика)

Без SQL, миграции, писма, плащания, официални уведомления, правила, промяна на `notice_basis`, API ключове или SMTP; втори webhook не е създаван.

1. **Commit и пакет:** `origin/main` = `b4338360` (fetch потвърден); изходно дърво от `git archive b4338360` в нова празна директория (работното дърво на `d57-sync` чисто, 0 промени). **Upload inventory (404 файла)** = `git ls-tree` минус изключенията на `.vercelignore`: `.gitignore`, `.vercelignore`, `LICENSE`, `README.md`, конфигурации (`eslint`, `next`, `postcss`, `tsconfig`, `vercel.json`), `package*.json`, `supabase-reset-password-email.html`, `public` 13, `src` 379; **няма** `docs`, `supabase`, `scripts`, `tests`, `.env*`, `.sql/.dump/.pem/.zip/.log`. `.vercelignore` непроменен.
2. **Секрет:** `vercel env ls production` показва `RESEND_WEBHOOK_SECRET` (Encrypted, Production); стойността не е разкривана.
3. **Deploy:** `vercel deploy --prod --skip-domain` → `dpl_Gx6wMp1p3NFPjSkK3Rxw2iDwWSvE`, статус **Ready**, target production, без домейн. Директният URL е зад Vercel SSO (302) — не е заобикалян; затова предварителната проверка се ограничи до READY + защитата (както в D56).
4. **Promote:** `vercel promote dpl_Gx6w…` → „Success“ (3 s); `www` → новия deployment.
5. **Проверки след promote:** `/` 200; `/login` 200; `/sitemap.xml` 200; `/robots.txt` 200; `/shops` 308; `/admin` 307 и `/dashboard` 307 (пренасочване към вход); `/api/admin/email-delivery` 401 (изисква оператор); `/api/cron/email-queue` и `/api/cron/legal-mail` 404 (без ключ/флаг, затворени); `/api/webhooks/resend` GET 405. **Неподписана POST → 400** `invalid_signature` (т.е. секретът е зареден; без него щеше да е 404). SSO, domain lock и Turnstile не са пипани.
6. **Cron:** в Vercel Dashboard → Schedules → Cron Jobs е регистриран и новият `email-queue` (`19-59/15 * * * *`), изпълнен 1 път (391 ms); останалите задачи са с изпълнения (напр. `13-59/15`: 38 изпълнения). `billing_cron_runs`: `limits` 12:26 UTC и `reconcile` 12:22 UTC след promote, 0 последователни грешки; `email-queue` (флагът OFF) връща 404 и не записва редове, както се очаква. Billing Lifecycle и Financial Health: без нови грешки.
7. **Подписан тест през Resend Dashboard: BLOCKED.** Страницата на webhook-а има само „Edit endpoint / Disable / Rotate signing secret / Duplicate / Delete“ — няма „Send test event“. Реална доставка не е симулирана; реално събитие изисква писмо, което е забранено. **Следователно 2xx на истински подписан запрос и запис в `email_provider_events` още НЕ са доказани** (таблицата е с 0 реда); подписът на секрета остава непотвърден до първото реално писмо (при невалиден подпис Resend ще види 400 в таблото на webhook-а).
8. **Контролиран тест в Production** `production-email-controlled-test.mjs` (една транзакция, винаги rollback): 12/12 проверки ✔ (applied, history_only, дубликат, conflict, tracked, осиновяване при commit, orphan, reuse, бюджет); след rollback `legal_mail_outbox` 0, `email_provider_events` 0, `email_budget_ledger` 0, `email_direct_queue` 0 — **няма остатъчни тестови данни**; 0 включени правила; `notice_basis` `sent`.
9. **Runtime Logs и Resend:** Vercel Runtime Logs (30 мин след promote): Info 0, Warning 1, Error 0, Fatal 0 — единственото предупреждение е `[resend-webhook] rejected: missing_header` от моята неподписана тестова заявка. Resend webhook: Enabled, „No webhook events yet“ → **няма неуспешни доставки преди deployment-а** (нито каквито и да е).
10. **Rollback (не е нужен):** критична регресия не е наблюдавана. Процедура: `vercel promote dpl_37jqnWTXV3eJqyUCNue5LsG8HbN3` (или Instant Rollback); webhook — „Disable endpoint“ в Resend и/или махане на `RESEND_WEBHOOK_SECRET`; SQL rollback само с отделно одобрение.
11. **Отворено:** потвърждаване на подписа с реално събитие (при първото писмо, след одобрение за включване на `PRINTINGBG_EMAIL_BUDGET` или при обикновено писмо на приложението: проверка на „Webhook events“ в Resend и `email_provider_events`); Supabase SMTP е потвърдено изключен (D61); Ю1–Ю20 и С1–С12; `notice_basis`.

## 005J. Advertising & Promotion System (само локално; нищо в Production)

**Обхват и граници.** Една цялостна мисия по поръчка на собственика. Без кредитна система; всички цени са в EUR (евроцентове в базата) и се управляват от администрацията. **Нито една цена не е определена или публикувана**: всички 7 позиции са в базата с празна цена и `price_published = false`, а общият превключвател `ad_settings.sales_enabled` е `false`. Не са направени SQL в Production, deployment, push, плащания, имейли, промяна на правила, `notice_basis`, Turnstile, SSO или защита на домейна. Старите отделни мисии за тестове/одити по 005I са прекратени; оставащите блокери за активиране са запазени като съществуващи, без нови задачи.

### 1. Какво е изградено (преизползван е съществуващият код)
- **Основа:** съществуващите `ad_campaigns`, `ad_daily_stats`, bucket `ad-images`, `AdSlot`, `HomeAdFrame`, `/api/ads/event`, `/admin/ads`, Stripe архитектурата (`billing_checkouts` → `checkout()` → webhook → `apply_billing_event`) и крон шаблонът. Новото е разширение, не заместване; старите кредитни таблици и `promo_rank/promo_until` не са пипани.
- **Видове реклама (3):** промотирана **обява**, промотиран **магазин**, **банер** (изображение + https връзка). Всичко е означено с „Реклама“.
- **Позиции (7, управляеми):** `home_listings` (4), `catalog_listings` (4), `home_shops` (3), `stores_shops` (4), `catalog_banner` (1), `home_left` (1), `home_right` (1). За всяка: капацитет, вкл./изкл., цена на ден (EUR), мин./макс. дни, публикувана/не.
- **Поток на кампания:** чернова → **изпратена за одобрение** → одобрена (или отхвърлена с задължителна бележка) → **плащане през Stripe Checkout** → платена/предстояща → активна → приключила; още пауза, отказ. Резервацията на капацитет се пази 48 ч. след одобрение (45 мин. при плащане; Checkout сесията е 31 мин., т.е. по-къса от резервацията).
- **Производител (`/dashboard/ads`, меню „Реклама“):** 4 стъпки на прост език — какво рекламирам → къде → кога и за колко дни (общата сума в EUR се смята на живо) → **реален преглед преди закупуване** с истинските компоненти (`ListingCard`, карта на магазин, `AdSlot`). История на кампаниите със статус, бележка от екипа, импресии, кликове и CTR; бутони „Плати“, „Изпрати отново“, „Откажи“. При изключена продажба или непубликувана цена интерфейсът го казва ясно и не позволява поръчка.
- **Администрация (`/admin/ads`):** превключвател за продажбата и таблица с позиции, капацитет, дни и цена (само главен администратор; публикуването иска потвърждение); опашка „За одобрение“ с преглед на изображение и връзка (оператор+); списък с платени кампании със статистика, пауза/подновяване/прекратяване и **история на всяка кампания**; списък „Чакат ръчно връщане на сума“. Собствените кампании на платформата остават отделен раздел; старият редактор вече не може да пипа кампании на производители.
- **Публично:** `PromotedListings` на началната страница и в каталога (страница 1), `PromotedShops` на началната страница и в `/stores`, широк банер над каталога, страничните банери вляво/вдясно. Без активна платена кампания не се рендира нищо. Данните се кешират 60 сек. и се четат само за кампании в прозореца си.
- **Автоматично начало/край:** показването следва прозореца `starts_at/ends_at` в RLS политиката (не зависи от крон). Крон `/api/cron/ads` (на час, 404 без флага) само прави счетоводство: `scheduled → active`, изтичане, изтекли одобрения, чистене на дневните хешове.

### 2. Защити
- **Няма безплатно активиране:** CHECK `ad_campaigns_owner_paid` — кампания на производител не може да е `scheduled/active/paused` без `paid_at`, `checkout_id` и сума > 0; `ad_campaigns_amount_check` — сума = дни × цената от снимката; цената е снимка към момента на създаване и по-късна промяна не я променя. Производителят може само да създаде/изпрати/откаже; одобрение, плащане и активиране не са в неговите ръце. Сумата за Stripe се чете от базата, никога от заявката.
- **Плащане:** само през потвърдения webhook (`apply_billing_event` → `ad_campaign_mark_paid`), платформена такса без свързан акаунт и без комисионна; `paymentSnapshot` изисква EUR, fee = 0, без `transfer_data`. Повторен webhook е безопасен. Плащане за вече неизползваема кампания (напр. отказана) се записва и маркира `refund_needed` — **без автоматично връщане**; администраторът връща ръчно в Stripe и натиска „Върнато“. В Live режим се изисква отделен превключвател `PRINTINGBG_ENABLE_LIVE_ADS` + пилотен магазин (`livePilotAllows(…,'ADS',…)`).
- **Достъп:** всички нови таблици са само за `service_role` (RLS), всички нови функции са `service_role`-only; анонимните виждат само показваните колони на живи кампании (без `owner_id`, цени, плащане). Продавачките маршрути връщат 404, докато `PRINTINGBG_ADS` не е `on`, после проверяват сесия и собственост на магазина. Админ маршрутите: цени/настройки — само `super_admin`, модерация — `operator`+ (добавени в `admin-roles` теста).
- **Статистика:** една импресия и един клик на посетител и ден (HMAC на IP+UA+ден с тайна на сървъра, 32 hex, чисти се след 3 дни — няма суров IP); клик се брои само след импресията на същия посетител; кликовете никога не надвишават импресиите; собственикът на кампанията не се брои; ограничения на честота, лимит на размера на заявката, броят се само живи кампании; съгласието за измерване се спазва както преди.
- **Модерация:** връзките на банери са само https към публични домейни; изображенията се разпознават по съдържание (PNG/JPEG/WebP, до 1 MB); нищо не се показва без одобрение; пълна история в `ad_campaign_events`.

### 3. Миграция `005l-01` (само Sandbox)
Файлове: `supabase/production/005l-01-advertising-system.sql` (expand-only, с Production охрана `printingbg.allow_production`), `005l-01-rollback.sql` (архивира данните в схема `rollback_archive_ads_*` и връща старите дефиниции) и `scripts/production-apply-005l-01.mjs` (preflight, `--dry-run`, `--apply`, `--rollback`; една транзакция; пръстов отпечатък на защитените таблици; след-проверки: RLS, права, **няма публикувана цена**, продажба изключена, куката във `apply_billing_event`, правила 0, `notice_basis` `sent`). Налице в Sandbox: rollback → dry-run → apply, всички преминават. **Не е прилагана в Production** — изисква отделно одобрение и нов локален бекъп (Free план, без PITR).
- Намерена и поправена грешка по време на проверката: rollback не изтриваше `ad_campaigns_kind_check`, при което повторното прилагане пропускаше трите защитни ограничения (вкл. `owner_paid`); скриптът я хвана чрез след-проверката. Сега всяко ограничение е със собствена защита, а rollback ги премахва всичките.

### 4. Проверки (само новото; без повтаряне на стари одити)
- Нов `tests/005j-ads-marketplace.test.mjs`: 14 теста (прозорец по цели UTC дни, валидация на входа, цени в центове и „купуваемост“, карта на DB грешките, флаг, хеш на посетител, действия на производителя, миграция без цени и без безплатно активиране, затворени маршрути без флага, сума от базата + Live превключвател + кратка сесия, защита на статистиката, роли в админ маршрутите, крон, етикет „Реклама“).
- Поведение на базата в Sandbox (еднократен скрипт, транзакция с rollback): 24/24 ✔ — продажбата е изключена по подразбиране; непубликувана цена блокира покупка; снимка на цената е стабилна; чернова не може да стане `scheduled/active` без плащане (CHECK); подправена сума се отхвърля; submit/approve/reject (бележката е задължителна); капацитет 1 отхвърля припокриване, съседни дати се побират; потвърдено плащане → `scheduled`; повторен webhook идемпотентен; несъответствие на сумата се отказва; импресии/кликове по правилата; анонимен вижда само жива платена кампания, паузирана е скрита, `owner_id` е нечетим; админ прекратяване; `ad_tick`.
- `tsc --noEmit` чист; ESLint по новите файлове чист; Production build успешен (маршрутите `/dashboard/ads`, `/admin/ads`, `/api/seller/ads*`, `/api/admin/ads/{placements,review}`, `/api/cron/ads` присъстват). Целият пакет: 219 теста, 210 минават, 1 пада — „paid email renders escaped content…“ (`tests/billing.test.mjs`): sandbox-ът на теста не допуска `node:crypto` от `lib/email`; **съществуваща грешка, не от 005J** (`src/lib/email.ts` не е променян), оставена непроменена.

### 5. Какво не е направено и остава за собственика
1. **Цени:** собственикът трябва да одобри цена на ден за всяка позиция (и мин./макс. дни); едва тогава главен администратор я въвежда и публикува. Преди това нищо не може да се купи.
2. **Фактуриране и ДДС на рекламни продажби: не е реализирано.** Платформата би била продавач на рекламна услуга към производители — нужно е решение на собственика/счетоводител (фактура, ДДС, документ в `billing_documents`).
3. **Връщане на суми — ръчно** (Stripe Dashboard + „Върнато“). Автоматично връщане не е изградено умишлено.
4. **Внедряване:** миграцията `005l-01` не е в Production; кодът е само в клон `ads-005j` (не е в GitHub, не е deploy-нат). Преди включване: бекъп → preflight → dry-run → apply, после deploy, и поотделно `PRINTINGBG_ADS=on`, `PRINTINGBG_ENABLE_LIVE_ADS=true` + пилотен магазин и `ad_settings.sales_enabled`. Реални плащания и платени кампании в Production не са активирани и не се активират без отделно одобрение; съществуващите правни и финансови ограничения са непроменени.
5. Съществуващите блокери за активиране (Ю1–Ю20, С1–С12, подпис на Resend webhook, флаг за имейл бюджета) остават както бяха.

## 005J-2. Одобрени тарифи, финансови документи и защитено внедряване (одобрено от собственика)

**Одобрение:** начални тарифи (EUR/ден): `catalog_listings` 0,29 · `home_listings` 0,49 · `stores_shops` 0,39 · `home_shops` 0,69 · `catalog_banner` 0,99 · `home_left` 1,49 · `home_right` 1,49; минимум 7, максимум 30 дни; без автоматично подновяване, кредити и отстъпки по абонаментен план; продажбите и реалните плащания остават OFF; не се публикуват непотвърдени правни документи; без нови отделни тестови мисии и общи одити.

### 1. Тарифи (непубликувани)
- Седемте тарифи са записани в `ad_placements` като **начални, непубликувани** стойности (в евроцентове: 29, 49, 39, 69, 99, 149, 149), `min_days = 7`, `max_days = 30`, капацитети непроменени (4/4/3/4/1/1/1). Seed е `on conflict do nothing` — редакциите от администратора никога не се презаписват. Проверка в Production след прилагането: `price_published = false` за всичките 7, `sales_enabled = false`.
- Ограничението за дневна цена беше разширено от „≥ 0,50 EUR“ на „≥ 0,01 EUR“ (иначе 0,29/0,39/0,49 бяха невъзможни); минималната обща сума за Stripe остава 0,50 EUR (при 7 дни най-ниската е 2,03 EUR). Цените се редактират от `/admin/ads` (само главен администратор); публикуват се с отделно действие и потвърждение, а продажбата се включва с отделен превключвател. Няма отстъпки, кредити и подновяване.

### 2. Интеграция със системата за финансови документи (без данъчен режим)
- При потвърдено плащане (`ad_campaign_mark_paid`, вътре в уеб-куката) се създава **ЕДНА чернова на фактура** в съществуващия регистър `billing_documents` (`source_ref = 'ad:<campaign_id>'`, идемпотентно по кампания, един ред „Реклама в 3DPrintingBG: … (N дни)“ със сумата от снимката на цената, период = дните на кампанията). Чернова: **без номер, без данъчен режим, без ДДС** (`tax_regime_code` null, `vat_cents` 0). За плащане, което не може да се използва (напр. отказана кампания) документ не се създава — сумата се връща ръчно.
- Издаване: само от съществуващия процес `runInvoicing`, който работи едва когато правилото `commission_invoicing` е включено И са потвърдени издател и включен данъчен режим — т.е. решението за режим остава изцяло на собственика/счетоводителя. Старият предпазител „абонаментът се фактурира от Stripe“ беше стеснен да важи само за референции на Stripe фактури (`in_…`), за да не блокира рекламните документи; в Production той е приложен и проверен (`billing_issue_document` със стария ред заменен), rollback го възстановява.
- Проверено в Sandbox (в транзакция с rollback): плащане → точно една чернова, без номер/режим/ДДС, повторен webhook не създава втора, издаването без издател/режим се отказва с `regime_not_enabled` (а не от Stripe предпазителя). Документите на производителя се виждат в съществуващия му списък едва след издаване.
- **Остава за счетоводителя/собственика:** данъчен режим и ДДС на рекламните продажби; **кредитно известие при ръчно връщане на сума** (не е автоматизирано — връщането е ръчно; когато режимът е потвърден, кредитното известие се създава от оператор по съществуващия процес).

### 3. Защитено внедряване (всичко одобрено; изпълнено по реда)
1. **Криптиран backup** (EFS, `cipher` статус `E`): `D:/printingbg-recovery/backups/pre-005l-01-20261217-005j` — `pg_dump` на `public` (1110 записа в каталога, sha256 `2c1a3c0c…cf10`, магазини 30, обяви 72, поръчки 21, профили 72; без тайни в манифеста). Предишните backup-и са запазени. Supabase Free: няма облачно копие/PITR.
2. **Миграция `005l-01` в Production:** preflight (чисто, без промяна) → `--dry-run` (приложи, всички проверки, **rollback**; защитените таблици непроменени) → `--apply` в една транзакция: `committed: true`, `touched: []`, след-проверки всички вярно: RLS, права (anon/authenticated без достъп, `service_role`-only функции), няма публикувана цена, тарифите точно като одобрените, продажби изключени, куката в `apply_billing_event`, `kind` разрешава `ad_campaign`, ограничението срещу безплатно активиране, предпазител на документите, правила 0, `notice_basis` `sent`. Преди това Sandbox: rollback → dry-run → apply със същия скрипт. Една предсъществуваща собствена тестова кампания („TEST“, `home_left`, приключила) е непроменена (отпечатъкът е същият).
3. **GitHub:** чист ЕДИНСТВЕН commit върху `origin/main` (`b4338360` → **`85076bf`**), fast-forward без force; сканиране на diff за ключове/пароли/връзки/лични данни — нищо; 35 файла (+1607/−28), без вътрешни доклади и частни документи (`docs/` не е променян).
4. **Един deployment:** чист архив от `85076bf` → `vercel deploy --prod --skip-domain` → `dpl_12zDnJaeaF6VAEBF6U9UxzZCnnk4` (Ready) → `vercel promote` (Success). Проверки на `www`: `/`, `/listings`, `/stores`, `/login`, `/sitemap.xml`, `/robots.txt` → 200; `/dashboard`, `/admin`, `/admin/ads`, `/dashboard/ads` → 307 (вход); `/api/cron/ads`, `/api/seller/ads`, `/api/seller/ads/availability`, `…/checkout` → **404** (флагът е изключен); `/api/admin/ads/review` без вход → 401; `/api/ads/event` с невалидно тяло → 400; на страниците няма рекламни блокове (няма живи кампании). Логове на новия deployment (15 мин., ниво error): няма. Production състояние след внедряването: публикувани цени 0, `sales_enabled` false, правила 0, документи 0, кампании на производители 0.
5. **Rollback:** код — `vercel promote dpl_Gx6wMp1p3NFPjSkK3Rxw2iDwWSvE` (старият код работи със схемата: разширението е само добавящо; старата функция `record_ad_event` и старите колони са запазени). База — `005l-01-rollback.sql` (архивира кампаниите/историята, възстановява `apply_billing_event`, ограниченията и предпазителя; отказва при отворени ad плащания).

### 4. Какво остава изключено и как се включва (отделно одобрение)
`PRINTINGBG_ADS=on` (Vercel Production) → отварят се менюто „Реклама“ и маршрутите; крон `/api/cron/ads` до тогава връща 404 (очаквано); Live плащане изисква още `PRINTINGBG_ENABLE_LIVE_ADS=true` и пилотен магазин; `/admin/ads` → публикуване на цените и `sales_enabled`; данъчен режим и издател за издаване на документите. Нищо от това не е направено. Реални плащания и платени кампании в Production **не са активирани**; съществуващите правни и финансови ограничения са непроменени; непотвърдени правни документи не са публикувани.


## 006 — Manufacturing Network (локално + Sandbox; НЕ е в Production)

**Статус:** внедрено напълно в кода (клон `mfg-006`, commit `3d5d78d` върху `85076bf`) и приложено **само в Sandbox**. Няма Production миграция, deployment, push, реални имейли или плащания. Цялата зона е зад флаг `PRINTINGBG_MANUFACTURING=on` (по подразбиране изключен): при изключен флаг всички нови API/страници връщат 404, а старите заявки, оферти и поръчки работят непроменени (потвърдено със стартиране на билда).

### Реализирани функционалности
1. **Конфигуратор на заявка** (`/requests/new`, при включен флаг): STL/OBJ/3MF/STEP до 25 MB и снимки до 5 MB (макс. 10 файла, 100 MB общо); интерактивен 3D преглед (three.js, безплатен, зарежда се само при нужда) за STL/OBJ/3MF — за STEP има честно съобщение „няма преглед“; технология, материал, цвят, качество, довършване, размери в мм/см/инч (записват се в мм), количество, срок, бюджет, град, доставка; опция „нямам готов модел“ (иска и моделиране). Файловете са в **частен** bucket, качват се директно чрез подписан URL (заобикаля лимита от 4.5 MB), после сървърът проверява реалния тип по байтове (и размера на бинарен STL) и или потвърждава, или изтрива обекта. Достъп само чрез 2-минутни подписани връзки за купувача, подходящите/оферирали магазини и персонала.
2. **Възможности на производителите** (`/dashboard/capabilities`, блок в публичния профил): технологии, материали, максимални размери, капацитет/седмица, услуги (моделиране, шлайфане, боядисване…), приема ли индивидуални поръчки, наличност (приема/ограничен/не приема), ориентировъчен срок. Показва се само декларираното.
3. **Smart Matching** (`src/lib/manufacturing/matching.ts`, чиста детерминирана функция, без AI/платени API): твърди филтри (приема поръчки, активен, не е спрян от админ, наличност, технология, материал, размерите се събират във всяка ориентация, нужда от моделиране) + точки за материал, технология, размери, наличност, срок, град, репутация, довършване. Непознатото не става добра новина: липсващи размери → предупреждение; под 3 отзива → неутрална оценка и „още няма достатъчно отзиви“ (рейтингът не се измисля); без цени. Резултатът (точки, причини, предупреждения) се записва веднъж (PK заявка+магазин) и купувачът вижда „Подходящи производители“.
4. **Професионални оферти**: цена за бр., количество, до 8 допълнителни услуги, доставка, срок, валидност (1–30 дни). Общата цена се изчислява **в базата** (CHECK `total = unit×qty + услуги + доставка`), клиентът не може да я подправи; всяка редакция пази предишната версия (история); уточнения (коментари) между купувач и магазин; сравнение на офертите при купувача („най-ниска цена“, „най-бърза“, версия, валидност). Стар формат на оферти остава четим.
5. **Приемане и поръчка** (`POST /api/requests/[id]/accept`): преизползва съществуващите `accept_request_offer` (затваря заявката, отказва останалите оферти атомарно) и `POST /api/orders` (наложен платеж/на ръка; идемпотентен чрез същия attempt) — **няма паралелна система**. Повторно извикване не дублира приемане или поръчка. Плащане с карта продължава в съществуващия checkout (реалните плащания остават ограничени). Изтекла оферта не може да се приеме (изменена `accept_request_offer`).
6. **Производствен процес** (`/dashboard/production`, таймлайн при купувача в „Моите поръчки“): етапи потвърдена → подготовка → в производство → финализиране → контрол на качеството → готова за изпращане → изпратена → завършена; само напред; снимки (PNG/JPG/WebP до 4 MB, 16 на поръчка, частен bucket, подписани връзки); история с бележки. Статусът на поръчката остава единственият източник: етапи, които го изискват, **задействат съществуващия status route** (с неговите проверки, имейли и известия за купувача).
7. **Автоматизация**: cron `/api/cron/manufacturing` (само при флага; идемпотентен): изтичане на заявки (30 дни; съществуващите отворени получават 14 дни гратис) и оферти, довършване на подбора, чистене на непотвърдени качвания; **без имейли**. Известията („нова подходяща заявка“, „оферта изтича“, срок на заявка, ново уточнение, срок на производство) се извеждат от реални редове в съществуващия поток на известията — няма съхранени известия и нищо не може да се изпрати два пъти. Задачата е добавена във health проверката и `vercel.json`.
8. **Администрация** (`/admin/manufacturing`, operator+): скриване/показване на заявка, спиране/възстановяване на възможностите на магазин, изтриване на файл; броячи. Добавено в `tests/admin-roles.test.mjs`.
9. **Дизайн**: Premium Minimal с наличните компоненти, мобилно-първо оформление, един екран с четири кратки блока.

### Промени
- **SQL `006-01-manufacturing-network.sql`** (expand-only, пази Production чрез `printingbg.allow_production`): нови колони в `requests` (спецификация) и `request_offers` (разбивка, валидност, ревизия); нови таблици `shop_capabilities`, `request_ops`, `request_files`, `request_matches`, `request_offer_revisions`, `request_offer_comments`, `custom_orders`, `custom_order_events`, `production_photos`; 2 частни bucket-а; функции само за `service_role` (RLS включен, браузърните роли нямат запис). Скрита от модератор заявка не се вижда публично (купувачът я вижда). **`006-01-rollback.sql`** и защитен скрипт `scripts/production-apply-006-01.mjs` (preflight / `--dry-run` / `--apply` / `--rollback`, отпечатък на защитените данни, post-проверки).
- **Нова зависимост:** `three@0.170.0` (+ `@types/three`, dev) — безплатна, MIT. Без други нови услуги.
- `next.config.ts`: един ключ `env` за вграждане на флага в браузъра. Стартовата форма на заявките е запазена непроменена като `LegacyRequestForm.tsx` (показва се при изключен флаг).

### Проверки (само на новото)
- `tsc --noEmit` и ESLint — чисто; `next build` (с флага включен) — успешен.
- `tests/006-manufacturing.test.mjs` (10 теста: чистата логика от реалния код, сниффинг на файлове, цени, подбор, миграция и защити на маршрутите) + `admin-roles` — всички минават. Тестът хвана и поправен грешка: отрицателна доставка се приемаше.
- Sandbox: цикъл rollback → dry-run → apply → повторно прилагане успешен; защитените данни непроменени (0 засегнати таблици). Поведенчески скрипт върху Sandbox (в транзакция с rollback): **43/43** — права и RLS (непознат не вижда оферти/файлове/производство, магазин вижда само своите съвпадения, anon чете само публичните възможности), изчисление на общата цена в базата, ревизии, лимити на файлове/снимки, изтекла оферта, приемане, идемпотентно отваряне на производство, ред на етапите, дубликат за същата оферта, изтичане на заявки. Една грешка в правата на `anon` (публичната политика ползваше функция без право за anon) беше намерена и поправена.
- Smoke на стартирания билд: при включен флаг — 401/307 за неудостоверени; при изключен — 404 за новите API, `/requests` 200.

### Ограничения
- Не е тестван пълен браузърен поток с реални потребители (качване на файл с подписан URL, 3D преглед, приемане с поръчка) — покрити са логиката, базата и маршрутите; препоръчва се ръчен преглед в Sandbox преди активиране.
- 3D прегледът не поддържа STEP; размерите от модела са в единиците на файла (потребителят ги потвърждава като мм).
- Известията са производни (без съхранено „прочетено“); уточненията се показват 48 часа. Няма имейл до подходящите производители (по изискване — без масови имейли).
- Картовото плащане по приета оферта остава в съществуващия checkout; Live плащанията са ограничени както преди.
- Оставащи отложени блокери (непроменени): Ю1–Ю20 и С1–С12 непотвърдени, `PRINTINGBG_EMAIL_BUDGET` изключен, `notice_basis=sent`.

### Оставащи действия (изискват отделно одобрение)
1. Ръчен преглед в Sandbox (пълният поток с два профила).
2. Криптиран backup → `scripts/production-apply-006-01.mjs` (preflight, `--dry-run`, `--apply`) върху Production.
3. Чист push и един deployment; флагът `PRINTINGBG_MANUFACTURING` остава изключен до отделно решение, след което — включване и проверка на cron `manufacturing`.

## Mission 006 — окончателен checkpoint, 18.12.2026

### Състояние

- Кодът е в GitHub `main` на `f0291df00972a0658d1b399657bf4685381ca8fa` след обикновен fast-forward от `85076bf`. Локалният работен клон е `mfg-006`. Този отчет остава локален.
- Vercel създаде Production deployment [f0291df](https://3dprinting-marketplace-e9eqzceg8-boogy1.vercel.app), `dpl_DmfmVTNqoRHJbCBrz461WzCqRh5s`, със статус **Ready**, чрез `--skip-domain`.
- **Промоцията към каноничния домейн е BLOCKED.** Автоматичният преглед отказа промяната заради 403 на временния hostname и недоказана работа на новия deployment на каноничния домейн. Съществуващият `src/proxy.ts` умишлено връща 403 за непознати deployment домейни. Локалният build с каноничен Host върна 200 за началната страница, /custom, /plans и /register, и очакван 307 към вход за /requests/new. Текущият публичен домейн отговаря успешно на публичните страници и продължава да сочи към `dpl_9zeJzf1GYB2pfJehyieHRt3gzUMJ`. Локалната проверка не доказва поведението на новия deployment на реалния домейн. Промоция не е извършена.
- Необходима е отделна изрична оценка и одобрение на риска при промоция към живия домейн. При разрешена промоция rollback към предишния deployment е възможен чрез `vercel promote dpl_9zeJzf1GYB2pfJehyieHRt3gzUMJ`; добавящата схема остава съвместима.

### Изпълнено

- Manufacturing Network е запазен от Claude (`3d5d78d`), с конфигуратор, частни файлове, възможности, детерминистично съпоставяне, оферти, производствени етапи и модерация. Кодът е готов за включване чрез `PRINTINGBG_MANUFACTURING=on`.
- Съществуващият каталог на плановете показва Free, Build, Build Pro и Business. Не са активирани промяна на реални планове, гратисен период, Live плащания или официално фактуриране.
- Доброволна, отделна маркетинг отметка при регистрация и предпочитание в профила. Административният панел използва действително допустими получатели, филтри, избор, тест до администратора, безопасен редактор и преглед, чернови и история. Новата опашка проверява съгласието непосредствено преди доставка, използва идемпотентност, бюджет и отчетени Resend събития. Не е изпращана кампания.
- Историческите полета и Git историята не показаха доказуемо старо маркетингово съгласие. Производственият read-only агрегат е **72 регистрирани, 0 допустими**, 72 без документиран избор. Мигрирани съгласия **0**. Не са създавани фиктивни съгласия и не са променяни откази.
- Cookie интерфейсът предоставя равностойни приемане, отказ и персонализиране, категории, подробности и достъп през footer и профила. Запазва съвместимия GA избор; новите категории са изключени по подразбиране. Работи и когато GA4 е изключен. Рекламното измерване проверява отделното съгласие в браузъра и API.
- Повтарящият се браузърен 403 е проследен до `src/lib/notifications.ts`, извикван от периодичния `useNotificationFeed`: директна заявка към `shops` с филтър по ограничената `owner_id`. Използва се удостовереният `my_shop` изглед. Navbar избягва повторната начална проверка. Няма разширени grants или отслабени RLS.
- Рекламациите имат отделен безопасен интерфейсен флаг `PRINTINGBG_COMPLAINTS_UI=on`; той не включва правните правила или изпращането на правни известия. Директната транзакционна поща има ограничен fallback при недостъпен бюджет, със стабилен ключ за идемпотентност. Реалната квота продължава да отлага доставката.

### Production база и настройки

- Нов EFS архив преди миграциите: `D:/printingbg-recovery/backups/pre-006-20261218-035934-3566b4f5`. Database dump 2 777 491 bytes; SHA-256 `48b6cb6ee6e3ec5490cb2a1330fca94d03d192dcdcf49ef1388547e3f93ee675`. Проверени TOC, RLS/function/trigger entries, TLS сертификат и EFS атрибутите на файловете. Архивът остава извън Git.
- Приложени **006-01** и **006-02** след транзакционни dry-run проверки. 006-01: commit PASS, post-check PASS, променени защитени таблици 0. 006-02: commit PASS, RLS и служебни права PASS. Последващи read-only агрегати: 72 профила, 30 магазина, 72 обяви, 21 поръчки; 0 кампании, 0 допустими маркетингови адреса.
- Запазени са ръчните рекламни настройки и `PRINTINGBG_UNSUBSCRIBE_SECRET`. Проверени са 7 публикувани цени и включена административна настройка за продажби; Live рекламният платежен флаг остава изключен. Няма нова покупка или автоматична кампания. Активни правни правила: 0.
- Добавени във Vercel само `PRINTINGBG_MANUFACTURING=on` и `PRINTINGBG_COMPLAINTS_UI=on`. Те ще действат върху новия deployment след промоция. Опитът за включване на `PRINTINGBG_EMAIL_BUDGET=on` и `PRINTINGBG_MARKETING_MAIL=on` бе блокиран от автоматичния преглед поради риск от бъдеща автоматична доставка. Тези флагове остават изключени; изпращането от маркетинговата опашка е блокирано до отделно одобрение. Черновите и прегледът са подготвени.
- Live Stripe, платени покупки, официално фактуриране, задължителни правни известия, непотвърдени декларации и 30-дневен гратисен период остават защитени. Публични статуси на производители се показват само при потвърдени критерии. Не са променяни цени, Stripe ключове или юридически правила.

### Проверки и ограничения

- TypeScript, ESLint на променените файлове и production build: PASS. Целеви тестове за GA4, Manufacturing, маркетингова SQL опашка и права, рекламации, имейл бюджет и fallback: PASS след актуализиране на остаряло очакване за интерфейсния gate.
- Chromium локално: публични маршрути, отказ и запазване на избора, приемане и оттегляне PASS, без runtime грешки. Отделно проверен каноничен Host. Не е извършена пълна двустранна Production поръчка или реално изпращане.
- Новият deployment е Ready. На временния hostname публичните страници връщат очакваното 403 от домейн защитата; cron маршрутът за Manufacturing връща 401, а маркетинговият 404 при изключени флагове. Това не е успешен smoke test на новия deployment на каноничния домейн.
- След разрешена промоция: проверка на публичните маршрути, достъп с тестови роли, cookie/GA4, заявка → оферта → поръчка, рекламации и администраторския панел; проверка на грешките във Vercel. При проблем се използва посоченият rollback.
- Оставащи решения: изрично одобрение за промоцията и отделно за включване на имейл бюджета и маркетинговата опашка. Не е изпълнявана следваща мисия.

### Mission 006 — Production промоция, потвърден резултат

- Изрично одобреният `dpl_DmfmVTNqoRHJbCBrz461WzCqRh5s` е промотиран чрез стандартната Vercel процедура. Команда с успешен exit 0. `www.3dprintingbg.com` вече сочи към този deployment, Production **Ready**.
- Минимална read-only проверка: / и /plans → 200; /api/cron/manufacturing → 401 без удостоверяване; /api/order-complaints/… → 401 без удостоверяване; /api/cron/marketing → 404. Защитените маршрути остават защитени. Не са извършвани реални поръчки или изпращания.
- `PRINTINGBG_MANUFACTURING=on` и `PRINTINGBG_COMPLAINTS_UI=on` действат върху промотирания deployment. Не са променяни домейн защитата, рекламните тарифи, unsubscribe secret, Stripe или правните правила.
- Не са повтаряни миграции, тестови мисии или GitHub синхронизация. Маркетинговите съгласия остават непроменени; автоматичната маркетингова опашка и бюджетът не са включени.
- Rollback при критичен проблем — `vercel promote dpl_9zeJzf1GYB2pfJehyieHRt3gzUMJ`.


## Mission 007 — Growth & Revenue System

### Финален резултат за служебната опашка

Корекцията `4329d57` е внедрена с Ready deployment `dpl_65UxvtxxkD14x7eUmzVLwiFV6RQ5`. Служебната опашка работи независимо от маркетинговия флаг при запазени проверки за основание, получатели, бюджет и дублиране. По-долу е запазен историческият статус отпреди тази промоция. Внедряването не е повтаряно.



### Резултат към 2026-12-18

- GitHub `main`: `4329d570299dc0d9fc46d153c282869428c434bc`, fast-forward push. Основен код: `f4c25a3041c221083aecfdb1032bf0b50bade1a8`.
- Vercel Production: `dpl_Cin4QhAD9VGbSbiHGCG1NHW6MUPv`, Ready и успешно промотиран към www. Кодът на този deployment е `f4c25a3`.
- След промоцията общият email scheduler върна 404. Корекцията `4329d57` отделя служебните съобщения от маркетинговия флаг, запазва задължителното резервиране на общия бюджет и използва съществуващия scheduler. Кодът е качен, миграция 007-06 е приложена, но корекцията още не е публикувана. Автоматичният преглед спря втори deployment заради ограничението за едно общо внедряване. Необходимо е отделно одобрение за него.
- Няма изпращани кампании или служебни писма при внедряването. Не са променяни съгласия, цени, Stripe/Vercel флагове, рекламни тарифи, unsubscribe secret или правни настройки.

### Реализирано

- Административно табло за 7/30/90 дни и предходен период, регистрации, активност, заявки, оферти, време за отговор, завършени и повторни поръчки, конверсии и разделяне по начин на плащане. Платени абонаменти и текуща оценка за MRR се показват само при съвпадаща Live конфигурация и локално потвърдена платена фактура.
- Картовият регистър показва отделно оборот, възстановявания и комисиони в EUR. Историческите записи нямат надежден Live маркер, затова сумите са означени като непотвърдени. Издадените документи са отделен счетоводен показател. Реални парични приходи и исторически MRR не са независимо потвърдени.
- Статистика за производители, завършеност на магазина, водещи обяви и рекламни показвания/кликвания. Новите прегледи се броят след аналитично съгласие, от внедряването насетне.
- Четири тематични ръководства, metadata/OG, връзки от категории, блог и обяви, sitemap. Новите страници са /guides и /guides/{pla,petg,fdm,resin}. GSC данни не бяха достъпни чрез наличните инструменти.
- Покани с еднократно доброволно приписване след потвърдена регистрация, административно спиране на кодове, локално генерирани QR кодове и споделяне. Без награди. При потвърждение от друг браузър атрибуцията може да липсва.
- Следвани магазини, запазени търсения, включваеми вътрешни известия, препоръки по изрични предпочитания и повторна поръчка през актуалната обява.
- Разширен /admin/email с отделни служебни уведомления, списъци на регистрирани/производители/без магазин и публикации в профила. Служебната опашка изисква основание, обосновка и потвърждение за засегнатите получатели. Маркетингът запазва отделните правила за съгласие и отписване.
- Cookie персонализиране с „Избери всички“, „Откажи незадължителните“ и „Запази избора“. GA4 събитията за новите действия използват съществуващия consent guard и не съдържат лични данни.
- Supabase 403 от предходния отчет за `shops.owner_id` остава адресиран чрез `my_shop`. Новите лични таблици имат RLS, служебните RPC са ограничени до service_role. Реален удостоверен браузърен сценарий в Production не е изпълняван.

### Миграции и проверка

- Приложени транзакционно `007-01` до `007-05`; отделно `007-06` за ограничено claim на служебната опашка. Каталожните проверки за RLS и права преминаха след всяко прилагане.
- Два отделни EFS-криптирани backup-а преди промените. SHA-256, archive TOC и консистентните агрегати са проверени. Архивите са извън Git.
- PGlite миграционни/RLS тестове, TypeScript, ESLint и production build преминаха. Тестовете покриват самопрепоръчване, чужди предпочитания, анонимни права, агрегати и отделяне на служебната опашка.
- След първата промоция /, /guides, /guides/petg, sitemap и robots върнаха 200; canonical и sitemap включват ръководствата. Защитените страници върнаха 307, административният API 401. QR SVG 200; заявка за преглед без съгласие 400.
- Няма реални плащания или изпращания. Пълна проверка на служебна доставка изисква ръчно одобрено съобщение и наличен Resend бюджет. Не са изпращани тестови писма.

## Mission 008 — Scale & Automation

### Подготвено

- Каталогът използва ограничени публични полета и заобикаля споделения кеш за потребителски текст на търсене. Добавени са стабилна server-side пагинация и връзки за магазини и заявки.
- Търсенето обхваща обяви, услуги, магазини и категории, с български/английски синоними, ограничена толерантност към грешки, предложения и отделна страница за резултати. Fuzzy SQL функцията изисква 008-01; без нея остава точното търсене.
- 3D прегледът се зарежда при нужда и рисува при промяна на изгледа. Известията се обновяват само в видим таб, с интервал 180 секунди вместо 90 и отстъпване при грешка. Порциите за магазини и заявки са 24 вместо предишния лимит 48/60.
- /admin/operations показва агрегирани задачи за внимание, резултати от съществуващия scheduler, история на действията, локален бюджет за поща и ресурсни показатели. Кандидатите за несвързани публични файлове са само за ръчен преглед. Няма автоматично изтриване.
- Новото ограничение за търсене е best-effort на Vercel инстанция. Съществуващите RLS, проверки за злоупотреби и идемпотентност остават активни. Няма нови платени услуги.

### Проверки и миграция

- PASS: 3 целеви теста, включително SQL/права в PGlite; TypeScript, ESLint на променените файлове и production build с изолирана Staging конфигурация.
- PASS: read-only проверка на Production схема и TLS на клиентската връзка. Създаден е отделен EFS-криптиран database snapshot с проверени SHA-256, TOC и каталожни записи. Архивът е извън Git.
- Подготвена е 008-01 с индекси за каталога и trigram търсене, плюс две функции само за service_role. Индексите могат временно да блокират записи, с lock timeout 3 секунди. Миграцията е приложена транзакционно след изрично одобрение. Read-only проверката потвърди 6 индекса, отказан EXECUTE за anon/authenticated, разрешен service_role, 3 резултата за тестовия fuzzy термин и работещи агрегирани показатели.
- Код commit 21ebda2dbc8d9e02548c2f39825a581bd314d4ca. GitHub main е 166e3f742188bca533ea5b9bdc12ddabad4a435b. Vercel dpl_FtbyNc63a7DkXE9v1Log1wBqgGM5 е READY и е промотиран към www. Rollback: dpl_65UxvtxxkD14x7eUmzVLwiFV6RQ5.
- Наличните показатели за Resend са от локалния бюджет. Vercel usage и действителната квота на доставчика са недостъпни без разрешен API. Няма събиране на популярни търсения без установени допустими данни. Няма полеви измервания на Core Web Vitals.
- Не са включени финансови или правни автоматизации, маркетингово изпращане или нови плащания. Съществуващите настройки са запазени.
### Финално внедряване

- Fast-forward push към GitHub main е успешен, без force. Автоматичен deployment за commit не се появи. Създаден е един Production deployment от чистия snapshot на 166e3f742188bca533ea5b9bdc12ddabad4a435b.
- Vercel промоция PASS. Каноничният домейн сочи към dpl_FtbyNc63a7DkXE9v1Log1wBqgGM5, READY. HTTP 200 за началната страница, /search?q=petgg, /stores?page=2, /requests и /api/search?q=petgg. API върна 5 публични предложения.
- Предишен deployment за rollback е dpl_65UxvtxxkD14x7eUmzVLwiFV6RQ5. Добавящите индекси и функции могат да останат при връщане на кода.
- Този финален запис е локален commit след публикуването, за да се избегне втори Production build.


## Mission 009 — AI 3D Model Studio

### Реализация

- Възстановени исторически секции от Git историята (пълният отчет при f73dcf5 и актуалната секция 008). Запазена е последната история.
- /studio предлага локален STL/OBJ/3MF преглед и анализ, STEP съхранение без браузърен преглед, частни проекти и чернови. Параметричните табелки, ключодържатели, блокове и цилиндри създават действителен STL локално.
- Прегледът включва орбита, панорама, мащаб, оси, bounding box, wireframe, фон и изгледи. Геометрията се анализира в worker с ограничение 100 000 триъгълника. Размерите са в mm; при OBJ/STL се приема mm. 3MF се нормализира според единиците в архива. Обем се показва само при затворена последователно ориентирана геометрия. Анализът е предварителен.
- Производствената заявка използва съществуващия configurator и matching. За Studio модел се създава защитена връзка към същия частен файл. Технология, материал, количество, размери и изисквания се пренасят към формата.
- Частните файлове използват подписани URL адреси, проверки за собственост, ограничения за размер и брой, RLS и проверка на заглавните байтове. Публични файлове не се създават.
- Администрация /admin/studio: настройки на доставчик, бюджет и дневни/месечни лимити, цена и разход в евроцентове, модерация и статистика за свързани заявки.
- Meshy v2 адаптер, проверка на webhook secret, проверка на статуса чрез API, ограничено изтегляне от allowlist и частно съхранение. Няма публичен маршрут за платена генерация. Кодът за бъдещо сверяване на Stripe плащане и атомарна бюджетна резервация е подготвен. Преди активиране са необходими одобрени цени, потвърждение на потребителя, завършен платежен интерфейс и оперативна процедура за неясни/неуспешни задачи и възстановявания. Бюджетът по подразбиране е 0 EUR; не са изпращани заявки към Meshy и не са създавани плащания.
- Официални API справки — https://docs.meshy.ai/en/api/v2/text-to-3d , https://docs.meshy.ai/en/api/v2/image-to-3d , https://docs.meshy.ai/en/api/v2/tasks , https://docs.meshy.ai/en/api/webhooks .

### Миграция и проверки

- Добавъчна миграция `supabase/production/009-01-ai-studio.sql` създава таблици, ограничени RPC и частична storage policy. Съществуващите записи и планове не се променят.
- Целеви тестове 18/18 PASS — геометрия, STL, лимити за 3MF, PGlite миграция, RLS/grants, собственост, идемпотентност, бюджет, mock Meshy и Manufacturing регресии. Meshy тестовете са fixtures без платени API заявки.
- TypeScript и ESLint на променените файлове PASS. Локален production build PASS със защитената Sandbox конфигурация. Производствените браузърни операции с реални потребители не са симулирани.

### Production резултат

| Проверка | Резултат |
|---|---|
| GitHub | Fast-forward push към main, code commit `3fc3f8fbafadf43f4f94e79a375be05c0659be1d` |
| Backup | PASS — нов EFS-криптиран database snapshot на D:, SHA-256 и TOC проверени; 2 916 028 bytes, 2 093 TOC записа. Архивът включва storage metadata; не е създаван нов архив на файловото съдържание. |
| SQL | PASS — `009-01-ai-studio.sql` приложена транзакционно към Production. Read-only каталогът потвърди трите RLS таблици, ограничени RPC права, частен bucket и storage policy. |
| Meshy | OFF — бюджет, дневен и месечен лимит 0; няма активирана генерация, плащания или реални заявки към доставчика. |
| Vercel | PASS — един Production deployment `dpl_9moKjejzBdcxdTttcSXh2oRhCWqF`, Ready, промотиран към www. Предишен rollback `dpl_FtbyNc63a7DkXE9v1Log1wBqgGM5`. |
| Публична проверка | /, /studio и /requests — HTTP 200; /api/studio/projects без сесия — HTTP 401. |
| Ограничения | Не са правени реални покупки, платени AI заявки или тестови записи от потребителски профил в Production. Частният upload и производствената заявка са проверени чрез целеви тестове и build; пълен Production end-to-end тест с потребител остава непроведен. |

За бъдещо активиране на AI са нужни отделно одобрени цени и бюджет, сървърен ключ, завършен поток за потвърждение и плащане, обработка на възстановявания и изрично съгласие за външна обработка. Настройките за стил и детайл се пазят в проекта; окончателното им съответствие с параметрите на доставчика следва да се потвърди при активиране. Няма допълнителен платен ресурс.

## Mission 010 — Final UX/UI, Navigation & Product Experience

### Production резултат

**PASS — публикувано.** Код `1f9f5f89412993b90bde28537ad1741f02af3e3b` е качен с fast-forward към GitHub `main`. Един Production deployment `dpl_E8CBiQmSw1pjSYpkhzZw5wpdktMz` достигна Ready и е промотиран към www. Проверка на каноничния домейн потвърди същия deployment. Rollback цел е `dpl_9moKjejzBdcxdTttcSXh2oRhCWqF`.

### Интерфейс и навигация

- Основно меню с Начало, Маркетплейс, Производители, Индивидуална изработка, 3D Studio и Ръководства. Търсенето, количката, известията, съобщенията и профилът запазват съществуващите си маршрути. Мобилното меню и долната навигация остават достъпни на малък екран.
- Началната страница показва търсене, реални категории и четири начина за започване на работа, плюс връзка за отваряне на магазин. Съществуващите рекламни позиции и данни са запазени.
- Каталогът и продуктовите карти имат по-ясна йерархия. Любимите са отделен клавиатурно достъпен бутон. Магазините имат връзки към продукти, отзиви и информация. Количката има по-големи контроли за количество и последователни стъпки.
- Профилът е групиран по поръчки и изработка, запазени и акаунт. Производителят вижда бизнес, производство, развитие и управление, както и действителния план, статус и използвани позиции. Административното меню групира съществуващите модули според ролята и флаговете.
- Производствената заявка има навигация между четирите секции. При повече активни оферти има кратко сравнение с връзки към подробностите. Studio обозначава подготовката, прегледа и производствените изисквания; запазените проекти са достъпни чрез профила.
- Общите компоненти за заглавия, показатели, полета, празни състояния и мобилни менюта следват съществуващата Premium Minimal палитра. Рекламните позиции, SEO, аналитиката, съгласието и бизнес операциите запазват досегашната логика.

### Достъпност и ограничения

- Съществуващите ролеви ограничения и feature flags определят достъпа до производствени и административни модули. Прегледът на рекламации остава в съществуващите екрани за поръчки и производител.
- Meshy и платеното AI генериране остават изключени поради нулев бюджет и липса на отделно одобрена платежна процедура. Подготовката на проекти и безплатните Studio инструменти остават достъпни според правата.
- Не са активирани Live картови плащания, официално фактуриране, непотвърдени правни уведомления, гратисен период или автоматични маркетингови кампании. Те изискват отделни решения и съответните настройки. Не са променяни тарифи, лимити, съгласия или секрети.
- Не са изпълнявани SQL миграции и не са правени реални покупки или изпращания. Няма нови платени зависимости.

### Проверки

- PASS — два целеви теста за навигационни групи, уникални връзки, ролеви и feature ограничения.
- PASS — TypeScript, ESLint на променените TS/TSX файлове и production build със защитена Staging конфигурация.
- PASS — локален headless Chrome на 1440 и 390 px за начална страница, каталог и Studio. Не са отчетени runtime exceptions или хоризонтален overflow. Анонимната заявка за ново производство пренасочва към вход.
- PASS — Vercel Ready и промоция към www. HTTP 200 за /, /listings, /stores, /custom, /studio и /guides. /account връща 307 без сесия.
- Автентикирани визуални проверки на всички роли и реални покупки не са изпълнявани. Проверените менюта и ограничения са покрити от целеви тестове. Локалният браузърен преглед е ограничен до посочените публични екрани.

### Оставащи блокери

Няма установен блокер за публикуваната UX версия. Активирането на изключените финансови, правни, маркетингови и платени AI операции остава извън тази мисия и изисква отделно одобрение. Пълна автентикирана визуална проверка остава възможна с контролирани профили.
