<#
.SYNOPSIS
    Builds the engine folder of a program whose window is not made here (SAEngine Hub): a
    self-contained Python with the program's part of the backend.

.DESCRIPTION
        python scripts\split\assemble.py --program hub --out <tree>
        powershell -ExecutionPolicy Bypass -File scripts\installer\build-engine.ps1 -Tree <tree> -OutDir <folder>

    Makes in <OutDir>:
      engine\python\python.exe        CPython with the packages of the tree's python\pyproject.toml,
                                      compiled bytecode included (bundle-python.ps1)
      engine\LICENSE.txt              the AGPL-3.0
      engine\THIRD_PARTY_NOTICES.txt  the source offer, and every package with its licence
      <name>-<version>-third-party-sources\
                                      the sources of the copyleft packages, to publish next to the
                                      program's setup (only when it ships any)
    The Hub takes the folder with: npm run pack -- --engine <OutDir>\engine --sample <project>

    -OutDir and -WorkDir must be missing, empty or made by an earlier run: folders in them are
    replaced.
.PARAMETER Tree
    The assembled tree of the program.
.PARAMETER OutDir
    Where to put the result, outside the tree.
.PARAMETER WorkDir
    Downloads and intermediate files. Defaults to <OutDir>\work.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Tree,
    [Parameter(Mandatory = $true)][string]$OutDir,
    [string]$WorkDir
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$Tree = (Resolve-Path -LiteralPath $Tree).Path.TrimEnd('\')
$OutDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutDir).TrimEnd('\')
if (-not $WorkDir) { $WorkDir = Join-Path $OutDir 'work' }
$WorkDir = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($WorkDir).TrimEnd('\')
$programFile = Join-Path $Tree 'program.json'
if (-not (Test-Path -LiteralPath $programFile)) { throw "$Tree is not the tree of a program (scripts\split\assemble.py makes one)." }
$program = Get-Content -LiteralPath $programFile -Raw -Encoding UTF8 | ConvertFrom-Json
$split = Get-Content -LiteralPath (Join-Path $Tree 'split.json') -Raw -Encoding UTF8 | ConvertFrom-Json

# bundle-python.ps1 deletes python\ and src\ in the work folder, so that one is checked as well. The
# default one lies in -OutDir, whose own marker covers it.
$marker = '.saengine-engine'
$folders = @($OutDir)
if ($WorkDir -ne (Join-Path $OutDir 'work')) { $folders += $WorkDir }
foreach ($folder in $folders) {
    if ((Test-Path -LiteralPath $folder) -and (Get-ChildItem -LiteralPath $folder -Force | Select-Object -First 1) -and -not (Test-Path -LiteralPath (Join-Path $folder $marker))) {
        throw "Refusing to write in ${folder}: it is not empty and was not made by this script."
    }
}
$null = New-Item -ItemType Directory -Path $OutDir, $WorkDir -Force
foreach ($folder in $folders) {
    Set-Content -LiteralPath (Join-Path $folder $marker) -Value 'Made by scripts\installer\build-engine.ps1.' -Encoding ascii
}

& (Join-Path $PSScriptRoot 'bundle-python.ps1') -RepoRoot $Tree -WorkDir $WorkDir

$engine = Join-Path $OutDir 'engine'
$python = Join-Path $engine 'python'
$null = New-Item -ItemType Directory -Path $engine -Force
& robocopy.exe (Join-Path $WorkDir 'python') $python /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying the bundled Python failed (robocopy exit code $LASTEXITCODE)." }
$global:LASTEXITCODE = 0
Copy-Item -LiteralPath (Join-Path $Tree 'LICENSE') -Destination (Join-Path $engine 'LICENSE.txt') -Force

$version = $program.version
if ($split.source.modified) { $version = "$version-local" }
$sourcesName = "$($program.name.Replace(' ', '-'))-$version-third-party-sources"
& (Join-Path $python 'python.exe') -I -B (Join-Path $PSScriptRoot 'write_notices.py') `
    --out (Join-Path $engine 'THIRD_PARTY_NOTICES.txt') --version $version --tree $Tree `
    --python-license (Join-Path $python 'LICENSE.txt') `
    --copyleft-sources (Join-Path $PSScriptRoot 'copyleft-sources.json') --sources-name $sourcesName
if ($LASTEXITCODE -ne 0) { throw "Writing the notices failed (exit code $LASTEXITCODE)." }
& (Join-Path $PSScriptRoot 'fetch-sources.ps1') -RepoRoot $Tree -CacheDir (Join-Path $WorkDir 'cache\sources') `
    -OutDir (Join-Path $OutDir $sourcesName) -SitePackages (Join-Path $python 'Lib\site-packages')

$size = (Get-ChildItem -LiteralPath $engine -Recurse -File -Force | Measure-Object -Property Length -Sum).Sum
Write-Host ('{0} engine {1}: {2} ({3:N0} MB)' -f $program.name, $version, $engine, ($size / 1MB))
