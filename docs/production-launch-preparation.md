# Mission 004C.3 — Production Backup, Database Preflight & Live Stripe Verification

**14 декември 2026 г. · NO-GO за deployment.** Production SQL preflight и проверката на новия Stripe Live акаунт са завършени. Изчакват се защитеният архив и restore rehearsal, Live Portal и destinations, както и последната Legacy проверка. Branch `codex/mission-004b-stripe-sandbox`. Commit на този отчет и корекцията за backup `git log -1 --format=%H -- docs/production-launch-preparation.md`. Предишни commit-и от мисията `382a0c1` и `b23ea05`.

## Резултати

| Критична проверка | Статус и доказателство |
| --- | --- |
| Файл и ACL | **PASS.** Файлът от 344 bytes е на `C:\Users\welle\.3dprintingbg-production.env`. ACL дава достъп само на текущия потребител, SYSTEM и Administrators. Launcher зареди файла в локалния процес. |
| PostgreSQL идентичност, версия, TLS и READ ONLY | **PASS.** Ref `gyzjiwuaczfjrkztwjzm`, Production Session Pooler на 5432, база `postgres`, PostgreSQL 17.6. Официалният Supabase Root 2021 CA и проверката на хоста минаха с Node PostgreSQL клиента и native `psql` с `sslmode=verify-full`. `transaction_read_only=on` е проверено в изрична транзакция. `pg_stat_ssl` отчита `false` за backend връзката зад pooler. Потвърденият TLS е от клиента до Supabase pooler. Стартиращият параметър сам по себе си не осигури read-only през pooler. Каталожните SQL проверки и snapshot тестът използваха изрична READ ONLY транзакция. |
| Схема и четири Production миграции | **PASS за каталожна съвместимост.** Изпълнен е [read-only SQL preflight](../supabase/production/preflight-readonly.sql). Няма липсващи проверени базови колони, конфликт сред 36 имена на планирани обекти или съвпадение на новите колони в `shops` и `orders`. Няма невалидни индекси или невалидирани constraints сред проверените. Миграциите остават неприложени. |
| Наличности | **PASS за проверения SQL път.** Съществуващите четири application таблици с triggers имат само `set_updated_at`. Няма trigger за decrement. `accept_request_offer` създава отделна обява с количество. Не обновява `listings.quantity`. Единствената активна `pg_cron` задача не съвпада с stock writer проверката. Няма отрицателни количества. |
| Нативни Windows PostgreSQL клиенти | **PASS.** Инсталирани са преносими `psql`, `pg_dump`, `pg_restore` и `pg_dumpall` 18.7 в `%LOCALAPPDATA%\3DPrintingBG\pg18-client`. SHA‑256 на EDB дистрибуцията съвпадна. Проверен е и един и същ read-only snapshot в две отделни сесии през pooler, с native `psql` като клиент на експортирания snapshot. [EDB PostgreSQL binaries](https://www.enterprisedb.com/download-postgresql-binaries) |
| Database backup, TOC и SHA‑256 | **BLOCKED.** В потребителския профил няма установена подходяща EFS директория извън Git и cloud sync и собственикът не е посочил друга. Няма създаден Production архив. |
| Storage файлове и Auth/SMTP/Resend инвентар | **BLOCKED за износ.** SQL потвърди 316 Storage metadata записа в 2 buckets. Файловете и действителните Dashboard настройки предстои да бъдат архивирани отделно. |
| Restore rehearsal | **PASS за предишната синтетична репетиция. BLOCKED за реален restore.** Тестът от първия етап остава валиден. Реалният backup и отделното одобрение на изолирания target предстоят. |
| Stripe Live акаунт и Pro/Business | **PASS.** Account, Balance, Products и Prices върнаха HTTP 200. Новият акаунт и двата съществуващи месечни EUR Price IDs са потвърдени по-долу. |
| Stripe Customer Portal и webhook destinations | **FAIL за наличност.** Portal configurations, v1 snapshot webhook endpoints и v2 event destinations върнаха HTTP 200 с празни списъци. Няма съществуващ ID за Portal или нова destination за използване. |
| Legacy Maistorix | **PASS за предишната локална Clover регресия.** Собственикът ръчно потвърди липса на 3DPrintingBG плащания, активни абонаменти и свързани производители. Няма автоматично финансово сверяване в Maistorix. |

## PostgreSQL наблюдения

Preflight-ът върна 179 реда за колони, 24 constraints, 15 индекса, 15 RLS политики, 147 table grants и 1116 column grants. RLS е включен за проверените `shops`, `listings`, `plans`, `orders`, `order_items` и `credit_transactions`. `add_credits` и `spend_credits` са достъпни за `service_role` и нямат EXECUTE за `anon` и `authenticated`. `accept_request_offer` има съществуващ EXECUTE grant за `anon`. Това не е конфликт с четирите миграции. Не е извиквана функцията и не са променяни правата ѝ.

| Production агрегат | Стойност |
| --- | ---: |
| Auth потребители / профили | 69 / 69 |
| Магазини / обяви | 29 / 66 |
| Поръчки / редове в поръчки | 16 / 18 |
| Картови поръчки / PaymentIntent референции / групи дублирани референции | 0 / 0 / 0 |
| Съобщения / кредитни транзакции | 0 / 0 |
| Storage metadata записи / buckets | 316 / 2 |

`supabase_migrations.schema_migrations` липсва в Production. Четирите миграции не зависят от нея и не изискват SQL корекция. Backup инструментът вече записва дали историята в DB съществува и изисква нейния TABLE DATA запис в каталога само когато съществува. Manifest-ът пази и текущия Git revision. Отделно архивирай действителните SQL файлове за приложените миграции, включително локалните базови скриптове извън Git, и операторския журнал. Snapshot импортът през native клиента е проверен с агрегат за 16 поръчки. Това е проверка на връзката и консистентния snapshot, а не потвърждение за завършен `pg_dump`.

## Потвърдени нови Stripe Live идентификатори

| Поле | Стойност |
| --- | --- |
| 3DPrintingBG Stripe Account ID | `acct_1UmJusA0wL1SSeuB` |
| Режим, държава и валута | Live, BG, EUR |
| Карти и payouts | `card_payments=active`, `charges_enabled=true`, `payouts_enabled=true`, payout график `manual` |
| 3DPrintingBG Pro | `prod_Vnvux1oMGY90Xk`, `price_1UmL0IA0wL1SSeuBwwyAi5Hd`, 9,90 EUR/месец |
| 3DPrintingBG Business | `prod_VnvvrfbtsKWEFx`, `price_1UmL0IA0wL1SSeuBvtiV4DS4`, 24,90 EUR/месец |
| Live Customer Portal Configuration ID | Няма |
| Нови Live webhook destinations | 0 v1 snapshot, 0 v2 event destinations |

Двата Price IDs са по едно съвпадение за точния активен продукт, с фиксирана единична цена в EUR и интервал от един месец. Payout графикът е конфигурация на новата платформа. Банкови постъпления, connected accounts и Live платежни операции не са проверявани.

## Архив и изолиран restore target

Собственикът трябва да посочи празна локална EFS-криптирана NTFS директория, извън Git и cloud sync. За създаване на такава директория в профила с EFS използвай нов път. При грешка от `cipher` или липса на атрибут `Encrypted` спри. Ако EFS не е наличен, посочи одобрен локален криптиран носител, за да се потвърди защитата му преди архивиране. Запази EFS recovery ключа/сертификата по отделна защитена процедура. [Microsoft cipher](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/cipher)

```powershell
$backupDir = Join-Path $env:USERPROFILE ('3DPrintingBG-Backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
if (Test-Path -LiteralPath $backupDir) { throw 'Използвай нов празен път.' }
New-Item -ItemType Directory -Path $backupDir | Out-Null
cipher.exe /e /b $backupDir
if ($LASTEXITCODE -ne 0 -or -not ((Get-Item -LiteralPath $backupDir).Attributes -band [IO.FileAttributes]::Encrypted)) {
    throw 'EFS не е потвърден.'
}
$env:PRINTINGBG_PG_BIN_DIR = Join-Path $env:LOCALAPPDATA '3DPrintingBG\pg18-client'
$ca = Join-Path $env:PRINTINGBG_PG_BIN_DIR 'supabase-root.crt'
.\scripts\production-launch-readonly.ps1 -Mode backup -BackupDirectory $backupDir -RootCertificate $ca
```

Launcher проверява собственост, ACL, EFS и празна директория. Създава `database.dump` и `database-manifest.json` от един snapshot и проверява TOC, броевете и SHA‑256. Провери отново SHA‑256 след всяко копиране. Съхрани отделно инвентар на роли/grants, Auth Site URL, redirects, providers, OTP/SMTP шаблони, Resend sender и препратки към съществуващи secrets, Database/Storage настройки, cron и приложени SQL миграции. Копирай действителните Storage файлове с разрешен read-only достъп към защитената директория, отделно по bucket. Сравни броеве, размери и достъпните checksums. Запиши интервала спрямо database snapshot. [PostgreSQL pg_dump](https://www.postgresql.org/docs/18/app-pgdump.html) · [Supabase backups](https://supabase.com/docs/guides/platform/backups) · [Supabase Storage backup](https://supabase.com/docs/guides/storage/management/download-objects)

**Restore target за отделно одобрение.** Временен Windows VM или изолиран Windows host под контрола на собственика с нативен PostgreSQL, `listen_addresses=127.0.0.1`, порт `55433`, празна БД `printingbg_restore_rehearsal` и data directory на криптиран диск. Блокирани входящи връзки извън loopback и всички изходящи връзки. Без Live ключове и SMTP. Подготви съвместими роли, schemas и extensions. Провери subscriptions, cron, HTTP triggers и FDW преди `pg_restore --exit-on-error`. Свери агрегатите, ACL/RLS, Auth/Storage пълнотата и RPO/RTO. Реален архив се зарежда само след отделно одобрение на точния host и директория. Съществуващият Staging остава извън процедурата.

## Оставащи Production действия

1. **Legacy.** Собственикът потвърди активен `inspiring-brilliance` webhook, API `2026-01-28.clover`, scope **Your account**, URL `https://www.3dprintingbg.com/api/stripe/webhook`. Събитията са `account.updated`, `checkout.session.completed`, `customer.subscription.deleted` и `customer.subscription.updated`. За показаната седмица няма доставки. Потвърди точния стар Live Account ID и валидните налични стар ключ и signing secret за работещия endpoint. Потвърди от Dashboard, че проверката за 3DPrintingBG обхваща и отворени Checkout сесии, refunds, disputes и недоставени retries. Проверката може да е ограничена до историческата customer връзка и потвърдените 3DPrintingBG записи. Историческият customer ID остава на стария акаунт.
2. **Stripe Dashboard.** След разрешение подготви Live Customer Portal конфигурация с прекратяване в края на периода и изключена смяна на план. Запиши `PRINTINGBG_LIVE_PORTAL`. Подготви трите нови HTTPS destinations `/api/stripe/live/platform`, `/api/stripe/live/connected` и `/api/stripe/live/accounts`. Snapshot версията е `2026-11-18.endive`. Третият маршрут приема Accounts v2 thin notifications. Подписите са отделни в `PRINTINGBG_LIVE_WEBHOOK_SECRET`, `PRINTINGBG_LIVE_CONNECT_WEBHOOK_SECRET` и `PRINTINGBG_LIVE_THIN_WEBHOOK_SECRET`. Пълният списък със scope и събития е в [004C.1](production-readiness-report.md). Старият Clover endpoint остава отделен.
3. **Vercel.** Само при разрешен релийз, в Production scope запази старите `STRIPE_SECRET_KEY` и `STRIPE_WEBHOOK_SECRET`, потвърди `PRINTINGBG_LEGACY_STRIPE_ACCOUNT` и въведи новите `PRINTINGBG_STRIPE_LIVE_ACCOUNT`, приложен `PRINTINGBG_STRIPE_LIVE_KEY`, `PRINTINGBG_LIVE_PRO_PRICE`, `PRINTINGBG_LIVE_BUSINESS_PRICE`, Portal и трите подписа. Одитният read-only ключ остава локален. Запази точните Supabase Production ключове, каноничния URL, `CRON_SECRET` и съществуващите Resend, OTP, Analytics и SEO настройки. Всеки `PRINTINGBG_ENABLE_LIVE_CONNECT`, `PRINTINGBG_ENABLE_LIVE_CARD`, `PRINTINGBG_ENABLE_LIVE_SUBSCRIPTIONS`, `PRINTINGBG_ENABLE_LIVE_CREDITS` и `PRINTINGBG_ENABLE_PAID_EMAIL` започва с `false`. `PRINTINGBG_LIVE_PILOT_SHOPS` е празен.
4. **SQL и dark deployment.** След проверен архив, реална restore репетиция и разрешение приложи `004c-01`, `004c-02`, `004c-03`, `004c-04` по ред от една верифицирана операторска сесия. Свери броевете, RLS/grants и stock writer. Направи отделно разрешен dark deployment. Провери Legacy, COD, плащане на място, OTP и правата преди активиране на пилота. Реалните планове, кредити и права остават по действащите условия.
5. **Rollback.** Изключи новите сесии и платените имейли. Остави destinations и обработката на започнатите операции. Върни предишен deployment само след потвърден маршрут за остатъчните Live доставки и сверени резервации. Запази журналите и последващите поръчки. Производствен restore изисква отделно разрешена процедура.

## Проверки и обхват на тази сесия

Изпълнени са SQL preflight, допълнителният read-only каталожен анализ, TLS проверките с два клиента, двусесийният snapshot тест и Stripe GET проверките. Проверени са синтаксисът и ESLint на променения Node файл и `git diff --check`. Синтетичната репетиция и Sandbox платежните проверки не са повтаряни. Няма Production записи, приложени миграции, Live транзакции, промени по Stripe/Vercel/Maistorix, push, merge или deployment.
