param(
 [Parameter(Mandatory)][string]$Backup,
 [switch]$ApprovedTransfer
)
$ErrorActionPreference='Stop'
$root='D:\printingbg-recovery'
$backupItem=Get-Item -LiteralPath $Backup
if ($backupItem.FullName -notmatch '^D:\\printingbg-recovery\\backups\\post-security-\d{8}-\d{6}$' -or
    -not ($backupItem.Attributes -band [IO.FileAttributes]::Encrypted) -or
    ($backupItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw 'Expected fresh EFS backup on D:'}
$archive=Join-Path $Backup 'database.dump'
$db=Get-Content -Raw -LiteralPath (Join-Path $Backup 'database-manifest.json') | ConvertFrom-Json
$files=Get-Content -Raw -LiteralPath (Join-Path $Backup 'storage-manifest.json') | ConvertFrom-Json
if($db.project -ne 'gyzjiwuaczfjrkztwjzm' -or $files.project -ne $db.project -or
   (Get-FileHash -LiteralPath $archive).Hash -ne $db.sha256 -or $files.verifiedHashes -ne $db.counts.storage_objects -or
   $files.changed -or $files.removed -or $files.added){throw 'Backup identity, digest or Storage consistency check failed'}
$pg='C:\Users\welle\AppData\Local\3DPrintingBG\pg18-client\pg_restore.exe'
$entries=@(& $pg --list $archive 2>$null)
if($LASTEXITCODE -ne 0){throw 'PostgreSQL archive catalog read failed'}
if($entries -match '^\d+;\s+\d+\s+\d+\s+(SUBSCRIPTION|USER MAPPING|FOREIGN SERVER|FOREIGN DATA WRAPPER|FOREIGN TABLE)\s'){
 throw 'Archive has a potentially credential-bearing foreign object. Review before rehearsal.'
}
$omit='^\d+;\s+\d+\s+\d+\s+TABLE DATA\s+(cron\s+\S+|vault\s+secrets|realtime\s+subscription)\s'
$excluded=@($entries | Where-Object {$_ -match $omit})
if($excluded.Count -ne 4){throw 'Unexpected managed configuration entries. Review before rehearsal.'}
if(-not $ApprovedTransfer){
 [ordered]@{result='PASS';tocControlRowsExcluded=$excluded.Count;transferCreated=$false} | ConvertTo-Json -Compress
 return
}
$hostEvidence=Get-Content -Raw -LiteralPath (Join-Path $root 'vm-setup-host.json') | ConvertFrom-Json
if($hostEvidence.result -ne 'PASS' -or $hostEvidence.connectedAdapters -ne 0 -or $hostEvidence.guestFileCopy -ne $false){
 throw 'Verified host isolation is required first'
}
$stage=Join-Path $Backup 'rehearsal-prepared'
$optical=Join-Path $root 'transfer-encrypted'
if((Test-Path -LiteralPath $stage) -or (Test-Path -LiteralPath $optical)){throw 'Existing transfer artifact path'}
New-Item -ItemType Directory -Path $stage,$optical | Out-Null
if(-not ((Get-Item -LiteralPath $stage).Attributes -band [IO.FileAttributes]::Encrypted)){throw 'EFS staging directory required'}
$list=Join-Path $stage 'toc.list'
[IO.File]::WriteAllLines($list, [string[]]@($entries | Where-Object {$_ -notmatch $omit}), [Text.UTF8Encoding]::new($false))
$sql=Join-Path $stage 'database.sql'
& $pg --exit-on-error --use-list $list --file $sql $archive 2>$null
if($LASTEXITCODE -ne 0){throw 'Filtered restore script generation failed'}
if(-not ((Get-Item -LiteralPath $sql).Attributes -band [IO.FileAttributes]::Encrypted)){throw 'SQL staging encryption failed'}
[ordered]@{sourceArchiveSha256=$db.sha256;sqlSha256=(Get-FileHash -LiteralPath $sql).Hash.ToLowerInvariant();
 omitted=@('cron.job','cron.job_run_details','vault.secrets','realtime.subscription');mode='isolated-maintenance'} |
 ConvertTo-Json | Set-Content -LiteralPath (Join-Path $stage 'REHEARSAL-MANIFEST.json') -Encoding utf8
$tar=Join-Path $stage 'rehearsal.tar'
& tar.exe -cf $tar -C $stage database.sql REHEARSAL-MANIFEST.json -C $Backup database-manifest.json storage-manifest.json storage
if($LASTEXITCODE -ne 0){throw 'EFS transfer staging failed'}
if(-not ((Get-Item -LiteralPath $tar).Attributes -band [IO.FileAttributes]::Encrypted)){throw 'Staging tar encryption failed'}
$gnupg=Join-Path $stage 'gnupg'
New-Item -ItemType Directory -Path $gnupg | Out-Null
$gpg='C:\Program Files\Git\usr\bin\gpg.exe'
& $gpg --no-options --homedir $gnupg --symmetric --cipher-algo AES256 --s2k-digest-algo SHA512 --force-mdc --no-symkey-cache --output (Join-Path $optical 'rehearsal.tar.gpg') $tar
if($LASTEXITCODE -ne 0){throw 'Encryption did not complete'}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'restore.sh') -Destination $optical
& (Join-Path $PSScriptRoot 'make-iso.ps1') -Contents $optical -Iso (Join-Path $root 'printingbg-recovery-transfer.iso')
# Plaintext intermediates were written only to EFS. The original backup stays intact.
Remove-Item -LiteralPath $sql,$tar
