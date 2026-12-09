param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Export', 'Build')]
    [string]$Action,
    [string]$Pack,
    [string]$FoundryModulePath,
    [string]$Image = 'ghcr.io/felddy/foundryvtt@sha256:e3bc0f6e4b23ab0c1fac4926441b85afd3834268ec62dc643435241891d44cb8'
)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$Manifest = Get-Content (Join-Path $Root 'module.json') -Raw | ConvertFrom-Json
$Entries = @($Manifest.packs | Where-Object { -not $Pack -or $_.name -eq $Pack })
if (-not $Entries.Count) { throw 'No matching packs in module.json.' }
if ($FoundryModulePath -and $Action -ne 'Export') { throw '-FoundryModulePath is only for Export.' }
$InputRoot = $Root
if ($FoundryModulePath) {
    $InputRoot = (Resolve-Path $FoundryModulePath).Path
    $Other = Get-Content (Join-Path $InputRoot 'module.json') -Raw | ConvertFrom-Json
    if ($Other.id -ne $Manifest.id) { throw 'Source module ID does not match repository.' }
}

# Validate all input packs before touching any existing output.
foreach ($Entry in $Entries) {
    if ($Entry.name -notmatch '^[a-zA-Z0-9_-]+$' -or $Entry.path -notmatch '^packs/[a-zA-Z0-9_-]+(?:/[a-zA-Z0-9_-]+)*$') {
        throw "Unsupported pack name or path: $($Entry.name) / $($Entry.path)"
    }
    if ($Action -eq 'Export') {
        $Db = Join-Path $InputRoot $Entry.path
        $Current = Join-Path $Db 'CURRENT'
        if (-not (Test-Path -LiteralPath $Current -PathType Leaf)) { throw "Missing CURRENT: $Db" }
        $Descriptor = (Get-Content -LiteralPath $Current -Raw).Trim()
        if ($Descriptor -notmatch '^MANIFEST-[0-9]+$' -or -not (Test-Path -LiteralPath (Join-Path $Db $Descriptor) -PathType Leaf)) {
            throw "Incomplete LevelDB: $Db / $Descriptor. Stop Foundry and copy the ENTIRE pack directory."
        }
    } else {
        $Source = Join-Path $Root "packs-source/$($Entry.name)"
        if (-not (Test-Path -LiteralPath $Source -PathType Container) -or -not @(Get-ChildItem -LiteralPath $Source -Filter '*.json' -File -Recurse).Count) {
            throw "Missing or empty JSON sources: $Source. Export first."
        }
    }
}

# Use the official CLI library bundled in the public image, not the server entrypoint.
# stdin avoids Windows native-command quoting problems with multiline JavaScript.
$Code = @'
import { compilePack, extractPack } from '/usr/local/lib/node_modules/@foundryvtt/foundryvtt-cli/index.mjs';
import { readdir, readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const [action, source, target] = process.argv.slice(2);
const options = { log: true, transformName: (doc, context) => `${context.documentType ?? 'Document'}_${doc._id}.json` };
async function readDocs(dir) {
    const docs = new Map();
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const filename = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            for (const [key, doc] of await readDocs(filename)) {
                assert(!docs.has(key), `Duplicate key: ${key}`);
                docs.set(key, doc);
            }
        } else if (entry.name.endsWith('.json')) {
            const doc = JSON.parse(await readFile(filename, 'utf8'));
            assert(typeof doc._key === 'string' && typeof doc._id === 'string' && doc._key.endsWith(`!${doc._id}`), `Invalid _key or _id: ${filename}`);
            assert(!docs.has(doc._key), `Duplicate key: ${doc._key}`);
            docs.set(doc._key, doc);
        }
    }
    return docs;
}
await mkdir(target, { recursive: true });
if (action === 'Export') {
    await extractPack(source, target, options);
    const docs = await readDocs(target);
    assert(docs.size, 'Empty extraction refused: existing sources will not be overwritten.');
    console.log(`Extracted ${docs.size} documents (including folders).`);
} else {
    const expected = await readDocs(source);
    assert(expected.size, 'Empty pack refused.');
    await compilePack(source, target, { recursive: true, log: true });
    const check = `${target}-check`;
    await mkdir(check, { recursive: true });
    await extractPack(target, check, options);
    const actual = await readDocs(check);
    assert.deepStrictEqual(actual, expected, 'Round-trip changed source documents.');
    console.log(`Verified ${actual.size} documents by round-trip.`);
}
'@

$StageName = '.packs-temp/' + [guid]::NewGuid().ToString('N')
$Stage = Join-Path $Root $StageName
$DockerUser = '0:0'
if ($env:OS -ne 'Windows_NT') { $DockerUser = "$(id -u):$(id -g)" }
New-Item -ItemType Directory -Path $Stage -Force | Out-Null
$Completed = $false
try {
    foreach ($Entry in $Entries) {
        $Name = $Entry.name
        $Work = Join-Path $Stage $Name
        New-Item -ItemType Directory -Path $Work | Out-Null
        if ($Action -eq 'Export') {
            # Opening LevelDB may modify its metadata; never open the original.
            Copy-Item -LiteralPath (Join-Path $InputRoot $Entry.path) -Destination (Join-Path $Work 'input') -Recurse -Force
            $ContainerSource = "/workspace/$StageName/$Name/input"
        } else {
            $ContainerSource = "/workspace/packs-source/$Name"
        }
        $ContainerTarget = "/workspace/$StageName/$Name/output"
        Write-Host "$Action $Name" -ForegroundColor Cyan
        $Code | docker run --rm -i --network none --user $DockerUser --mount "type=bind,source=$Root,target=/workspace" --entrypoint node $Image --input-type=module - $Action $ContainerSource $ContainerTarget
        if ($LASTEXITCODE -ne 0) { throw "Docker conversion failed: $Name" }
    }
    # All conversions succeeded. Replace complete directories, not individual files.
    foreach ($Entry in $Entries) {
        $Work = Join-Path $Stage $Entry.name
        $Target = if ($Action -eq 'Export') { Join-Path $Root "packs-source/$($Entry.name)" } else { Join-Path $Root $Entry.path }
        $Backup = Join-Path $Work 'previous'
        New-Item -ItemType Directory -Path (Split-Path -Parent $Target) -Force | Out-Null
        if (Test-Path -LiteralPath $Target) { Move-Item -LiteralPath $Target -Destination $Backup }
        try {
            Move-Item -LiteralPath (Join-Path $Work 'output') -Destination $Target
        } catch {
            if (Test-Path -LiteralPath $Backup) { Move-Item -LiteralPath $Backup -Destination $Target }
            throw
        }
    }
    $Completed = $true
    Write-Host 'Completed successfully.' -ForegroundColor Green
} finally {
    # On a filesystem error retain staging/backups for manual recovery.
    if ($Completed) { Remove-Item -LiteralPath $Stage -Recurse -Force }
    else { Write-Warning "Staging retained for inspection: $Stage" }
}
