# Mission 005C — Преработка на продукта (отчет)

Клон `redesign/mission-005a-premium-minimal`. Всичко е локално: без push, merge, deployment, Production SQL и Production записи. Само Sandbox Supabase. Live платежните feature flags остават `false`. Не са пускани несвързани Stripe API тестове.

## 1. Изпълнено

- **Начална страница:** запазена; в хироуто няма голяма SVG илюстрация. Отстранен 12px хоризонтален overflow на мобилен (`grid-cols-1`).
- **Бизнес модел:** планове Free (3 активни обяви), Pro (9,90 EUR / 25), Business (24,90 EUR / неограничени), комисионна 10%; цените идват от базата, комисионната от `fee_bps`. Не се налагат автоматично нови лимити на съществуващи магазини.
- **Кредити:** `POST /api/credits/topup` винаги връща **410** във всички Stripe режими. Наличен баланс, история, харчене (`/api/credits/purchase`), webhook-ове и текущи операции са недокоснати. „Кредити (наследени)“ се показва само при баланс или история. Тест `tests/legacy-continuity.test.mjs` е обновен (6/6).
- **Модерация:** открит и поправен обход — архивиране не изчиства флага „За редакция“ (връщано е към `is_active=false`), така че собственик не може да архивира и активира отново маркирана обява. Тест `test/004c20-listing-removal.ts` проверява запазването на флага (22/22).
- **offer_count:** SQL предложение `supabase/proposals/005c-offer-count-security-definer.sql` (НЕ е прилагано) — SECURITY DEFINER, `search_path=''`, квалифицирани имена, увеличение/намаление при INSERT/DELETE, EXECUTE отнето от public/anon/authenticated, backfill, rollback. Тествано на PGlite (`test/005c-offer-count.ts`, 9/9). Истинска паралелна конкурентност не може да се тества на еднопроцесен PGlite; инкремент/декремент е избран пред прекалкулация заради READ COMMITTED. До прилагането на миграцията броят на офертите не се показва в публичните списъци.
- **Модерация на колоните:** `supabase/proposals/005c-protect-moderation-columns.sql` е само скица (тригерът е коментиран): RLS политиката на собственика позволява директен запис в `moderation_*` (стар проблем); за промяната е нужно продуктово решение. RLS и ограниченията на админа не са отслабвани.
- **Данни:** `test/fixtures/005c-seo-sandbox-seed.mjs` (само Sandbox, предпазител по хост).

- **Единна система за известия:** `src/lib/notifications.ts` + `/account/notifications`. Каналът е изведен само от реални записи (непрочетени съобщения, потвърдени плащания, нови поръчки за отговор, обяви за редакция, оферти по заявки на купувача); няма нови таблици и няма примерни данни. Броячът в менюто и профила идват от същия източник.
- **Защита на `moderation_*` (миграция 018, само Sandbox):** тригер `guard_listing_moderation` (същият модел като `guard_listing_entitlements`) забранява на собственик да променя `moderation_status/note`, `flagged_by/at` и да активира маркирана обява или да вмъкне маркирана. Service role (админ и модераторски маршрути) не е засегнат; RLS политиките не са променени. Нов маршрут `POST /api/admin/listings/[id]/approve` (модератор+) публикува обявата; редакцията от продавача вече не чисти флага — обявата остава скрита до одобрение. Тест `test/005c-moderation-sandbox.mjs`: 15/15 (роли authenticated/service, всичко в транзакции с rollback).
- **`offer_count` (миграция 017, приложена само в Sandbox):** след преглед на сигурността (SECURITY DEFINER, `search_path=''`, квалифицирани имена, без EXECUTE за API ролите, RLS непроменена) е приложена с пренасяне на съществуващите броячи (4 заявки с 0 → 1). Реален тест `test/005c-offer-count-sandbox.mjs`: 6 паралелни INSERT от автентикирани производители, паралелни DELETE, блокирани директни UPDATE/DELETE, консистентност на цялата таблица — 11/11; PGlite тестът минава (9/9). Броят на офертите остава скрит в публичния интерфейс, докато миграцията не бъде одобрена за Production.
- **ESLint:** 16 грешки → 0 (останали 10 предупреждения). Поправките са без промяна на поведението (`useSyncExternalStore` за стойности от браузъра, подредба на ефекти, типографски кавички).
- **Довършени страници:** информационни (`safety`, `faq`, `privacy`, `terms`), блог списък, форма за отзиви, резултат от плащане, админ таблица „Модерация“ с бутон „Одобри“.

