param([string]$Pack)
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'Compendiums.ps1') -Action Build @PSBoundParameters
