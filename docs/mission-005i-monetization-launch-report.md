# Mission 005I — Monetization Launch (единен отчет)

**АКТУАЛЕН СТАТУС — Mission 008:** Production миграция 008-01 е приложена с изрично одобрение и проверена. Кодът е готов за публикуване. Предходният release 007 е dpl_65UxvtxxkD14x7eUmzVLwiFV6RQ5. Виж секция 008.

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
- Код commit 21ebda2dbc8d9e02548c2f39825a581bd314d4ca. Production deployment и GitHub push предстоят.
- Наличните показатели за Resend са от локалния бюджет. Vercel usage и действителната квота на доставчика са недостъпни без разрешен API. Няма събиране на популярни търсения без установени допустими данни. Няма полеви измервания на Core Web Vitals.
- Не са включени финансови или правни автоматизации, маркетингово изпращане или нови плащания. Съществуващите настройки са запазени.