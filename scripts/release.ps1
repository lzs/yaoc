# Explicit release tasks; source stays in this checkout and build products stay local.
[CmdletBinding(SupportsShouldProcess = $true)]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateSet('BuildOfficial', 'PackageStore', 'Verify', 'NextVersion')]
    [string]$Action,
    [string]$BuildRoot = $(if ($env:YAOC_BUILD_ROOT) { $env:YAOC_BUILD_ROOT } else { Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Builds\yaoc' }),
    [string]$SigningKeyPath = $env:YAOC_TAURI_KEY_PATH,
    [string]$CertificateThumbprint = $env:YAOC_AUTHENTICODE_THUMBPRINT,
    [switch]$GitHubOnly,
    [string]$ArtifactsPath
)
$ErrorActionPreference = 'Stop'
$sourceRoot = [IO.Path]::GetFullPath((Split-Path $PSScriptRoot -Parent)).TrimEnd('\')
$BuildRoot = [IO.Path]::GetFullPath($BuildRoot).TrimEnd('\')
if ($BuildRoot.StartsWith('\\') -or ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($BuildRoot))).DriveType -ne 'Fixed') {
    throw 'BuildRoot must be on a local fixed drive.'
}
if ($BuildRoot -eq $sourceRoot -or $BuildRoot.StartsWith($sourceRoot + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'BuildRoot must be outside the source checkout.'
}
if ($Action -ne 'BuildOfficial' -and !(Test-Path -LiteralPath (Join-Path $BuildRoot '.yaoc-build-workspace'))) {
    throw 'Build the local workspace first using build-local.ps1 or release.ps1 BuildOfficial.'
}
if ($GitHubOnly -and $Action -eq 'PackageStore') { throw 'PackageStore cannot use -GitHubOnly.' }
if ($ArtifactsPath -and $Action -ne 'Verify') { throw 'ArtifactsPath applies only to Verify.' }
if (!$PSCmdlet.ShouldProcess('YAOC release workflow', $Action)) { return }

function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed; later steps were not run." }
}
function Sync-ReleaseTools {
    foreach ($file in @('verify-release.cjs', 'github-release-files.cjs', 'start-next-version.cjs', 'sync-version.cjs', 'windows-signing.cjs')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination (Join-Path $BuildRoot "scripts\$file") -Force
    }
    Copy-Item -LiteralPath (Join-Path $sourceRoot 'src-tauri/windows/msix-store.json') -Destination (Join-Path $BuildRoot 'src-tauri/windows/msix-store.json') -Force
}
function Save-VerifiedRelease {
    $directory = if ($ArtifactsPath) { [IO.Path]::GetFullPath($ArtifactsPath) } else { Join-Path $BuildRoot 'release' }
    if ($directory.StartsWith('\\') -or ([IO.DriveInfo]::new([IO.Path]::GetPathRoot($directory))).DriveType -ne 'Fixed') {
        throw 'Release artifacts and snapshots must stay on a local fixed drive.'
    }
    $arguments = @((Join-Path $BuildRoot 'scripts/verify-release.cjs'), $directory)
    if ($GitHubOnly) { $arguments += '--github-only' }
    # Existing snapshots only need verification, not another nested snapshot.
    if (!(Test-Path -LiteralPath (Join-Path $directory 'release-info.json'))) { $arguments += '--snapshot' }
    Invoke-Checked 'node' $arguments
}

switch ($Action) {
    'BuildOfficial' {
        if (!$SigningKeyPath) { $SigningKeyPath = Read-Host 'Existing Tauri updater private key file (outside the checkout and build workspace)' }
        $key = [IO.Path]::GetFullPath($SigningKeyPath)
        foreach ($directory in @($sourceRoot, $BuildRoot)) {
            if ($key.StartsWith($directory + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Keep the signing identity outside the source and build workspaces.' }
        }
        if (!(Test-Path -LiteralPath $key -PathType Leaf) -or !(Test-Path -LiteralPath ($key + '.pub') -PathType Leaf)) {
            throw 'The existing Tauri private key and its .pub file are both required.'
        }
        $names = @('YAOC_UPDATER_PUBLIC_KEY', 'TAURI_SIGNING_PRIVATE_KEY', 'TAURI_SIGNING_PRIVATE_KEY_PASSWORD')
        $previous = @{}
        foreach ($name in $names) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
        $password = $null
        try {
            $env:YAOC_UPDATER_PUBLIC_KEY = (Get-Content -LiteralPath ($key + '.pub') -Raw).Trim()
            $env:TAURI_SIGNING_PRIVATE_KEY = $key
            $password = Read-Host 'Tauri updater key password' -AsSecureString
            $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = [System.Net.NetworkCredential]::new('', $password).Password
            $arguments = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'build-local.ps1'), '-Channel', 'Official', '-Sign', '-ReleaseChecks', '-BuildRoot', $BuildRoot)
            if (!$GitHubOnly) { $arguments += '-Msix' }
            if ($CertificateThumbprint) { $arguments += @('-CertificateThumbprint', $CertificateThumbprint) }
            $hostExecutable = Join-Path $PSHOME $(if ($PSVersionTable.PSEdition -eq 'Core') { 'pwsh.exe' } else { 'powershell.exe' })
            $previousModulePath = $env:PSModulePath
            try {
                $env:PSModulePath = (Join-Path $PSHOME 'Modules') + ';' + $env:PSModulePath
                Invoke-Checked $hostExecutable $arguments
            } finally { $env:PSModulePath = $previousModulePath }
        } finally {
            foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
            if ($password) { $password.Dispose() }
        }
        Sync-ReleaseTools
        Save-VerifiedRelease
    }
    'PackageStore' {
        Sync-ReleaseTools
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'package-msix.cjs') -Destination (Join-Path $BuildRoot 'scripts/package-msix.cjs') -Force
        Push-Location $BuildRoot
        try {
            $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
            if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'PackageStore requires an existing official build, not Canary or Beta.' }
            Invoke-Checked 'npm.cmd' @('run', 'package:msix')
        } finally { Pop-Location }
        Save-VerifiedRelease
    }
    'Verify' {
        Sync-ReleaseTools
        Save-VerifiedRelease
    }
    'NextVersion' {
        Sync-ReleaseTools
        Invoke-Checked 'node' @((Join-Path $BuildRoot 'scripts/start-next-version.cjs'), $sourceRoot, $BuildRoot)
    }
}