## 2. Матрица на страниците

**Изцяло преработена:** продуктова страница; поръчка (`OrderForm`) и количка; нова и редакция на обява; обяви, поръчки, статистика, отзиви, плащания и заявки/оферти на производителя; настройки; съобщения; любими; известия; профил на купувача и „Моите поръчки“; форма за отзив и резултат от плащане; магазини (списък и публична страница); планове; вход, регистрация, забравена парола; публични заявки (списък, детайл, нова); отваряне на магазин; админ табло и таблица „Модерация“.

**Частично преработена:** категории и градове (нов хиро, чипове, карти; съдържание и SEO непроменени); информационни страници `safety`, `faq`, `privacy`, `terms` и блог списък (токени и типографика, съдържанието е непроменено).

**Само визуално адаптирана:** админ таблици и форми (потребители, магазини, обяви, поръчки, услуги, планове, промо, имейл, блог) — нов хедър, контейнери и заглавни редове; вътрешността е стара. Настройки: ~11 стари `var(--…)` (зони за качване, копиране на URL).

**Все още непокътната / неревизирана:** детайл на блог статия (`/blog/[slug]`), `SearchBar`, `help` и `how-it-works` (не съдържат стари стилове, но не са преработвани), отделни форми в `AdminListingEditForm`, `EmailComposer`, `PromoManager`, `ServicesAdmin`, `PlansAdmin`, `BlogAdmin`. **Редизайнът не е напълно завършен.**

## 3. `offer_count` (поправен в Sandbox)

Причина: тригерът `increment_request_offer_count()` беше SECURITY INVOKER и при оферта от магазин RLS върху `requests` блокираше UPDATE — броят оставаше 0 при реална оферта (потвърдено в Sandbox: 4 заявки с 1 оферта и брой 0). Поправка: миграция `017_offer_count_security_definer.sql` (раздел 1), приложена само в Sandbox и тествана с реални паралелни операции. За Production е нужно отделно одобрение; до тогава броят се скрива.

## 4. Наследени данни и статуси

Наследени кредитни баланси, транзакции и права са запазени. Статусът на обява се определя от `lib/listing-status.ts` (за редакция, активна, архивирана, без наличност). Админските маршрути `/api/admin/credits/grant` и `admin/services` са наследени и не са премахвани. Останалите споменавания на „кредити“ в публичния интерфейс: няма (остава само наследената страница при баланс/история и вътрешни маршрути).

## 5. SEO & Indexing Remediation

**Данни от Google Search Console (15.12.2026):** 97 индексирани, 322 неиндексирани, 419 открити. Експортите на деветте отчета вече са предоставени и всичките 322 адреса са проверени поотделно (раздел 6 и `docs/mission-005c-gsc-url-audit.csv`).

### Анализ на причините (общ преглед; поименната проверка е в раздел 6)

| Причина (бр.) | Вероятен произход | Проверено / поправено |
| --- | --- | --- |
| Duplicate without user-selected canonical (56) и Alternate with proper canonical (53) | Стари `/?page=N`, `/?q=…`, филтри и tracking параметри от преди Mission 002 и от преместването на каталога. | Mission 002 добави self-canonical и `noindex, follow` за филтри. Сега `/?page=2`, `/?q=…`, `/?category=…` връщат **308** към `/listings` със запазени параметри; `/listings` и `/listings?page=1` имат canonical `/listings`. Остава да се провери в GSC дали броят пада след повторно обхождане. |
| Blocked by robots.txt (46) | Умишлено: `/dashboard`, `/admin`, `/api/`, `/open-shop` (линкове към тях има в хедъра и от публични страници). | Правилата са запазени (защита на частни/админ ресурси). Не се променят. Препоръка: след експорта да се потвърди, че сред 46-те няма публична страница. |
| Page with redirect (26) | http→https, apex→www (308), крайна наклонена черта, стар каталог `/?…`. | Поведението е очаквано и без вериги: проверени са 308 към `/listings`. Не са нужни промени. |
| Not found 404 (22), Soft 404 (1) | Изтрити/деактивирани обяви и магазини, невалидни `page`/`sub`. | Mission 002: истински 404 с `noindex` за липсващи записи. Проверено сега: невалиден UUID, несъществуващ магазин и `?page=999` връщат 404. |
| Crawled / Discovered, not indexed (38 / 25) | Тънко или малко съдържание, празни подкатегории, нови URL. | Празните подкатегории са `noindex, follow` и извън sitemap (Mission 002). Не се създават масови празни страници. |
| Server error 5xx (55, validation passed) и Discovered (25, validation passed) | Исторически (преди Mission 002). | Валидирането вече е преминало. Локално няма 5xx в обходените URL. |

