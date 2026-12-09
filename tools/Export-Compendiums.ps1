param([string]$Pack, [string]$FoundryModulePath)
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'Compendiums.ps1') -Action Export @PSBoundParameters
