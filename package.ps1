# Builds the MSIX package of the desktop app (the website, the tray icon and the settings window) into artifacts/:
# the app with the web app (built first when it changed, see src/WebApp.targets), the Windows App SDK and .NET in
# it, signed with the "CN=Gameboard" code signing certificate of the current user (made on the first run, self-signed).
#
#   ./package.ps1                  # for this computer's processor
#   ./package.ps1 -Platform arm64  # or x64
#   ./package.ps1 -BuildNumber 42  # version 1.0.42 (CI builds use their run number, so each installs over the last)
#   ./package.ps1 -Bundle          # after building both platforms with the same -BuildNumber: one .msixbundle of both
#
# Installing it on a computer: see "Installing the desktop app" in plan.md (the certificate must be trusted first).
param(
    [ValidateSet('x64', 'arm64')]
    [string]$Platform = $(if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }),

    # The last part of the version (each part of a package version is at most 65535)
    [ValidateRange(0, 65535)]
    [int]$BuildNumber = 0,

    # Instead of building: bundles the x64 and arm64 packages of this build number, already in artifacts/, into one
    # .msixbundle (installs on either processor), in a folder with its certificate and Install.ps1, and a zip of it
    [switch]$Bundle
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

# The newest tool of the Windows 10/11 SDK (makeappx.exe, signtool.exe); the SDK comes with Visual Studio and the
# GitHub Windows runners
function Get-SdkTool([string]$name) {
    $tool = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\$name" -ErrorAction SilentlyContinue |
        Sort-Object { [version]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
    if (-not $tool) { throw "$name not found: install the Windows SDK." }
    $tool.FullName
}

if ($Bundle) {
    $version = "1.0.$BuildNumber.0"
    $packages = foreach ($platform in 'x64', 'arm64') {
        $package = Join-Path $artifacts "Gameboard.Desktop_${version}_${platform}_Test\Gameboard.Desktop_${version}_$platform.msix"
        if (-not (Test-Path $package)) { throw "Missing ${package}: run ./package.ps1 -Platform $platform -BuildNumber $BuildNumber first." }
        # Windows only installs a bundle whose packages are signed like the bundle itself
        $signer = (Get-AuthenticodeSignature $package).SignerCertificate
        if ($signer.Thumbprint -ne $certificate.Thumbprint) {
            throw "$package is not signed with the certificate $($certificate.Thumbprint) the bundle is signed with."
        }
        Get-Item $package
    }

    # The folder people download: the bundle, its certificate, and Visual Studio's Install.ps1 (from a package folder),
    # which installs the certificate and the .msixbundle it finds next to it
    $folder = Join-Path $artifacts "Gameboard_${version}_Test"
    Remove-Item $folder -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory $folder | Out-Null
    $source = $packages[0].DirectoryName
    Copy-Item (Join-Path $source 'Install.ps1'), (Join-Path $source 'Add-AppDevPackage.ps1') $folder
    Copy-Item (Join-Path $source 'Add-AppDevPackage.resources') $folder -Recurse
    Export-Certificate -Cert $certificate -FilePath (Join-Path $folder "Gameboard_$version.cer") | Out-Null

    # makeappx bundles every package of a folder
    $staging = Join-Path $artifacts 'bundle-staging'
    Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory $staging | Out-Null
    $packages | Copy-Item -Destination $staging
    $bundlePath = Join-Path $folder "Gameboard_$version.msixbundle"
    try {
        Invoke-Checked (Get-SdkTool 'makeappx.exe') @('bundle', '/d', $staging, '/p', $bundlePath, '/bv', $version, '/o')
    } finally {
        Remove-Item $staging -Recurse -Force
    }
    Invoke-Checked (Get-SdkTool 'signtool.exe') @(
        'sign', '/fd', 'SHA256', '/s', 'My', '/sha1', $certificate.Thumbprint, $bundlePath)

    $zip = Join-Path $artifacts "Gameboard_$version.zip"
    Compress-Archive -Path (Join-Path $folder '*') -DestinationPath $zip -Force
    Write-Host "Bundle: $bundlePath"
    Write-Host "Zip of its folder: $zip"
    Write-Host "Install it with: powershell -ExecutionPolicy Bypass -File `"$(Join-Path $folder 'Install.ps1')`""
    exit 0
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
