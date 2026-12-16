# Desktop-first (INFRA-0008): основной frontend — интегрированная оболочка
# Alpha 8 (dist-shell/shell.html). Автономный dist/index.html — только контроль.
param([string]$Html = (Join-Path $PSScriptRoot '../../dist-shell/shell.html'), [switch]$PrepareOnly)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$source = (Resolve-Path -LiteralPath $Html).Path
if ([IO.Path]::GetExtension($source) -ne '.html') { throw 'Expected an existing HTML build.' }
$target = Join-Path $here 'dist/index.html'
New-Item -ItemType Directory -Path (Split-Path $target) -Force | Out-Null
Copy-Item -LiteralPath $source -Destination $target -Force
if ((Get-FileHash -LiteralPath $source).Hash -ne (Get-FileHash -LiteralPath $target).Hash) { throw 'Copy verification failed.' }
Write-Host "Verified embedded HTML: $((Get-Item -LiteralPath $target).Length) bytes"
if ($PrepareOnly) { return }
$cargo = (Get-Command cargo -ErrorAction SilentlyContinue).Source
if (-not $cargo) { $cargo = Join-Path $env:USERPROFILE '.cargo/bin/cargo.exe' }
if (-not (Test-Path -LiteralPath $cargo)) { throw 'Rust MSVC toolchain missing; see README.' }
Push-Location (Join-Path $here 'src-tauri')
try {
    & $cargo build --release --locked
    if ($LASTEXITCODE -ne 0) { throw "Cargo failed: $LASTEXITCODE" }
} finally { Pop-Location }
