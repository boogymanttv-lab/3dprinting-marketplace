# Mission 004C.7 — Production Authorization Hardening

**14 декември 2026 г. · Production release PASS за 08 и 09.** Branch `codex/mission-004b-stripe-sandbox`. Commit на отчета и подготвените follow-up промени `git log -1 --format=%H -- docs/production-authorization-hardening-report.md`. [Предишен security release](production-security-release-report.md).

## Приложени Production миграции

Vercel read-only metadata потвърди **READY**, Production alias `www.3dprintingbg.com` и публикуван `main` commit `53f91022d95c4b308a1017d5a20932cea74ac04a`. Спрямо този commit са сверени Free signup, собствените настройки на магазина, COD и лично предаване, отделният картов endpoint и status handler. Production PostgreSQL 17.6 е потвърден за проект `gyzjiwuaczfjrkztwjzm` през Session Pooler с проверени Supabase CA сертификат и DNS име. Повторният SHA‑256 на database архива съвпадна с manifest-а. Запазената Storage проверка съдържа 316 сверени файла. EFS проверката на архивното дърво не намери некриптирани или reparse записи.

| Миграция | Време Europe/Kiev | Резултат |
| --- | --- | --- |
| [004c‑08 — shop entitlements](../supabase/production/004c-08-protect-shop-entitlements.sql) | 14:25:02 | **COMMIT и read-only postcheck PASS.** Активен BEFORE INSERT OR UPDATE trigger. Free създаването и редакцията на име, описание, контактни и фирмени данни остават допустими. Активация, план, Stripe данни, собственост и брояч на продажби остават по доверения сървърен път. |
| [004c‑09 — order state](../supabase/production/004c-09-protect-order-state.sql) | 14:25:02 | **COMMIT и read-only postcheck PASS.** Активен BEFORE INSERT OR UPDATE trigger. Legacy COD и `in_person` продължават да създават статус `new`. Директни клиентски промени на статус, tracking/completion, идентичност и финансов snapshot след INSERT са ограничени. Първоначалната клиентска цена и сума остават отделен P1 риск. |

Каталогът преди записа съвпадна с 004C.6 за засегнатите таблици, приложните RPC, triggers и RLS. След всяка транзакция са проверени guard, изпълнимостта му, съществуващите роли, column grants, RLS и Storage policies. Дефинициите и последващите каталози са записани само в EFS в `authorization-hardening-004c7`. Двете операции използваха точните одобрени файлове от `f40b3e4`. 07, 05 и 06 не са повтаряни.

**INSERT и UPSERT.** При 08 клиентският INSERT изисква Free и безопасни defaults. При 09 INSERT изисква нова офлайн поръчка без платежни референции или платено състояние. При UPSERT действат и двата trigger клона. Изолираните тестове потвърдиха отказ за промяна на план, статус и собственик през тези пътища, а Production клиентски DELETE policy няма за `shops` и `orders`. Текущият checkout подавa цени и количества към директния INSERT. 09 е съвместима защита на състоянието и не удостоверява първоначалната сума. Затварянето на този път изисква координирана смяна на сървърния writer и INSERT grants.

## Операции и тестове

| Операция | Production и изолирана проверка |
| --- | --- |
| Регистрация и редакция на профил | **PASS.** Синтетичната регистрация създава обикновена роля независимо от подадените потребителски metadata. Редакцията на нормални полета работи. |
| Административна роля и операции | **PASS** за защита на `profiles.role` от 07 и запазен доверен администраторски запис. Новата локална lifecycle корекция разделя самодеактивиране от административно спиране и проверява ранга. |
| Free магазин и абонаментни права | **PASS.** Free създаване, редакция, server plan updates и клиентски отказ за промяна на план и Stripe refs. |
| COD и лично предаване | **PASS** за легитимен INSERT и защита на статус по 09. **FAIL** за авторитетна цена и количество в публикувания legacy checkout. Подготвеният server writer премина изолираните тестове за актуална цена, наличност и повторен опит. |
| Разрешени преходи и клиентски промени | **PASS.** Handler допуска валиден преход за собственика на магазина, отказва чужд магазин и недопустим преход преди service_role запис. Директната промяна на статус се отхвърля в SQL fixture. |
| Приемане на оферти | **PASS** за 05 и синтетичния положителен сценарий. **FAIL** за директно редактиране на служебните полета от текущите широки Production policies. 11 затваря този отделен път. |
| Кредитни операции | **PASS.** SELECT RLS е ограничен до собствения ledger/баланс. Клиентите нямат приложима write policy за тях. Service-only добавяне и харчене на кредити са проверени с локални записи. |
| Storage | **PASS** за основните owner условия на `shop-images` и публичното четене на публичните изображения. **FAIL** за липсващ owner binding при INSERT в `listing-images` и липса на собствена UPDATE policy за `shop-images` upsert. Локално подготвените политики пазят трите реални префикса, разрешават собствен upsert и отказват чужд префикс. |

**11 целенасочени теста преминаха.** TypeScript, ESLint на променените файлове, `git diff --check` и локалният production build със Staging конфигурация преминаха. Тестовете използват синтетични записи, изолирана PostgreSQL и mock на status handler. Production проверките са каталожни и по точния публикуван код. Пълните Stripe Sandbox сценарии не са повтаряни.

## Оставащи рискове и подготвени корекции

