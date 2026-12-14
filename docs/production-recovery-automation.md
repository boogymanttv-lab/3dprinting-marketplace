# Mission 004C.11 — Автоматизирана recovery среда

## Завършени операции

- Собственикът потвърди практическото EFS възстановяване и премахването на временния Windows профил.
- Hyper-V потвърди работеща VM printingbg-recovery с 8 GiB RAM, 40 GiB виртуален диск и конфигурация, paging и checkpoint директории под D:\printingbg-recovery\vm. Проверени са липса на свързани адаптери и checkpoints, изключен Guest Service Interface и липса на родителски виртуален диск.
- Монтиран е D:\printingbg-recovery\printingbg-recovery-setup.iso. Проверени са ISO съдържанието и хешовете на setup скрипта и на двете форми на runtime. Bash и PowerShell синтаксисът е проверен.
- Новият snapshot е в D:\printingbg-recovery\backups\post-security-20261214-165341. Read-only TLS verify-full, EFS с потвърдения recovery сертификат, database SHA-256, native offline decode и 960 TOC записа с актуалните security функции минаха. Всички 316 Storage файла, 316 424 318 bytes, са проверени, без drift при reconciliation. Database SHA-256 е 6ef464b56d0090f04436f3c2bf3a50b01c658041aeb7a3aba9792c63be63ef21. Старият архив е запазен.

## Синтетична проверка в госта

**PASS по потвърждение на собственика.** Конзолата върна `PASS VM isolation, LUKS2, PostgreSQL 17 extensions and synthetic restore`. Отделното одобрение за трансфер на реални данни остава необходимо.

В Basic Session като recovery изпълни веднъж. Въведи Ubuntu паролата само в конзолата.

    sudo mount -o ro /dev/sr0 /mnt && bash /mnt/setup.sh

Скриптът потвърждава Ubuntu, read-only ISO, LUKS2, само loopback и локалната директория. Създава PostgreSQL 17 с локален SCRAM оператор и NOLOGIN роли, слуша само на 127.0.0.1:55433 и изключва Cron. Инсталира разширенията в транзакция с rollback и прави синтетичен dump/restore. Очакваният последен ред е PASS VM isolation, LUKS2, PostgreSQL 17 extensions and synthetic restore. [Hyper-V Linux integration options](https://learn.microsoft.com/en-us/windows-server/virtualization/hyper-v/integration-services)

## Одобрен трансфер и restore

Изискват се едновременно PASS от госта и еднократно изрично разрешение. Auto-review спря стартирането на transfer helper преди одобрение, тъй като той може да създаде филтриран SQL и криптиран transfer ISO. Отделната read-only TOC проверка не създаде трансферен носител.

Репетицията пази приложните и Auth записи, схемата, собствениците, правата и Storage metadata и файловете. От трансфера са изключени само съдържанието на cron.job, cron.job_run_details, vault.secrets и realtime.subscription. Тези записи могат да съдържат Production ключове, команди или състояние на клиентски сесии. Каноничният EFS backup ги пази. Репетицията няма Production connection настройки или пароли за PostgreSQL роли. Упражнението обхваща PostgreSQL и файловете, без активиране на Supabase Auth или Storage API.

След двете проверки стартирай scripts/recovery/prepare-restore.ps1 с параметрите Backup и ApprovedTransfer. Генерираните SQL и tar са в EFS. GnuPG подканя за еднократна локална парола. ISO съдържа само GPG ciphertext и restore скрипта. В Basic Session откачи setup носителя, монтирай transfer ISO чрез същия elevated Hyper-V helper с параметър -Transfer и изпълни:

    sudo umount /mnt && sudo mount -o ro /dev/sr0 /mnt && bash /mnt/restore.sh

Въведи транспортната парола само в конзолата. Скриптът сверява хешовете на SQL и файловете, възстановява с една PostgreSQL транзакция и сверява агрегатите, ACL/RLS, версиите и ключовите security функции. PostgreSQL 18 създаде dump-а. Съвместимостта на извлечения SQL с PostgreSQL 17 подлежи на самата репетиция. След PASS извади ISO, спри и заключи VM. [PostgreSQL backup compatibility](https://www.postgresql.org/docs/17/app-pgdump.html)
