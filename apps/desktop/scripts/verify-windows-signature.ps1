param([switch]$ArtifactSigning)
$ErrorActionPreference = "Stop"

$releaseDir = Join-Path $PSScriptRoot "..\release"
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot "..\package.json") -Raw | ConvertFrom-Json).version
$installer = Join-Path $releaseDir "DoodleNote-$version-setup.exe"
$app = Join-Path $releaseDir "win-unpacked\DoodleNote.exe"

. "$PSScriptRoot/windows-signature-policy.ps1"
# Resolve the installed SDK directly, independent of the working directory.
$kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
$tool = Get-ChildItem -LiteralPath $kits -Directory |
  Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' } |
  Sort-Object { [version]$_.Name } -Descending |
  ForEach-Object { Join-Path $_.FullName 'x64/signtool.exe' } |
  Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
  Select-Object -First 1
if (-not $tool) { throw 'Install Windows SDK x64 SignTool to verify Windows signatures.' }
Assert-DoodleNoteSignatures -Files @($installer, $app) -SignTool $tool -ArtifactSigning:$ArtifactSigning