| Приоритет | Production констатация и предложена корекция |
| --- | --- |
| P0 | В обхвата на този преглед не е потвърден нов директен път за задаване на административна роля след 07. Това не е общо заключение за липса на уязвимости. |
| P1 | **Offline checkout.** Публикуваният API вярва на клиентските цена, количество, магазин и елементи на кошницата. Записва поръчката и артикулите отделно. [13](../supabase/production/004c-13-authoritative-offline-order.sql) подготвя service-only транзакция с редови заключвания, актуална цена и количество, проверка на магазина и правото за поръчка по заявка, идемпотентност и атомарен запис. Сървърният route вече има подготвен caller. [14](../supabase/production/004c-14-close-direct-offline-order-writes.sql) премахва директния client INSERT **след** публикуване и проверка на новия writer. |
| P1 | **Lifecycle и идентичност на профила.** Собственик може пряко да променя `is_deactivated`, `deactivated_at` и profile email. Старият login reactivation handler приема и административно деактивирани профили. Административният toggle допуска операторската роля без проверка на ранга на целта. [10](../supabase/production/004c-10-protect-account-lifecycle.sql) и локалните API промени разделят self-deactivate от admin suspend, заключват профилите, пазят ранга и синхронизират visibility на действително спрения магазин. Старите неактивни профили с неизвестен произход изискват ръчен преглед преди самоактивиране. |
| P1 | **Публични данни в профили.** Каталогът потвърди анонимен SELECT върху полета за имейл, телефон и роля при публичната profile SELECT policy. Не са извличани стойности. [15](../supabase/production/004c-15-add-own-profile-reader.sql) добавя собствен ограничен RPC. Обновените caller-и четат собствените полета чрез него, а seller и email сценарии използват server reads след проверка на права. [16](../supabase/production/004c-16-limit-public-profile-fields.sql) ограничава публичните SELECT grants **след** преминаване на caller-ите. |
| P1 | **Заявки и оферти.** Текущите owner policies разрешават промени в служебния status и в accepted offer/listing асоциации. [11](../supabase/production/004c-11-protect-request-offer-state.sql) запазва легитимно създаване, редакция на чакаща оферта и приемане през 05. |
| P1 | **Обяви и платени промоции.** Собствените listing rows позволяват клиентски UPDATE на `promo_rank`, `promo_until` и `is_request_order`. [17](../supabase/production/004c-17-protect-listing-entitlements.sql) пази тези полета, докато service credits и приемането на оферти ги управляват по съществуващите доверени пътища. |
| P2 | **Storage.** [12](../supabase/production/004c-12-scope-marketplace-image-writes.sql) ограничава listing-image writes до собствените user и shop префикси и запазва собствен shop-image upsert. Публичното четене остава нужно за изображенията на сайта. |
| P2 | **Модерация и наблюдаемост.** Клиентското редактиране на flagged listing по настоящия UX изрично го връща в `active`. Затягане на тази логика изисква решение за процеса по повторен преглед, преди да се отнемат полета от текущия UI. Служебният брояч на офертите и счетоводният `total_sales` имат нужда от отделно проследяване. |

В проверените административни order, plan, credit и user handlers service_role се използва след проверка на сесията и ролята или на собствеността. Публикуваният lifecycle toggle е изключението по отношение на ранга на целта и е покрит в подготвената корекция. Buyer/seller RLS пази четенето на поръчките по страна, а shop RLS пази собственика. Широките SQL grants сами по себе си не дават клиентски запис върху `plans`, `credit_balances` или `credit_transactions`, защото проверените RLS policies там са SELECT. Нито една от миграции **10–17** не е приложена.

## Финансово сверяване и потвърждение от собственика

- **Един магазин.** Разликата е `total_sales − сбор на 11 завършени поръчки = +6,00`. Сборът е същият като при 004C.6. `total_sales` е integer, но моделът със закръгляване на всяка от наличните поръчки дава отклонение 0,00. Следователно той не обяснява +6,00. Исторически отменени или изтрити поръчки, ръчни действия и предишни промени на агрегата не могат да се установят от наличния snapshot. Не е правена корекция.
- **Шест поръчки без `order_items`.** Създадени са на 7, 8 и 10 август 2026 г. Git commit `ffbe981` добавя запис на `order_items` на 13 август. Предходният route записва само summary ред в `orders`. Датите и историята са съвместими с редовно създадени legacy поръчки. Не възстановявай артикули по предположение.
- **Super admin.** Собственикът отваря Supabase Dashboard → Authentication → Users за точния проект и взима User UID на очаквания администраторски акаунт. После изпълнява локално в PowerShell 7 следния read-only match, като въвежда UID в скрит prompt. Изходът е само PASS/FAIL. При FAIL сверява защитеното доказателство локално и разглежда акаунта по incident процедура, без да изпраща UID или имейл в чат.

```powershell
$evidence = Join-Path $env:USERPROFILE '3DPrintingBG-Backup-20261214-130722\security-release-004c6\incident-readonly.json'
$rows = @((Get-Content -Raw -LiteralPath $evidence | ConvertFrom-Json).privileged | Where-Object role -eq 'super_admin')
$expected = Read-Host 'Очакван Auth User UID' -MaskInput
if ($rows.Count -eq 1 -and $rows[0].id -eq $expected) { 'PASS' } else { 'FAIL' }
Remove-Variable expected,rows
```

Production доказателствата остават в EFS. За следващия release прегледай отделно lifecycle и role scope, одобри staged SQL и приложение в правилния ред (13 и 15 преди съвместимите caller-и, 14 и 16 след тях), а след това потвърди checkout, account и privacy сценарии преди отнемането на директните grants. Не са правени промени във Vercel, Stripe, Maistorix, цени или реални бизнес записи. Няма restore, push, merge или deployment.