### Проверки на локалния сървър (Sandbox данни)

- `robots.txt`: 200, Disallow само за dashboard, admin, api, open-shop; сочи към sitemap.
- `sitemap.xml`: 45 URL; **всичките 45** върнаха HTTP 200, self-canonical и без `noindex`. Съдържа само публични страници; няма `/cart`, `/login`, `/register`, `/dashboard`, `/admin`, `/api`.
- `/cart`, `/login`, `/register`: `noindex, nofollow`. `/dashboard` и `/open-shop` пренасочват анонимни посетители към вход (307), без индексиране.
- Структурирани данни: Organization и WebSite (корен), Product/Offer само за реални обяви (Mission 002), BreadcrumbList. Не се добавят рейтинги или цени, които не се виждат на страницата.
- Тестове: `SEO_TEST_ORIGIN=http://localhost:3105 SEO_CANONICAL_ORIGIN=http://127.0.0.1:3300 node --test tests/seo.test.mjs` → 13 теста, **13 успешни**. Двата предишни неуспеха са решени със Sandbox fixtures (`test/fixtures/005c-seo-sandbox-seed.mjs`, `test/fixtures/005c-seo-sandbox-categories.mjs`; само Sandbox, предпазител по проект), без промяна на тестовете и без разширяване на права.

### Допълнителни проверки в тази фаза

- **Пагинация (стара 15/стр. на `/` → нова 24/стр. на `/listings`):** `legacyHomeCatalogTarget` съпоставя стара страница N към `ceil(((N-1)*15+1)/24)`: стара 2 → `/listings`, 3 → `?page=2`, 4 → 2, 7 → 4; невалидни страници остават 404. Добавени са тестове в `tests/seo.test.mjs` и случай `/?page=3 → /listings?page=2`.
- **Вътрешни връзки:** обходени ≈110 уникални вътрешни препратки от първите 40 sitemap страници — няма връзки към `/?…` и няма 308 вериги. Единственият 404 е `/category/uslugi` (липсва в Sandbox, не в Production).
- **Статуси:** `?page=999`, несъществуващ магазин и невалиден UUID → 404 с `noindex`; `/cart`, `/login`, `/register` → `noindex,nofollow`; `/dashboard`, `/open-shop` → 307 към вход за анонимни.
- **Canonical:** правилните алтернативи (филтри/сортиране със self-canonical към базовия URL и `noindex, follow`) не са третирани като грешка.
- **`blog_posts`:** в Sandbox таблицата съществува и е празна; `/blog` връща 200 с `noindex, follow`. PGRST205 от Mission 002 идва вероятно от среда без приложена миграция `016_blog.sql`. Да се провери само за четене в Production: `select to_regclass('public.blog_posts')`. Нищо не е прилагано.
- **Преработените страници** запазиха metadata, canonical и JSON-LD (категории, градове, продукт, магазини) — променен е само изгледът.

### Производителност (оптимизиран build, Sandbox данни)

Измерено с Lighthouse (мобилен профил по подразбиране, симулирано ограничаване) върху `next build` + `next start` на локален порт: това са **лабораторни** стойности — не са реални потребителски данни (CrUX/GSC Core Web Vitals не са налични в тази сесия и не са измисляни).

| Страница | Perf | A11y | SEO | FCP | LCP | TBT | CLS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | 100 | 100 | 100 | 0,9 s | 0,9 s | 50 ms | 0 |
| `/listings` | 100 | 99 | 100 | 0,8 s | 0,8 s | 50 ms | 0 |
| обява | 100 | 100 | 100 | 0,9 s | 0,9 s | 30 ms | 0 |
| `/stores` | 100 | 100 | 100 | 0,8 s | 0,8 s | 50 ms | 0 |
| `/category/printers` | 100 | 98 | 100 | 0,8 s | 0,8 s | 50 ms | 0 |

