# Runs every test suite with code coverage, then prints the coverage per project and the lines
# no test fully exercises (a line counts as covered if any test project covers it).
# Results go to TestResults/<timestamp>/.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$results = Join-Path 'TestResults' (Get-Date -Format 'yyyyMMdd-HHmmss')
dotnet test --collect:"XPlat Code Coverage" --results-directory $results
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# file -> line -> $true when fully covered (hit, and every branch taken) in at least one report
$lines = @{}
foreach ($report in Get-ChildItem $results -Recurse -Filter coverage.cobertura.xml) {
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
