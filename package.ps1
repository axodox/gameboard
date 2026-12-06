# Builds the MSIX package of the desktop app (the website, the tray icon and the settings window) into artifacts/:
# the web app, then the app with the Windows App SDK and .NET in it, signed with the "CN=Gameboard" code signing
# certificate of the current user (made on the first run, self-signed).
#
#   ./package.ps1                  # for this computer's processor
#   ./package.ps1 -Platform arm64  # or x64
#   ./package.ps1 -BuildNumber 42  # version 1.0.42 (CI builds use their run number, so each installs over the last)
#
# Installing it on a computer: see "Installing the desktop app" in plan.md (the certificate must be trusted first).
param(
    [ValidateSet('x64', 'arm64')]
    [string]$Platform = $(if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }),

    # The last part of the version (each part of a package version is at most 65535)
    [ValidateRange(0, 65535)]
    [int]$BuildNumber = 0
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# The subject must be the Publisher of src/Gameboard.Desktop/Package.appxmanifest
$subject = 'CN=Gameboard'
$artifacts = Join-Path $PSScriptRoot 'artifacts'

# Runs a command, and stops the script with its exit code when it fails.
function Invoke-Checked([string]$command, [string[]]$arguments) {
    & $command @arguments
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

# The web app, which the package serves from wwwroot
Push-Location web
if (-not (Test-Path 'node_modules')) { Invoke-Checked npm @('ci') }
Invoke-Checked npm @('run', 'build')
Pop-Location

# The signing certificate: the newest valid one of the user, or a new one (valid for 5 years)
$certificate = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert |
    Where-Object { $_.Subject -eq $subject -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date).AddDays(30) } |
    Sort-Object NotAfter -Descending | Select-Object -First 1
if (-not $certificate) {
    Write-Host "Creating the code signing certificate '$subject' in Cert:\CurrentUser\My"
    $certificate = New-SelfSignedCertificate -Type CodeSigningCert -Subject $subject -FriendlyName 'Gameboard package signing' `
        -CertStoreLocation Cert:\CurrentUser\My -KeyUsage DigitalSignature -NotAfter (Get-Date).AddYears(5) `
        -TextExtension @('2.5.29.19={text}')
}

New-Item -ItemType Directory -Force $artifacts | Out-Null
Invoke-Checked dotnet @(
    'publish', 'src/Gameboard.Desktop', '-c', 'Release', '-r', "win-$Platform", "-p:Platform=$Platform",
    '-p:WindowsPackageType=MSIX', "-p:BuildNumber=$BuildNumber", '-p:GenerateAppxPackageOnBuild=true', '-p:AppxBundle=Never',
    '-p:UapAppxPackageBuildMode=SideloadOnly', '-p:AppxSymbolPackageEnabled=false', '-p:AppxPackageSigningEnabled=true',
    "-p:PackageCertificateThumbprint=$($certificate.Thumbprint)", "-p:AppxPackageDir=$artifacts\")

# Next to the package: its certificate (.cer) and Install.ps1, which trusts the certificate (asking for administrator
# rights once) and installs the package
$package = Get-ChildItem $artifacts -Recurse -Filter 'Gameboard.Desktop_*.msix' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
Write-Host "Package: $($package.FullName)"
Write-Host "Install it with: powershell -ExecutionPolicy Bypass -File `"$(Join-Path $package.DirectoryName 'Install.ps1')`""