Ограничение: локален сървър без мрежова латентност и CDN, малко Sandbox данни — реалните стойности (INP, LCP при реални устройства) ще се различават. Единствената бележка е `heading-order` на картите (h3 директно под h1 на списъците) — леко, не е поправяно. Реалните Core Web Vitals трябва да се четат от GSC/CrUX след публикуване.

### Оставащо за SEO

- Живо URL Inspection, повторно подаване на sitemap и „Validate fix“ — след отделно одобрено публикуване. Индексиране и позиции не се гарантират.
- Измерване на реални Core Web Vitals (полеви данни) след публикуване.

## 6. GSC — действителни 322 URL адреса (допълнение)

**Източник:** `3DPrintingBG-GSC-322-URL-SEO-Handover.md` (322 уникални адреса от девет експорта, последна дата 11.12.2026). Това е исторически отчет на Google, не жив HTTP обход. **Свежа проверка:** само GET заявки (без вход и без промени) към текущия Production, 4 паралелни връзки, пауза между заявките; ръчни пренасочвания (без следване извън проектните хостове). Пълният набор по адрес (статус, брой пренасочвания, верига, финален адрес, canonical, robots, решение) е в `docs/mission-005c-gsc-url-audit.csv` (идентификаторите в `/messages` са маскирани). Production сега изпълнява по-стар код от този клон — резултатите описват текущото състояние на сайта, а поправките по-долу са в клона и още не са публикувани.

### Резултат по групи (свеж HTTP, Production)

| Група в GSC | Бр. | Текущ резултат |
| --- | --- | --- |
| Открита, но неиндексирана | 25 | **Всичките 25 са 200, self-canonical, без `noindex`, и са в sitemap** (14 обяви, 8 магазина, 2 града — Благоевград и Ямбол, `/privacy`). Не са дефектни; Google просто още не ги е индексирал. Вътрешни връзки: обяви в каталога, магазини в `/stores`, градове във футъра и в sitemap. Индексиране не се гарантира. |
| Soft 404 | 1 | Обявата `f8f271cf…` сега връща **истински 404** — проблемът е отпаднал. |
| 5xx (исторически, юли) | 55 | 54 са 404 (стари `/shop/<slug>` — 32, `/listing/<slug>` — 19, `/shops`, два други) и `/terms` е 200. Няма активни 5xx. |
| 404 | 22 | 22 остават 404 (15 директно, 7 през 308): стари `/shop/…`, `/listing/…`, `/contact`, `/become-seller`, `/category/undefined`, обява/статия без запис, два остарели хеширани шрифта. |
| Пренасочване | 26 | 21 са `/messages?seller=…` (200, `noindex, nofollow`, достъпът е през вход), 5 са домейн/корен варианти (308); два стари `/?category=<число>` минават 308 и накрая 404. |
| Блокирани от robots | 46 | Умишлено: вход/профил/съобщения/количка/отваряне на магазин. Остават защитени и с `noindex`. |
| Алтернативи с canonical (53) и Дубликати (56) | 109 | Предимно 200 със self-canonical към основен адрес; това е очакваният резултат, не дефект. Невалидни категории (`undefined`, числа) са 404. |
| Обходена, неиндексирана | 38 | 33 са 200, 5 са 404 (иконки/манифест не са цел за индексиране; 3 буквални `{search_term_string}` адреса). |

### Историческо срещу текущо

