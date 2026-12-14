# Mission 004C.10 — EFS Recovery & Isolated Restore Environment

**14 декември 2026 г. · Branch `codex/mission-004c9-stripe-sync`.** Източници са [Production backup отчетът](production-backup-restore-report.md), [restore readiness отчетът](production-security-restore-readiness.md) и финалният отчет на 004C.9 от security branch. Production security 05–17 вече са приложени. Тук не са изпълнявани Production операции по запис или restore на реални данни.

## Състояние

| Проверка | Резултат |
| --- | --- |
| EFS recovery PFX | **PASS по потвърждение на собственика.** `F:\3DPrintingBG-EFS-recovery.PFX`, 2558 bytes, успешна проверка на паролата с `Get-PfxData`, thumbprint `2787F158D19DD516DC6E2AEA14AD80AC51BF7689`. Собственикът потвърди този thumbprint и AES-256 за `database.dump`. PFX не е копиран или импортиран. |
| Синтетичен EFS fixture | **PASS.** `C:\Users\Public\3DPrintingBG-EFS-004C10\raw\probe.txt` е копиран с `robocopy /EFSRAW /COPY:DAT`. Cipher показа същия thumbprint за оригинала и копието. Четенето през текущия профил върна еднакъв SHA-256 `3B4F50DF1F9FFAB0BC42C21D96F85ED7C306A53CBD22BF353AECD47C63A2C7D1`. Директорията е с изричен ACL за текущия собственик, SYSTEM и Administrators. |
| Временен Windows профил | **BLOCKED до UAC.** Текущият Windows token е standard. Създаването на локален потребител и предварителният отказ през неговата сесия остават за стъпките по-долу. Следим отказ при разрешен NTFS read, за да проверим EFS, а не само ACL. |
| VM | **BLOCKED преди създаването.** Windows Professional разполага с достатъчно RAM по предишния инвентар и с приблизително 286 GiB свободни на `D:` (NTFS) преди Ubuntu ISO. Намерен е работещ `vmcompute` и съществуващ спрян WSL2 Ubuntu. Hyper‑V manager, PowerShell module и `vmms.exe` не са налични. VirtualBox executable и driver service не са намерени. Изискват се elevated проверка на Hyper‑V и при необходимост отделно включване/инсталиране на хипервайзор. Съществуващият WSL2 остава спрян и без промени. |
| VM носители | **Публичният runtime е готов.** `D:\printingbg-recovery\supabase-runtime.iso` съдържа само вече проверения Supabase PostgreSQL Linux amd64 пакет и checksum. SHA-256 на пакета е проверен и вътре в ISO. Официалният Ubuntu 24.04.5 Server amd64 ISO е готов в `D:\printingbg-recovery\installer`. SHA-256 `97f3d7ffb032c3eb3b23d2c8be9cc76e60c2c1f2c0146ba5ba9fe01cafae0fd8` съвпада с манифеста на Canonical, изтеглен по HTTPS. [Ubuntu ISO и SHA-256](https://releases.ubuntu.com/noble/) |
| Реален restore | **NO-GO.** VM, LUKS2, мрежова изолация и extension smoke трябва да бъдат потвърдени в госта. Пренасяне и зареждане на Production архив изискват отделно одобрение след тези проверки. |

## Ръчен EFS тест

1. В **Windows PowerShell като Administrator** създай стандартния акаунт `PrintingBgEfs004C10`. Въведи отделна временна парола при prompt. Провери членството в локална група Users (SID `S-1-5-32-545`) и липсата му в Administrators (SID `S-1-5-32-544`). Командите дават достъп само до родителската директория за преминаване и до RAW копието за четене. [Microsoft Robocopy EFS RAW](https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/robocopy)

```powershell
$name = 'PrintingBgEfs004C10'
$fixture = 'C:\Users\Public\3DPrintingBG-EFS-004C10'
if (Get-LocalUser -Name $name -ErrorAction SilentlyContinue) { throw 'Existing account' }
$u = New-LocalUser -Name $name -Password (Read-Host 'Temporary account password' -AsSecureString)
$users = Get-LocalGroup -SID 'S-1-5-32-545'
if (-not (Get-LocalGroupMember -Group $users | Where-Object SID -eq $u.SID)) {
    Add-LocalGroupMember -Group $users -Member $u
}
$administrators = Get-LocalGroup -SID 'S-1-5-32-544'
if (Get-LocalGroupMember -Group $administrators | Where-Object SID -eq $u.SID) {
    throw 'Test account must be standard'
}
$sid = '*' + $u.SID.Value
icacls.exe $fixture /grant "${sid}:(RX)"
if ($LASTEXITCODE -ne 0) { throw 'Fixture traversal ACL failed' }
icacls.exe "$fixture\raw" /grant "${sid}:(OI)(CI)(RX)"
if ($LASTEXITCODE -ne 0) { throw 'RAW ACL failed' }
```

2. Използвай **Switch user** и влез като `.PrintingBgEfs004C10`, за да се създаде отделният профил. В PowerShell на временния акаунт потвърди самоличността с `whoami`. `Get-Item` за `C:\Users\Public\3DPrintingBG-EFS-004C10\raw\probe.txt` трябва да работи. Следващата команда трябва да върне отказ, преди да се импортира ключът. Ако хешът е достъпен още сега, спри и провери профила и certificate store.

```powershell
$file = 'C:\Users\Public\3DPrintingBG-EFS-004C10\raw\probe.txt'
Get-Item -LiteralPath $file -ErrorAction Stop | Select-Object Name, Attributes
Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop
```

3. В **същия временен профил** импортирай само в `Cert:\CurrentUser\My`, без `-Exportable`. Паролата за PFX се въвежда интерактивно в този прозорец. Не копирай PFX на хоста или във VM. Ако `F:` не е достъпно в профила, спри преди импорта. След него очакваният SHA-256 е `3B4F50DF1F9FFAB0BC42C21D96F85ED7C306A53CBD22BF353AECD47C63A2C7D1`. [Microsoft Import-PfxCertificate](https://learn.microsoft.com/en-us/powershell/module/pki/import-pfxcertificate)

```powershell
$thumb = '2787F158D19DD516DC6E2AEA14AD80AC51BF7689'
if (Test-Path "Cert:\CurrentUser\My\$thumb") { throw 'Certificate already present' }
Import-PfxCertificate -FilePath 'F:\3DPrintingBG-EFS-recovery.PFX' -CertStoreLocation 'Cert:\CurrentUser\My' -Password (Read-Host 'PFX password' -AsSecureString) | Out-Null
if (-not (Get-Item "Cert:\CurrentUser\My\$thumb").HasPrivateKey) { throw 'Expected private key missing' }
Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop
```

4. Още в тестовия профил изпълни `Remove-Item -LiteralPath "Cert:\CurrentUser\My\$thumb" -DeleteKey -ErrorAction Stop`. Провери `Test-Path "Cert:\CurrentUser\My\$thumb"` да върне `False`. Излез напълно от тестовата сесия чрез **Sign out**. От администраторския профил намери SID на `PrintingBgEfs004C10` с `Get-LocalUser`. Чрез **System Properties → Advanced → User Profiles → Settings** изтрий само вече незаредения временен профил, сверявайки името му. Премахни само този локален акаунт с `Remove-LocalUser -Name 'PrintingBgEfs004C10'` и синтетичната папка `C:\Users\Public\3DPrintingBG-EFS-004C10` след потвърждение на точния път. PFX носителят и реалният архив остават извън тези операции. [Microsoft Certificate provider](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.security/about/about_certificate_provider)

## Създаване на изолираната VM

След отделно разрешение отвори elevated PowerShell и провери `Get-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V-All`, хардуерните изисквания с `systeminfo.exe` и наличния `Get-VM`. При поддържан, но изключен Hyper‑V собственикът може да го включи с `Enable-WindowsOptionalFeature -Online -FeatureName Microsoft-Hyper-V -All` и да рестартира. Ако firmware/SLAT или фирмена политика го блокира, провери VirtualBox Base Package и неговите изисквания преди отделно одобрена инсталация на драйверите. Не е необходим Extension Pack. [Microsoft Hyper‑V](https://learn.microsoft.com/en-us/windows-server/virtualization/hyper-v/get-started/install-hyper-v) · [VirtualBox Base Package](https://www.oracle.com/virtualization/technologies/vm/downloads/virtualbox-downloads.html)

След като Hyper‑V е достъпен, създай Gen 2 VM `printingbg-recovery`, 8 GB RAM, диск 40 GB на `D:`. В примерните команди инсталационният ISO трябва да е проверен. Не използвай съществуваща VM или диск със същото име. [Microsoft Gen 2 Ubuntu boot](https://learn.microsoft.com/en-us/windows-server/virtualization/hyper-v/plan/should-i-create-a-generation-1-or-2-virtual-machine-in-hyper-v)

```powershell
$vm = 'printingbg-recovery'
$root = 'D:\printingbg-recovery'
$vmDir = Join-Path $root 'vm'
$disk = Join-Path $vmDir 'printingbg-recovery.vhdx'
$ubuntu = Join-Path $root 'installer\ubuntu-24.04.5-live-server-amd64.iso'
if ((Get-VM -Name $vm -ErrorAction SilentlyContinue) -or (Test-Path $vmDir)) { throw 'Existing VM path or name' }
if (-not (Test-Path -LiteralPath $ubuntu -PathType Leaf)) { throw 'Verified installer required' }
New-Item -ItemType Directory -Path $vmDir | Out-Null
New-VM -Name $vm -Generation 2 -MemoryStartupBytes 8GB -Path $vmDir -NewVHDPath $disk -NewVHDSizeBytes 40GB
Set-VMProcessor -VMName $vm -Count 2
Set-VM -Name $vm -AutomaticCheckpointsEnabled $false
Get-VMNetworkAdapter -VMName $vm | Remove-VMNetworkAdapter
Disable-VMIntegrationService -VMName $vm -Name 'Guest Service Interface'
Add-VMDvdDrive -VMName $vm -Path $ubuntu
Set-VMFirmware -VMName $vm -SecureBootTemplate MicrosoftUEFICertificateAuthority -FirstBootDevice (Get-VMDvdDrive -VMName $vm)
Get-VMNetworkAdapter -VMName $vm
Start-VM -Name $vm
```

Ползвай **Basic Session** на Hyper‑V без enhanced session или host drive redirection. При VirtualBox използвай Network **Not attached**, Shared Folders **None**, Clipboard и Drag and Drop **Disabled**, USB controller **Disabled**. Инсталирай Ubuntu Server 24.04 LTS amd64 офлайн върху целия виртуален диск с guided encrypted LVM и собствена интерактивна LUKS парола. Потвърди `Version: 2` чрез `cryptsetup luksDump` върху правилния гост диск. След инсталация премахни инсталационния носител и монтирай само `supabase-runtime.iso` като read-only виртуално DVD. [Ubuntu LUKS](https://documentation.ubuntu.com/security/security-features/storage/encryption-full-disk/)

Преди реални данни потвърди на хоста липса на виртуален NIC и споделени устройства. В госта потвърди `ip -br address`, `ip route` и `ip -6 route show default`, липса на нелокална мрежа и default route. Потвърди с `lsblk -o NAME,TYPE,FSTYPE,MOUNTPOINTS` и `findmnt -T "$HOME"`, че data directory, логовете и всяко временно архивно копие ще бъдат върху LUKS2. Използвай само локални идентичности. Без Stripe, SMTP/Resend, хост папки и Production credentials в госта.

## PostgreSQL 17 и extension smoke

В `postgres-17.6.1.177-r0-linux-amd64.tar.zst` са потвърдени launcher-ите, Linux loader, extension control файловете и библиотеките за `pg_cron` и `supabase_vault`. Очакваните версии от реалния архив са:

| Extension | Проверена версия в Linux пакета |
| --- | --- |
| pg_cron | 1.6.4 |
| supabase_vault | 0.3.1 |
| pg_stat_statements | 1.11 |
| pg_trgm | 1.6 |
| pgcrypto | 1.3 |
| uuid-ossp | 1.1 |
| plpgsql | 1.0 |

В госта провери наличието на `zstd` и монтирай runtime ISO read-only. Ако декодерът липсва, осигури пакета и зависимостите му от официален носител, докато в госта има само публични или синтетични материали. Провери `sha256sum -c SHA256SUMS`, разархивирай с `tar --zstd -xf` в собствена директория върху LUKS2. Очакваният hash е `f18937fd337a88c7dd0fb9672d17ec1b75e126f364d82324e30655ebe35ce20b`. Използвай включените launcher-и от `bin/`, които избират включените loader и библиотеки. За сурова restore репетиция инициализирай прясна база с `initdb`, без да стартираш Supabase bootstrap с неговите начални migrations и пароли. Изпълни като отделен стандартен Linux потребител с локален PostgreSQL оператор и интерактивна парола. [Supabase Linux runtime release](https://github.com/supabase/slim-services/releases/tag/postgres-17.6.1.177-r0)

```sh
umask 077
export PG_BIN="$HOME/printingbg-runtime/bin"
export PGDATA="$HOME/printingbg-recovery/pgdata"
mkdir -p "$HOME/printingbg-recovery"
"$PG_BIN/initdb" -D "$PGDATA" -U restore_operator --encoding=UTF8 --locale=C --auth-local=scram-sha-256 --auth-host=scram-sha-256 --pwprompt
cat >> "$PGDATA/postgresql.conf" <<'CONF'
listen_addresses = '127.0.0.1'
port = 55433
unix_socket_directories = ''
shared_preload_libraries = 'pg_cron,pg_stat_statements'
cron.database_name = 'printingbg_restore_rehearsal'
cron.launch_active_jobs = off
CONF
"$PG_BIN/pg_ctl" -D "$PGDATA" -l "$HOME/printingbg-recovery/postgres.log" start
"$PG_BIN/createdb" -h 127.0.0.1 -p 55433 -U restore_operator printingbg_restore_rehearsal
"$PG_BIN/psql" -X -h 127.0.0.1 -p 55433 -U restore_operator -d printingbg_restore_rehearsal -v ON_ERROR_STOP=1
```

Провери `ss -lntp`, локалния порт и `SHOW cron.launch_active_jobs;`. Изпълни smoke за разширенията в транзакция, последвана от rollback:

```sql
SELECT name, version FROM pg_available_extension_versions
WHERE name IN ('pg_cron','supabase_vault','pg_stat_statements','pg_trgm','pgcrypto','uuid-ossp','plpgsql')
ORDER BY name, version;

BEGIN;
CREATE SCHEMA vault;
CREATE EXTENSION pg_cron VERSION '1.6.4';
CREATE EXTENSION supabase_vault WITH SCHEMA vault VERSION '0.3.1';
CREATE EXTENSION pg_stat_statements VERSION '1.11';
CREATE EXTENSION pg_trgm VERSION '1.6';
CREATE EXTENSION pgcrypto VERSION '1.3';
CREATE EXTENSION "uuid-ossp" VERSION '1.1';
SELECT extname, extversion FROM pg_extension ORDER BY extname;
SELECT public.similarity('synthetic', 'synthetic');
ROLLBACK;
```

Провери, че няма cron jobs, subscriptions, външни SMTP, HTTP, Vault или Stripe credentials. Ако Vault изисква ключ при синтетичния тест, спри преди архив и подготви само локален синтетичен ключ. Старият snapshot има 0 реда във Vault. За следващия snapshot потвърди броя отново. [pg_cron settings](https://github.com/citusdata/pg_cron#extension-settings)

## Restore след отделно одобрение

1. Запази резултатите от изолацията и extension smoke. За реалните данни използвай отделно одобрен офлайн носител с криптиран товар и проверен digest, без постоянно plaintext копие на хоста. Разопаковай само в LUKS2 госта. Преди прехвърляне провери и наличието на съвместим Linux `pg_restore`. Историческият архив е направен с PostgreSQL 18 tools от PostgreSQL 17 source. Тествай `pg_restore --list` и офлайн декодиране без база. Ако включеният PG17 client не чете архива, подготви съвместим Linux PG18 client и провери DDL съвместимостта с PostgreSQL 17, преди да стартираш restore.
2. Провери TOC за owners, ACL роли, policy зависимости, subscriptions и cron обекти. Създай необходимите локални ролеви идентичности с `NOLOGIN` и без Production passwords. Запази приложимите собственици и grants при restore и провери `SECURITY DEFINER` функциите след него. Не зареждай bundled Supabase bootstrap върху същата база. Ако TOC съдържа външни subscriptions, стопирай restore и подготви изрично безопасния им импорт с изключено свързване и активиране. Дръж cron execution изключен.
3. Потвърди свежа празна `printingbg_restore_rehearsal` и точния loopback target. След одобрение използвай `pg_restore --host=127.0.0.1 --port=55433 --username=restore_operator --dbname=printingbg_restore_rehearsal --single-transaction --exit-on-error <архив>`. Провери агрегатите срещу snapshot manifest, TOC, RLS/grants, owner-ите и stock triggers, и възстанови Storage отделно по object manifest само ако това е одобрено. Пълен функционален Auth/Storage smoke изисква подходящи локални услуги със синтетична конфигурация. Запиши RPO/RTO, след което спри и заключи госта.

## Нов snapshot след 05–17

Подготвената процедура използва съществуващия read-only инструмент, отделния Production config и хардуерно отделената EFS recovery процедура. Архивирането не е стартирано в тази мисия. За следващия snapshot:

1. Създай **нова** празна локална директория под потребителския профил с уникален timestamp. Включи EFS, провери ACL само за собственика, SYSTEM и Administrators, провери сертификата и наследяването върху синтетичен файл. Използвай безопасно място извън Git и cloud sync. Никога не използвай директорията на предишния архив като backup target.
2. От съществуващото работно копие със скриптовете и локалните зависимости настрой за текущия PowerShell PATH към `C:\Users\welle\AppData\Local\3DPrintingBG\pg18-client`. Извикай `./scripts/production-launch-readonly.ps1 -Mode backup -BackupDirectory $newBackup -RootCertificate $ca`, където `$ca` е `C:\Users\welle\AppData\Local\3DPrintingBG\pg18-client\supabase-root.crt`. Скриптът потвърждава EFS/локалния път, използва TLS verify-full и изнася консистентен read-only snapshot с `pg_dump`. Когато има проверен съвместим PG17 клиент, предпочети него за архив към PG17 target.
3. Провери SHA-256, EFS за всички нови файлове, TOC и декодиране без база. Свери post-release каталожните функции, ACL, RLS, triggers и реалния Vercel release SHA `763d923bf417e83c575005b1057b706e1f1ca223` отделно от локалния Git SHA в manifest-а на backup helper-а. Пази миграционните файлове и техните digest-и. Събери отделните Storage обекти и manifest чрез вече подготвения read-only `-Mode evidence` само в новата директория и сверѝ повторно чрез `-Mode reconcile-storage`. Съпостави броя с новия snapshot, включително евентуални промени между snapshot и изтеглянето.

**Оставащи блокери.** Собственикът трябва да изпълни Windows потребителската част на EFS теста, Hyper‑V/VirtualBox трябва да стане достъпен с отделно администраторско действие, а LUKS2, изолацията и стартирането на extensions трябва да минат в действителния гост. Реалното възстановяване се одобрява отделно.
