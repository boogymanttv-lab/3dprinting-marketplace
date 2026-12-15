[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('004c-01','004c-02','004c-03')][string]$Migration,
    [string]$Config = (Join-Path ([Environment]::GetFolderPath('UserProfile')) '.3dprintingbg-production.env'),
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

$sqlFile = Join-Path $PSScriptRoot "..\supabase\production\${Migration}-live-billing.sql"
if ($Migration -eq '004c-02') { $sqlFile = Join-Path $PSScriptRoot '..\supabase\production\004c-02-stock-and-notifications.sql' }
if ($Migration -eq '004c-03') { $sqlFile = Join-Path $PSScriptRoot '..\supabase\production\004c-03-email-and-finance.sql' }
if ($Migration -eq '004c-01') { $sqlFile = Join-Path $PSScriptRoot '..\supabase\production\004c-01-live-billing.sql' }

$resolvedSql = (Resolve-Path -LiteralPath $sqlFile).Path
$certificate = ''
if ($RootCertificate) { $certificate = (Get-Item -LiteralPath $RootCertificate).FullName }

& node (Join-Path $PSScriptRoot 'production-migrate.mjs') $resolvedSql $configFile.FullName $certificate
exit $LASTEXITCODE