- **Историческо (не изисква поправка):** старите `/shop/…` и `/listing/…` адреси, `/contact`, `/become-seller`, старата блог статия, `undefined` категории и хешираните шрифтове. Проверка на 35 различни стари `/shop/<slug>`: **нито един** не съществува като `/stores/<slug>` в Production. Само `velium-lab` има вероятен кандидат (`velium-lab-t3v0`), но това е предположение — **не е пренасочено**; нужно е потвърждение от собственика. За старите `/listing/<slug>` в данните няма slug колона, затова няма доказуемо съответствие → остават 404 (не се пренасочват към началната).
- **Действителни текущи проблеми (поправени в клона):**
  1. `/?category=undefined`, `/?category=13`, `/?tab=…&category=undefined` минаваха 308 към `/listings?…` и накрая 404 (излишна верига). Сега връщат директен 404 (`hasMalformedLegacyCategory`, тестове в `tests/seo.test.mjs`).
  2. `/shops` беше 404 → сега 308 към `/stores` (единствен безспорен еквивалент).
  3. Връзката „Съобщение“ на страницата на обявата е `rel="nofollow"`, за да не се обхождат `/messages?…` адреси. Страницата `/messages` остава `noindex, nofollow` и изисква вход.
  4. Невалидните параметри не се насочват към несвързано съдържание. Валидните стари форми (`/?category=slug`, `/?category=slug&sub=…`, `/?tab=stores`, `/?tab=listings`, `/?page=N`) остават постоянно пренасочени към еквивалентния `/listings` (клонът; потвърдено локално).
- **`{search_term_string}`:** в кода и на началната страница в Production няма `SearchAction` и шаблон със `{search_term_string}`; адресите са исторически. `/listings?q=…` е `noindex, follow` и не става индексируема страница за търсене.
- **Нужно решение (не е променяно):** дали `/become-seller` да сочи към `/plans`, дали `/shop/velium-lab` да сочи към `/stores/velium-lab-t3v0`, и дали да се използва 410 вместо 404 за изтрити адреси.
- **Изчистване на сигнали:** проверено е, че нито една страница на личен профил, съобщения или количка не е в sitemap. Sitemap в Production съдържа 114 адреса, всичките публични, без `/blog` (таблицата `blog_posts` не е прилагана в Production).

### Какво още не е направено

Живо URL Inspection (отделна задача), повторно подаване на sitemap, „Validate fix“ и сравнение след 2–4 седмици — след отделно одобрено публикуване. Реален браузър проверка на купувача остава.

## 7. Тестове (действителни резултати)

| Проверка | Резултат |
| --- | --- |
| `npx tsc --noEmit` | чисто |
| ESLint (`src`) | 0 грешки, 10 предупреждения |
| `node --test tests/*.test.mjs` | 67 теста: 59 успешни, 0 неуспешни, 8 пропуснати |
| `tests/seo.test.mjs` (локален сървър, Sandbox) | **13/13** |
| `test/004c20-listing-removal.ts` | 22/22 |
| `test/005c-listing-status.ts` | 7/7 |
| `test/005c-offer-count.ts` (PGlite) | 9/9 |
| `test/005c-offer-count-sandbox.mjs` (Sandbox, реален паралелизъм и RLS) | 11/11 |
| `test/005c-moderation-sandbox.mjs` (Sandbox, ролеви тестове) | 15/15 |
| Sandbox production build (`next build`) | успешен |
| Lighthouse върху оптимизиран build | Perf 100 / SEO 100 / A11y 98–100 (лабораторно, раздел 5) |
| Мобилен overflow (375px), страници на трите роли | OK (след поправките на началната страница и `/dashboard/stats`) |
| Браузър като администратор (desktop и mobile) | табло, потребители, модерация (бутон „Одобри“), известия, нови форми — без грешки |

**Реални браузърни проверки с трите роли (Sandbox, панел на браузъра, влизане от собственика):**
- **Купувач:** `/account`, известия, „Моите поръчки“, любими, съобщения, количка, заявки (публични и нова), настройки — 10 страници при 375px без грешки и без хоризонтален overflow; desktop прегледи на „Моите поръчки“, съобщения, известия, продуктова форма и количка. Известията показват реална оферта по заявка на купувача. „В количката“ обновява брояча (след `useSyncExternalStore`). Поръчка не е завършвана, за да не се създават данни.
- **Производител:** 13 страници (табло, обяви, нова и редакция на обява, поръчки, заявки и оферти, отзиви, статистика, приходи, настройки, известия, съобщения, наследени кредити) при 375px. Намерен и поправен overflow на `/dashboard/stats` (403px заради `sr-only` таблица на графиката). Редакцията на маркирана обява показва новото съобщение; `toggle-active` от собственика не публикува маркирана обява (остава `flagged`, неактивна — потвърдено в базата), а `POST /api/admin/listings/[id]/approve` от производител връща 403.
- **Администратор:** табло, потребители, модерация с бутон „Одобри“, известия; 24 страници при 375px.
- Не е проверено: запазване на формата за обява с качване на снимка и завършване на поръчка/плащане (създават данни).

