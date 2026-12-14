[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('database','stripe','backup','evidence','reconcile-storage')][string]$Mode,
    [string]$Config = (Join-Path ([Environment]::GetFolderPath('UserProfile')) '.3dprintingbg-production.env'),
    [string]$BackupDirectory,
    [string]$RootCertificate
)
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$trusted = @($identity.User.Value, 'S-1-5-18', 'S-1-5-32-544')

function Assert-Private($item) {
    $acl = Get-Acl -LiteralPath $item.FullName
    $owner = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
    if ($owner -notin $trusted) { throw 'Unexpected owner on protected path.' }
    foreach ($rule in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
        if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Value -notin $trusted) {
            throw 'Access is granted to a principal outside the user, SYSTEM, or Administrators.'
        }
    }
}

function Assert-LocalPath($item) {
    $entry = $item
    while ($null -ne $entry) {
        if (($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            $entry.Name -match '^(OneDrive|Dropbox|Google Drive|iCloudDrive)( |$)') {
            throw 'Reparse points and known sync directories are disallowed.'
        }
        $entry = if ($entry -is [IO.FileInfo]) { $entry.Directory } else { $entry.Parent }
    }
}

if (-not (Test-Path -LiteralPath $Config -PathType Leaf)) {
    throw 'The separate Production configuration file was not found.'
}
$configFile = Get-Item -Force -LiteralPath $Config
Assert-LocalPath $configFile
Assert-Private $configFile

$separator = [IO.Path]::DirectorySeparatorChar
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path.TrimEnd($separator) + $separator
if ($configFile.FullName.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Production configuration must be outside the repository.'
}

$directory = ''
if ($Mode -in @('backup','evidence','reconcile-storage')) {
    if (-not $BackupDirectory -or -not (Test-Path -LiteralPath $BackupDirectory -PathType Container)) {
        throw 'Pre-create a fresh, private EFS-encrypted directory outside Git and cloud sync.'
    }
    $target = Get-Item -Force -LiteralPath $BackupDirectory
    Assert-LocalPath $target
    Assert-Private $target
    if (($target.FullName.TrimEnd($separator) + $separator).StartsWith($repo, [StringComparison]::OrdinalIgnoreCase) -or
        -not ($target.Attributes -band [IO.FileAttributes]::Encrypted)) {
        throw 'Backup requires an EFS-encrypted directory outside the repository.'
    }
    if ($Mode -eq 'backup' -and @(Get-ChildItem -Force -LiteralPath $target.FullName).Count -ne 0) {
        throw 'A new database backup requires an empty directory.'
    }
    if ($Mode -in @('evidence','reconcile-storage')) {
        $required = @('database.dump','database-manifest.json','storage-snapshot.json')
        if ($Mode -eq 'reconcile-storage') { $required += 'storage-manifest.json' }
        foreach ($file in $required) {
            $item = Get-Item -LiteralPath (Join-Path $target.FullName $file)
            Assert-LocalPath $item
            Assert-Private $item
            if (-not ($item.Attributes -band [IO.FileAttributes]::Encrypted)) {
                throw 'Backup evidence requires the encrypted database and snapshot files.'
            }
        }
        if ($Mode -eq 'reconcile-storage') {
            $objects = Get-Item -LiteralPath (Join-Path $target.FullName 'storage')
            Assert-LocalPath $objects
            Assert-Private $objects
            if (-not ($objects.Attributes -band [IO.FileAttributes]::Encrypted)) {
                throw 'Storage reconciliation requires an encrypted objects directory.'
            }
        }
    }
    $probe = Join-Path $target.FullName ('.efs-probe-' + [guid]::NewGuid())
    New-Item -ItemType File -Path $probe | Out-Null
    try {
        if (-not ((Get-Item -LiteralPath $probe).Attributes -band [IO.FileAttributes]::Encrypted)) {
            throw 'New files do not inherit EFS encryption.'
        }
    } finally {
        Remove-Item -LiteralPath $probe
    }
    $directory = $target.FullName
}

$certificate = ''
if ($RootCertificate) { $certificate = (Get-Item -LiteralPath $RootCertificate).FullName }
& node (Join-Path $PSScriptRoot 'production-launch-readonly.mjs') $Mode $configFile.FullName $directory $certificate
exit $LASTEXITCODE
