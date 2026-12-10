param(
  [string]$Exe = 'src-tauri/target/release/din-studio-desktop-poc.exe',
  [string]$Output = 'src-tauri/target/release/bundle/portable/DIN Studio_0.5.0-alpha.5_portable_x64.zip',
  [string]$WebView2Runtime = ''
)
# Собирает Portable-ZIP: EXE + portable.flag + короткая инструкция.
# Опционально кладёт рядом фиксированную версию WebView2 (папка WebView2Runtime).
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
Push-Location $here
try {
  $exePath = (Resolve-Path -LiteralPath $Exe).Path
  $outPath = Join-Path $here $Output
  $stage = Join-Path ([IO.Path]::GetTempPath()) ("din-studio-portable-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage -Force | Out-Null
  $zipDir = Split-Path -Parent $outPath
  New-Item -ItemType Directory -Path $zipDir -Force | Out-Null
  try {
    Copy-Item -LiteralPath $exePath -Destination (Join-Path $stage 'din-studio-desktop-poc.exe') -Force
    # Без BOM: Tauri/Rust читают файл как есть, содержимое не интерпретируется.
    [IO.File]::WriteAllText((Join-Path $stage 'portable.flag'), '{"portable":true,"format":1}', [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $stage 'PORTABLE.txt'), @"
DIN Studio — portable-сборка (без установки).

1. Распакуйте всю папку в каталог, доступный для записи (не Program Files).
2. Запустите din-studio-desktop-poc.exe. Права администратора не нужны.
3. Данные, настройки и профиль WebView2 сохраняются в DINStudioPortable\
   рядом с EXE и переезжают вместе с папкой.

Для полностью автономного запуска без системного WebView2 поместите рядом с EXE
папку WebView2Runtime с msedgewebview2.exe (фиксированная версия WebView2).
"@, [Text.UTF8Encoding]::new($false))
    if ($WebView2Runtime -ne '') {
      $src = (Resolve-Path -LiteralPath $WebView2Runtime).Path
      if (-not (Test-Path -LiteralPath (Join-Path $src 'msedgewebview2.exe'))) { throw 'WebView2Runtime must contain msedgewebview2.exe' }
      Copy-Item -LiteralPath $src -Destination (Join-Path $stage 'WebView2Runtime') -Recurse -Force
    }
    if (Test-Path -LiteralPath $outPath) { Remove-Item -LiteralPath $outPath -Force }
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $outPath -CompressionLevel Optimal
    $hash = (Get-FileHash -LiteralPath $outPath).Hash
    Write-Output "Portable ZIP: $outPath"
    Write-Output "Size: $((Get-Item -LiteralPath $outPath).Length) bytes"
    Write-Output "SHA-256: $hash"
  } finally {
    Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
  }
} finally { Pop-Location }
