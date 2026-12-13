# Mission 004B.3 — Stripe Connect съвместимост

Branch `codex/mission-004b-stripe-sandbox` · 14 декември 2026 г. · предходна проверка в `docs/stripe-validation-report.md`

## Промени и потвърждение

- `src/lib/billing/connect.ts` и Connect маршрутите създават Merchant акаунти и hosted onboarding връзки през Accounts v2 с изрична версия `2026-11-18.endive`. Запазен е Full Dashboard. Stripe събира изискванията за верификация, начислява платежните такси на производителя и носи крайната отговорност за невъзстановими загуби. Готовността проверява режима, принадлежността към магазина, отговорностите, активните card/payout capabilities и текущите изисквания. [Accounts v2](https://docs.stripe.com/connect/accounts-v2/connected-account-configuration)
- Stripe API потвърди **с коригирания код** създаване на синтетичен производител и hosted връзка. Реалният му акаунт бе непотвърден, затова флаговете за готовност, карти и изплащания останаха изключени. Използвахме симулиран запис в магазина, без връзка със Supabase.
- `/api/stripe/connect/thin-webhook` валидира самостоятелен signing secret, изисква Sandbox режим и повторно чете event и акаунта от Stripe. С реално събитие за Merchant capability и локално подписано тяло е потвърдена повторната заявка и опресняването на правилния магазин. Доставка от Stripe до HTTP маршрута предстои. Checkout и Billing остават на текущия SDK и съществуващите snapshot destinations. [Stripe Webhooks](https://docs.stripe.com/webhooks)
- При закъсняла референция `charge.application_fee` webhook съпоставя прочетения от платформата fee обект с акаунта, charge, PaymentIntent и очакваната сума. При налична, но различна референция обработката спира. Регресионният тест покрива липсваща, съвпадаща и конфликтна референция. Ставката остава 10%. [Stripe Direct Charges](https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted)

## Отделен Supabase Free проект без Docker

1. Създай празен **Free** проект, отделен от production. Потвърди **Project Reference** в Project Settings и провери, че няма Auth потребители и приложни таблици. В SQL Editor на потвърдения тестов проект приложи локалните базови SQL файлове от `supabase/migrations` до 016 по име, включително двата файла 002. Можеш да пропуснеш историческото назначаване на администратор и началните блог записи. Не импортирай production backup или лични данни.
2. В същия **тестов** проект изпълни следните две настройки и веднага след тях целия [004b.sql](../supabase/sandbox/004b.sql) в **една SQL заявка** преди първата регистрация. Файлът отказва заредени потребителски данни и известния production reference. Маркерът е достъпен само от сървърната роля.

   ```sql
   SET printingbg.sandbox_account = '<потвърденият Stripe Sandbox account ID>';
   SET printingbg.supabase_project_ref = '<потвърденият Supabase Free project reference>';
   -- След тези редове добави съдържанието на supabase/sandbox/004b.sql.
   ```
3. В игнорирания `.env.development.local` задай `PRINTINGBG_SANDBOX_SUPABASE_REF` и точния `NEXT_PUBLIC_SUPABASE_URL` във формат `https://<project-ref>.supabase.co`. Запиши само ключовете от този Free проект в `NEXT_PUBLIC_SUPABASE_ANON_KEY` и `SUPABASE_SERVICE_ROLE_KEY`. Допустими са publishable/secret или legacy anon/service_role. Запази `STRIPE_MODE=sandbox`, локален `NEXT_PUBLIC_APP_URL` и `NEXT_PUBLIC_GA4_STREAM_VERIFIED=false`. Стартирай с `npm run dev -- --hostname 127.0.0.1 --port 3300` и регистрирай синтетични потребители. Startup проверката отказва известния production хост, несъвпадащ reference, неподходящи/чужди ключове и маркер с различен Stripe акаунт или проект. Billing проверява маркера и при обработка на заявка. [Supabase API ключове](https://supabase.com/docs/guides/getting-started/api-keys)
4. За Accounts v2 насочи отделна Sandbox **thin** destination към `/api/stripe/connect/thin-webhook` през достъпен HTTPS relay към локалното приложение. Постави отделния signing secret в `PRINTINGBG_SANDBOX_THIN_WEBHOOK_SECRET`. Избери `v2.core.account.updated`, `v2.core.account.closed`, `v2.core.account[requirements].updated`, `v2.core.account[configuration.merchant].updated`, `v2.core.account[configuration.merchant].capability_status_updated`, `v2.core.account[defaults].updated`, `v2.core.account[identity].updated` и `v2.core.account_link.returned`. Съхрани двата отделни snapshot подписа за платформата и connected плащанията. При пренасочване запази суровото тяло и подписа и използвай локален Host към приложението. [Stripe thin events](https://docs.stripe.com/webhooks)

## Проверки и блокери

Регресионните тестове потвърдиха изолацията на hosted проекта, обработката на thin формата и липсващата fee референция. **33 успешни теста, 0 неуспешни, 6 пропуснати SEO HTTP теста.** Броят включва три теста от предходната локална подготовка, извън този commit. TypeScript и ESLint на променените файлове преминаха. Production build генерира 58/58 страници с локален Supabase симулатор и нула опита за запис.

**Остават задължителни** стартиране срещу реалния отделен Free проект, завършен hosted onboarding и активни capabilities, подписана доставка от Stripe, както и картова поръчка с точен запис и комисиона през приложението. Нов Free проект не е предоставен. Проверките са направени с PGlite, симулиран PostgREST запис и действителен Stripe Sandbox API. Няма merge, push или deployment.
