# Runs every test suite with code coverage, then prints the coverage per project and the lines
# no test fully exercises (a line counts as covered if any test project covers it).
# .NET results go to TestResults/<timestamp>/, the web app's coverage to web/coverage/gameboard/ (index.html),
# the end to end report to e2e/playwright-report/ and the logs of its test servers to e2e/server-logs/.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# Runs a command, and stops the script with its exit code when it fails.
function Invoke-Checked([string]$command, [string[]]$arguments) {
    & $command @arguments
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

# Installs the packages of a Node project on the first run (and after a clean checkout).
function Install-NodePackages([string]$folder) {
    if (-not (Test-Path (Join-Path $folder 'node_modules'))) {
        Push-Location $folder
        Invoke-Checked npm @('ci')
        Pop-Location
    }
}

$results = Join-Path 'TestResults' (Get-Date -Format 'yyyyMMdd-HHmmss')
Invoke-Checked dotnet @('test', '--collect:XPlat Code Coverage', '--results-directory', $results)

# Web app: the unit tests with coverage, then the production build the end to end tests run against
Install-NodePackages 'web'
Push-Location web
Invoke-Checked npx @('ng', 'test', '--watch=false', '--coverage')
Invoke-Checked npm @('run', 'build')
Pop-Location

# End to end: the built web app on the server built by dotnet test, in Microsoft Edge (Playwright runs the tests
# without checking their types, so they are checked first). Two servers: the shared one, and one for the first run.
Install-NodePackages 'e2e'
Push-Location e2e
$env:GAMEBOARD_E2E_NO_BUILD = '1'
try {
    Invoke-Checked npx @('tsc', '-p', '.')
    Invoke-Checked npx @('playwright', 'test')
} finally {
    # Also when the tests fail: a later "npx playwright test" in the same window must build the server again
    Remove-Item Env:GAMEBOARD_E2E_NO_BUILD
    Pop-Location
}

# file -> line -> $true when fully covered (hit, and every branch taken) in at least one report
$lines = @{}
$reports = @(Get-ChildItem $results -Recurse -Filter coverage.cobertura.xml) + @(Get-Item 'web/coverage/gameboard/cobertura-coverage.xml')
foreach ($report in $reports) {
    [xml]$xml = Get-Content $report.FullName
    $roots = @($xml.coverage.sources.source)
    foreach ($class in $xml.coverage.packages.package.classes.class) {
        # Reports name files relative to different roots: resolve them to a path relative to the repository
        $path = $roots | ForEach-Object { Join-Path $_ $class.filename } | Where-Object { Test-Path $_ } | Select-Object -First 1
        if (-not $path -or $path -like '*\obj\*') { continue } # generated code
        $file = Resolve-Path -Relative $path
        if (-not $lines.ContainsKey($file)) { $lines[$file] = @{} }
        foreach ($line in $class.lines.line) {
            $covered = $line.hits -ne '0' -and (-not $line.'condition-coverage' -or $line.'condition-coverage' -like '100%*')
            $number = [int]$line.number
            $lines[$file][$number] = $lines[$file][$number] -or $covered
        }
    }
}

$total = 0; $missed = 0
foreach ($file in $lines.Keys | Sort-Object) {
    $uncovered = @($lines[$file].GetEnumerator() | Where-Object { -not $_.Value } | ForEach-Object { $_.Key } | Sort-Object)
    $total += $lines[$file].Count
    $missed += $uncovered.Count
    if ($uncovered.Count -gt 0) { Write-Host ("{0}: lines {1}" -f $file, ($uncovered -join ', ')) }
}
Write-Host ("Coverage: {0} of {1} lines fully covered ({2:P1})" -f ($total - $missed), $total, (($total - $missed) / [math]::Max($total, 1)))