## 8. Git

HEAD преди commit-а на доклада: `94b4038`. Всичко е локално.

- 46df7cf docs: 005C interim report with page matrix and SEO remediation section
- ce320d0 feat(005C): product page recomposed with specs, sticky buy card and seller card
- 17e74c4 feat(005C): maker requests and offers redesigned
- 3a70029 docs: 005C report update (product page, maker requests, test results)
- 310a825 feat(005C): block new credit top-ups at the API, keep legacy balances and webhooks
- d6092fb fix(005C): archiving no longer clears moderation flag; offer_count SQL proposal tested on PGlite
- 72e3093 test(005C): sandbox seed for Varna shop; category seed documented as blocked by privileges
- 6f04fe8 fix(005C): map old 15-per-page home catalog pages to the new 24-per-page /listings pages
- 70697c0 feat(005C): cart and order form redesigned with shared delivery fields; out-of-stock listings cannot be ordered
- 0d09176 feat(005C): messages inbox and favorites redesigned
- 02bb5a0 feat(005C): reviews and payments pages redesigned
- f596932 feat(005C): stores and makers list with server-side filter form
- bb01dd2 feat(005C): settings page with section navigation, shared fields and dialogs
- 225caf4 feat(005C): new listing form with sections and live preview
- fcad3d9 feat(005C): edit listing form with sections, visibility switch and moderation notice
- d6dfcc4 feat(005C): public requests list redesigned (no unreliable offer counts)
- dae8ae3 feat(005C): request detail with sticky offers panel and offer form
- 63071a7 feat(005C): new request form with sections and how-it-works panel
- 2af6a0a fix(005C): reviews stars component at module level
- a0450af feat(005C): open-shop wizard and success states with design tokens
- d8b6381 feat(005C): category and city pages recomposed (metadata and JSON-LD unchanged)
- 10aadf6 feat(005C): admin dashboard with attention queue, shared headers and token tables
- e125950 fix(005C): home hero single-column grid removes 12px mobile overflow
- f07633b docs: 005C consolidated report update
- c5b7353 fix(005C): malformed legacy category links answer 404 directly; message link nofollow
- 98dca69 fix(005C): /shops permanently redirects to /stores
- a1ff8c7 docs: 005C GSC 322-URL audit dataset and report section
- c84c452 feat(005C): info pages, blog list, review form and payment result with design tokens
- bae4098 feat(005C): unified notification feed from real records (messages, payments, orders, moderation, offers)
- 0cfb878 feat(005C): offer_count SECURITY DEFINER migration 017 applied to Sandbox; real parallel/RLS test
- 706be03 feat(005C): moderation columns protected by trigger (migration 018, Sandbox), admin approve route, owner edit keeps flag
- 067c82a test(005C): Sandbox fixtures for categories and cities; SEO tests 13/13 without weakening assertions
- 53220f3 fix(005C): ESLint errors resolved (hooks purity, escaped quotes) without behavior change
- 94b4038 test(005C): point PGlite offer_count test at migration 017

## 9. Оставащи проблеми и решения за собственика

1. Незавършени проверки: запазване на форма с качване на снимка и завършване на поръчка (създават данни).
2. Неревизирани страници от матрицата (блог статия, `SearchBar`, админ форми).
3. Миграции 017 (offer_count) и 018 (защита на модерацията) са приложени само в Sandbox; за Production е нужно отделно одобрение. След 018 редакцията на маркирана обява не я публикува — модератор я одобрява от „Модерация“.
4. Решения: дали `/become-seller` да сочи към `/plans`; дали `/shop/velium-lab` да сочи към `/stores/velium-lab-t3v0`; 404 или 410 за изтрити адреси.
5. Проверка само за четене на `blog_posts` в Production (`select to_regclass('public.blog_posts')`).
6. След публикуване: sitemap, URL Inspection, „Validate fix“ и реални Core Web Vitals от GSC/CrUX.
7. Леки: `heading-order` на картите; 10 ESLint предупреждения.
