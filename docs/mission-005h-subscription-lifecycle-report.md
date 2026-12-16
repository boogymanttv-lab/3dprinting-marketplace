# Mission 005H — Subscription Lifecycle & Monetization Readiness

Статус: **в процес**. Имплементацията е направена локално. Реалният E2E е започнат и още не е завършен: липсва webhook relay (Stripe CLI, чака одобрение за изтегляне). Production не е пипан.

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
| `node --test tests/*.test.mjs` | 97 / 97 минават (вкл. новия PGlite тест за 005H и обновения `billing.test.mjs`) |
| PGlite 005H (Production-faithful baseline 004c-01…005h-01) | минава: покупка, дубликат, късно събитие, грешна връзка, неплатен и отказан upgrade, конкурентна промяна, двоен клик, upgrade в същата секунда, downgrade с keep-list, отказ на downgrade, напомняне, подновяване със скриване, неуспешно подновяване и възстановяване, cancel/resume, край, късно „active“ след края, повторна покупка, модерацията, дневният цикъл, права и RLS, rollback |
| TypeScript, ESLint | без грешки |
| Sandbox production build | успешен |
| SEO тестове, desktop UI | **не са пускани още** |

## 10. Реален E2E (браузър + Stripe Sandbox)

Всички плащания са в Stripe test mode с публичната тестова карта на Stripe. Тестовият продавач е нов Sandbox акаунт.

| Сценарий | Резултат | Stripe ↔ база |
|---|---|---|
| Отваряне на магазин с избран Build → Free магазин → страница „Абонамент“ → Stripe Checkout 4,99 €/мес. | ✅ | — |
| Redirect от Stripe без потвърждение | ✅ правото **не** е сменено (checkout `pending`, без план) | съвпада |
| Връщане → сървърът препрочита Stripe → Build активен, лимит 10, фактура 4,99 € | ✅ | съвпада (статус, план, период, платена фактура) |
| Upgrade Build → Build Pro: преглед от Stripe 4,88 €, следващо плащане 16.01.2027 9,90 €, лимит 25 | ✅ | — |
| Двоен клик на „Плати“ | ✅ една промяна, една фактура 4,88 € (= офертата) | съвпада |
| Upgrade да даде правото | ❌ → ✅ **намерена грешка**: при Test Clock фактурите са със същото време и новият план не печелеше. Поправено (commit `c413eeb`), повторено: Build Pro, лимит 25 | съвпада |

**Не са проведени още.** Не са отбелязани като успешни:

- Всички сценарии с **реални webhook доставки**: няма relay, Stripe CLI не е инсталиран. Досега събитията идват от препрочитане при връщане, не от webhook.
- Business покупка.
- Upgrade с 3DS (карта `4000 0027 6000 3184`) и с отказана карта (`4000 0000 0000 0341`).
- Downgrade в края на периода и отказ на downgrade.
- Подновяване, неуспешно подновяване и възстановяване (Test Clock).
- Cancel, изтичане, повторна покупка.
- Дублирани и късни webhook-и, конкурентни заявки от браузъра.
- Скриване и връщане на обяви в E2E.
- Модерация в E2E.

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
9. Контролирано включване: `PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS=true` само за пилотните магазини (`PRINTINGBG_LIVE_PILOT_SUBSCRIPTIONS`/`PRINTINGBG_LIVE_PILOT_SHOPS`). Connect и картовите плащания се включват **отделно**.
10. По желание: график за `api/cron/billing-lifecycle` с `PRINTINGBG_BILLING_LIFECYCLE=true`, а за имейли и `PRINTINGBG_PLAN_NOTIFICATIONS=true`.

## 13. Условия за безопасно публикуване и за монетизация

**Публикуване (код без включване):**

- Пълният Sandbox E2E с webhook relay е завършен и записан тук.
- SEO и desktop/mobile проверките са минали.
- SQL е приложен в Production с backup.

**Включване на монетизация (допълнително):**

- Стъпки 1–6 и 8 от т. 12 са изпълнени.
- Пилот с един магазин и реално плащане от собственика.
- Сверка Stripe ↔ база след пилота.

## 14. Git и локална среда

- Commits:
  - `e4d448b` — SQL
  - `2da2d28` — сървър, webhook, интерфейс, кеш
  - `c413eeb` — поправка след E2E
  - commit на този отчет
- Нищо не е push-нато.
- Локален Sandbox сървър: `http://127.0.0.1:3300` (моят процес; адресът е от Sandbox настройките за връщане от Stripe).

## 15. Блокер

Stripe CLI липсва. Без него няма реални webhook доставки към локалния сървър: `stripe listen --forward-to http://127.0.0.1:3300/api/stripe/webhook`. Изтеглянето чака одобрението на собственика.
