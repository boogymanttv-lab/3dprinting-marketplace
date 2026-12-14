[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('database','stripe','backup')][string]$Mode,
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

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path.TrimEnd('') + ''
if ($configFile.FullName.StartsWith($repo, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Production configuration must be outside the repository.'
}

$directory = ''
if ($Mode -eq 'backup') {
    if (-not $BackupDirectory -or -not (Test-Path -LiteralPath $BackupDirectory -PathType Container)) {
        throw 'Pre-create a fresh, private EFS-encrypted directory outside Git and cloud sync.'
    }
    $target = Get-Item -Force -LiteralPath $BackupDirectory
    Assert-LocalPath $target
    Assert-Private $target
    if (($target.FullName.TrimEnd('') + '').StartsWith($repo, [StringComparison]::OrdinalIgnoreCase) -or
        -not ($target.Attributes -band [IO.FileAttributes]::Encrypted) -or
        @(Get-ChildItem -Force -LiteralPath $target.FullName).Count -ne 0) {
        throw 'Backup requires an empty EFS-encrypted directory outside the repository.'
    }
    $directory = $target.FullName
}

$certificate = ''
if ($RootCertificate) { $certificate = (Get-Item -LiteralPath $RootCertificate).FullName }
& node (Join-Path $PSScriptRoot 'production-launch-readonly.mjs') $Mode $configFile.FullName $directory $certificate
exit $LASTEXITCODE
