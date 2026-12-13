# Google Analytics 4 за 3DPrintingBG

## Архитектура

Платформата използва Next.js App Router с React, Supabase за автентикация и бизнес записи, Stripe Checkout и Stripe webhook за платени действия и PWA service worker за офлайн страницата. При прегледа на изходния код не бяха открити GA4, Google Tag, GTM или `dataLayer`. Съществуващият банер записваше потвърждение, че посетителят е прочел съобщението за бисквитки.

Интеграцията използва един скрипт `gtag.js`, един безплатен GA4 stream и събития от приложението. Публичният отговор на Google за `G-1CD4CWGD9K` съдържа и `GTM-KLRST3BD`. Следователно настройките на свързания контейнер могат да влияят върху директния Google tag. В приложението се инсталира само един скрипт. Събитията се дефинират в кода на приложението.

**Условие за пускане.** Публикуваната версия 2 на контейнера е с изключено подобрено измерване. Дестинацията обаче се инициализира на `gtm.init` и изпраща автоматичен начален `page_view` с URL от браузъра. Три локални теста с реалния скрипт, без ръчен `page_view`, отчетоха по един автоматичен изглед при `send_page_view=false`, при `true` и при `false`, зададено едновременно в `set` и `config`. Непознати тестови URL параметри останаха в автоматичното събитие. Всички заявки за отчитане бяха блокирани локално. `NEXT_PUBLIC_GA4_STREAM_VERIFIED` трябва да остане изключен до успешна повторна проверка след корекцията в GTM.

## Настройки преди пускане

1. В GA4 отворете **Admin → Data streams → Web → 3DPrintingBG** (Stream ID `16540945447`). Домейнът е `https://www.3dprintingbg.com`, а Measurement ID е `G-1CD4CWGD9K`.
2. Изключете **Enhanced measurement** за този stream, включително автоматичните `page_view` при промяна на browser history, site search, outbound clicks и form interactions. Приложението изпраща `page_view` ръчно. `send_page_view: false` спира автоматичното първоначално събитие, а настройката на stream-а спира отделното отчитане по browser history. [Ръчно отчитане на page views](https://developers.google.com/analytics/devguides/collection/ga4/views)
3. Изключете **Google signals**, **User-provided data collection** и автоматичното откриване на предоставени от потребителите данни в настройките на Google tag. Проверете списъка с destinations на тага. Единствената дестинация за този сайт трябва да е GA4 stream-ът. Оставете cross-domain measurement изключено. [Настройки за поверителност](https://developers.google.com/tag-platform/security/guides/privacy) · [User-provided data collection](https://support.google.com/analytics/answer/14077171)
4. Включете **Redact email addresses** като допълнителен контрол. При проверката на stream-а може да добавите ключове като `q`, `session_id`, `redirectTo`, `promo`, `code`, `token`, `email`, `phone` и `address` в **Redact URL query parameters**. Приложението вече пропуска всички query параметри при изпращане. [GA4 Data redaction](https://support.google.com/analytics/answer/13544947)
5. Проверете за отделни Google tags или GTM инжекции в настройките на хостинга и за автоматични **Create events** правила в GA4, които могат да повторят същите събития. При маркиране на ключови събития изберете `generate_lead` за публикувана заявка, тъй като същото действие изпраща и `quote_requested`.
6. В `GTM-KLRST3BD` създайте тригер **Задействания → Ново → Инициализиране → Всички страници**. Включете **Поддръжка на събитията за инициализиране gtag('config')** и проверете, че `G-1CD4CWGD9K` е сред разрешените идентификатори. В тага **Google Analytics G-1CD4CWGD9K** заменете `Initialization - All Pages` с новия тригер. Така `/gtag/js` ще изчака конфигурацията от сайта, която задава `send_page_view=false` и параметрите на бисквитките. Използвайте **Preview**, после **Submit → Publish** и повторете локалната проверка с блокирани заявки към Google. [Съвместимост между gtag.js и мигрирани GTM контейнери](https://support.google.com/analytics/answer/18411054)
7. Във Vercel конфигурирайте `NEXT_PUBLIC_GA4_MEASUREMENT_ID=G-1CD4CWGD9K` за **Production**. Активирайте `NEXT_PUBLIC_GA4_STREAM_VERIFIED=true` след проверката на GA4 stream-а и свързания GTM контейнер. Двете стойности се включват при `next build`. За локална проверка с Google използвайте отделен, настроен тестов stream в `.env.local`. `NEXT_PUBLIC_GA4_DEBUG=true` е опция за локалния тест. В production оставете debug променливата празна. При липса на валиден ID или потвърждение Analytics и неговият банер са изключени.

### Съгласие и данни

- Съгласието е с два равнопоставени избора. `analytics_storage`, `ad_storage`, `ad_user_data` и `ad_personalization` са `denied` по подразбиране. След приемане само `analytics_storage` става `granted` и асинхронно се заявява библиотеката. За посетители със старото потвърждение се изисква нов избор. [Basic Consent Mode](https://developers.google.com/tag-platform/security/concepts/consent-mode)
- „Настройки на бисквитките“ във футъра отваря избора отново. Оттеглянето включва `ga-disable-*`, актуализира Consent Mode, спира събитията на приложението и премахва чакащото потвърждение за плащане. Изтрива се както конфигурираният префикс, така и стандартната GA бисквитка на този поток и свързаната `_ga`. Изборът се прилага и в останалите отворени табове. Конфигурацията на приложението задава бисквитки за текущия хост със срок до 180 дни.
- Ръчните `page_view` покриват публичните изгледи, включително промени на маршрут, филтри с нов изглед и Back/Forward. Хешове, флагове за успех и технически параметри не създават нов изглед. Личните части на платформата получават общ контекст `/private` за разрешените бизнес събития. Заглавията са фиксирани. URL адресите и вътрешният referrer използват предварително определени шаблони, а външният referrer се замества с началния адрес на сайта. Това ограничава атрибуцията на външни кампании.
- Събитията използват фиксирани категории, публични идентификатори на артикули, бройки и приложими стойности и валути. За търсене се предават `[redacted]`, типът търсене и броят на показаните или намерените резултати. Свободен текст, лични идентификатори, Stripe session ID, данни за доставка и данни от форми остават извън параметрите на GA. [Правила на Google за лични данни](https://support.google.com/analytics/answer/6366371)

## Събития

| Събитие | Условие за отчитане |
| --- | --- |
| `sign_up` | Supabase потвърди регистрацията с имейл OTP и върна потребител. |
| `login` | Supabase върна успешна сесия след вход с имейл и парола. |
| `search` | Страницата показа първата страница на търсене на обяви или резултатите от търсене на магазини след успешна заявка към базата. Нулевият брой е валиден резултат. |
| `view_item` | Успешно зареден детайл на обява. |
| `view_item_list` | Показан списък с обяви в каталога, резултатите от търсене, категории, градове, магазини, любими, сходни или наскоро разгледани. |
| `select_item` | Избран артикул от списък чрез навигацията на сайта или от предложенията при търсене. |
| `shop_created` | Успешно записан безплатен или промоционален магазин, или магазин, записан от webhook след потвърден Stripe Checkout. |
| `listing_created` | Нова обява е записана успешно в Supabase. |
| `contact_seller` | Първото съобщение от купувача в разговор с продавача е записано успешно. |
| `quote_requested` | Купувач успешно публикува заявка. |
| `quote_submitted` | Продавач успешно записа оферта по заявка. |
| `generate_lead` | Успешно публикувана заявка с `lead_source=quote_request`. |
| `add_to_cart` | Записът в количката действително е увеличил количеството. Отчита се добавеното количество. |
| `begin_checkout` | Платформата създаде Stripe Checkout или прие поне една поръчка при checkout в сайта. При количка с няколко магазина се отчита веднъж за опита. |
| `purchase` | Реално платена Stripe поръчка или зареждане на кредити, за което платформата има съответен запис. Сумата и валутата идват от Stripe. |
| `subscription_started` | Stripe потвърди активен или пробен абонамент след Checkout, а магазинът е обновен със същия абонамент. |

За платените събития се изискват съгласие при започване на Stripe Checkout, връщане в същия таб и активна потребителска сесия. Проверка на сървъра съпоставя собственика, Stripe сесията и записа от webhook. Клиентът проверява до 20 пъти, за да даде време за обработката на webhook. Отварянето на URL с `success=1` само по себе си няма доказателствена стойност. Плащанията в Stripe test mode, наложеният платеж и плащанията на място остават извън `purchase`. Подновяванията и промените на съществуващ абонамент през Stripe Portal остават извън `subscription_started`. Платени действия без завръщане в браузъра или без разрешено Analytics съгласие остават видими в Stripe и Supabase. [Stripe Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment)

## Проверки с Google Tag Assistant и GA4 DebugView

1. Свържете сайта чрез [Google Tag Assistant](https://tagassistant.google.com/) в чист браузърен профил. В **DevTools → Network** включете **Preserve log**. Филтрирайте по `gtag/js`, `g/collect` и `doubleclick`. Преди избор и след отказ очаквайте нула Analytics заявки и нула аналитични бисквитки. Обновете страницата, за да проверите запазения отказ.
2. Отворете настройките от футъра и приемете. Очаквайте един `gtag/js` за `G-1CD4CWGD9K` и един `page_view` за текущата публична страница. В Tab **Consent** на Tag Assistant проверете четирите стойности по подразбиране и че само `analytics_storage` е `granted` след приемането. [Проверка на Consent Mode](https://developers.google.com/tag-platform/security/guides/consent-debugging)
3. В GA4 отворете **Admin → Data display → DebugView**. Преминете от началото към обява, категория и магазин, после използвайте Back/Forward. Проверете за едно `page_view` на изглед и правилен пречистен `page_referrer`. Добавете `?email=qa%40example.test&session_id=qa-only` и хеш към URL. Проверете, че такива стойности отсъстват в `dl`, `dr`, заглавията и параметрите. Използвайте синтетични стойности при проверката. [GA4 DebugView](https://support.google.com/analytics/answer/7201382)
4. Оттеглете от футъра и навигирайте без презареждане. Проверете липсата на нови Analytics заявки, изтриването на `printingbg_ga` и `printingbg_ga_*` и запазения отказ в друг таб или след обновяване. При ново приемане очаквайте един изглед на активната страница.
5. Проверете успешните и неуспешните варианти на регистрация, вход, търсене, публикуване, съобщение, заявка, оферта и количка. Успешното действие трябва да има едно събитие от съответния тип, а повторният преглед на същия изглед без навигация да запазва броя. Проверете, че отказан Stripe Checkout, тестова транзакция, наложен платеж и ръчно отворен success URL оставят `purchase` и `subscription_started` непроменени. При налична реална транзакция сверете сумата и валутата със Stripe и обновете страницата, за да проверите еднократното отчитане.

## Резултати от проверките

| Проверка | Резултат |
| --- | --- |
| Публичен HTML на началната страница | HTTP 200 и нула маркери за GA4, GTM или `dataLayer`. |
| `node --test tests/analytics.test.mjs` | 9 успешни теста за активиране, отказ, оттегляне, поверителност, дублиране и потвърждение на Stripe поръчки, кредити и абонаменти. |
| `npx --no-install tsc --noEmit --incremental false` | Успешна проверка на типовете. |
| `npm run build` | Успешен Next.js production build. |
| ESLint | Проектът остава с 23 съществуващи грешки и 22 предупреждения. Спрямо `HEAD` са отстранени три грешки и няма нови диагностики. |
| Chrome срещу локалния production build | С прихванат Google transport са потвърдени липсата на зареждане преди съгласие, запазеният отказ, един ръчен изглед при навигация и Back, пречистените параметри и спирането на отчитането след оттегляне. |
| Chrome с реалния Google скрипт | По един `page_view` при SPA навигация и Back/Forward. Нула заявки преди съгласие, при отказ и след оттегляне. Поправката за изтриване на `_ga` и бисквитката на потока е потвърдена. Версия 2 на GTM продължава да изпраща допълнителен автоматичен изглед при инициализация със синтетични URL параметри извън списъка за редакция. Изходящите Analytics заявки са блокирани локално. Успешна повторна проверка на публикувания контейнер остава условие за пускане. |

## Файлове

| Област | Файлове |
| --- | --- |
| Основен tag, маршрути и съгласие | `src/lib/analytics.ts`, `src/components/analytics/AnalyticsNavigation.tsx`, `src/app/layout.tsx`, `src/components/CookieConsent.tsx`, `src/components/nav/Footer.tsx`, `src/app/privacy/page.tsx` |
| Каталог и търсене | `src/components/analytics/CatalogAnalytics.tsx`, `src/components/listings/ListingCard.tsx`, `src/components/listings/RecentlyViewedSection.tsx`, `src/components/search/SearchBar.tsx`, `src/app/page.tsx`, `src/app/(main)/listings/[id]/page.tsx`, `src/app/category/[slug]/page.tsx`, `src/app/grad/[slug]/page.tsx`, `src/app/stores/page.tsx`, `src/app/stores/[slug]/page.tsx`, `src/app/favorites/page.tsx` |
| Акаунти, магазини, заявки и чат | `src/app/(auth)/login/page.tsx`, `src/app/(auth)/register/page.tsx`, `src/app/open-shop/page.tsx`, `src/app/dashboard/listings/new/page.tsx`, `src/app/messages/page.tsx`, `src/app/requests/new/page.tsx`, `src/app/requests/[id]/RequestActions.tsx` |
| Количка и платени действия | `src/lib/cart.ts`, `src/app/cart/page.tsx`, `src/app/(main)/listings/[id]/OrderForm.tsx`, `src/lib/analytics-checkout.ts`, `src/app/api/analytics/checkout/route.ts`, `src/app/api/stripe/checkout/route.ts`, `src/app/api/stripe/order-checkout/route.ts`, `src/app/api/credits/topup/route.ts`, `src/app/dashboard/credits/CreditsClient.tsx`, `src/components/plans/PlansGrid.tsx` |
| Регресии | `tests/analytics.test.mjs`, изпълнява се с `node --test tests/analytics.test.mjs` |
