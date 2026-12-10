param(
  [string]$Exe = 'src-tauri/target/release/din-studio-desktop-poc.exe',
  [string]$Output = '',
  [string]$WebView2Runtime = ''
)
# Собирает Portable-ZIP: EXE + portable.flag + короткая инструкция.
# Версия берётся из единого источника — src-tauri/tauri.conf.json.
# Опционально кладёт рядом фиксированную версию WebView2 (папка WebView2Runtime).
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
Push-Location $here
try {
  $configPath = Join-Path $here 'src-tauri/tauri.conf.json'
  $version = (Get-Content -LiteralPath $configPath -Raw -Encoding UTF8 | ConvertFrom-Json).version
  if ([string]::IsNullOrWhiteSpace($version)) { throw "Version is missing in $configPath" }
  $safeVersion = ($version.ToCharArray() | ForEach-Object {
    if ([IO.Path]::GetInvalidFileNameChars() -contains $_) { '-' } else { $_ }
  }) -join ''
  if ($Output -eq '') {
    $Output = "src-tauri/target/release/bundle/portable/DIN Studio_${safeVersion}_portable_x64.zip"
  }
  $exePath = (Resolve-Path -LiteralPath $Exe).Path
  $outPath = Join-Path $here $Output
  $stage = Join-Path ([IO.Path]::GetTempPath()) ("din-studio-portable-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $stage -Force | Out-Null
  $zipDir = Split-Path -Parent $outPath
  New-Item -ItemType Directory -Path $zipDir -Force | Out-Null
  try {
    Copy-Item -LiteralPath $exePath -Destination (Join-Path $stage 'din-studio-desktop-poc.exe') -Force
    # Без BOM: Tauri/Rust читают файл как есть, содержимое не интерпретируется.
    $flagBody = '{"portable":true,"format":1}'
    [IO.File]::WriteAllText((Join-Path $stage 'portable.flag'), $flagBody, [Text.UTF8Encoding]::new($false))
    [IO.File]::WriteAllText((Join-Path $stage 'PORTABLE.txt'), @"
DIN Studio $version — portable-сборка (без установки).

1. Распакуйте всю папку в каталог, доступный для записи (не Program Files).
2. Запустите din-studio-desktop-poc.exe. Права администратора не нужны.
3. Данные, настройки и профиль WebView2 сохраняются в DINStudioPortable\
   рядом с EXE и переезжают вместе с папкой.
4. Старый профиль WebView2 (<exe>.WebView2) не удаляется. Процедура
   восстановления описана в docs/portable-mode.md.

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

    # Проверка готового архива: состав, флаг, размер EXE, опциональный Runtime.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($outPath)
    try {
      $names = @($archive.Entries | ForEach-Object { $_.FullName -replace '\\','/' })
      $expected = @('din-studio-desktop-poc.exe', 'portable.flag', 'PORTABLE.txt')
      foreach ($name in $expected) {
        if ($names -notcontains $name) { throw "Archive is missing $name" }
      }
      $extra = @($names | Where-Object {
        $expected -notcontains $_ -and -not $_.StartsWith('WebView2Runtime/')
      })
      if ($extra.Count -gt 0) { throw "Unexpected archive entries: $($extra -join ', ')" }
      $flagEntry = $archive.GetEntry('portable.flag')
      $reader = [IO.StreamReader]::new($flagEntry.Open(), [Text.Encoding]::UTF8)
      try { $flagText = $reader.ReadToEnd() } finally { $reader.Dispose() }
      if ($flagText.TrimEnd("`r", "`n") -ne $flagBody) { throw 'portable.flag content mismatch' }
      $exeEntry = $archive.GetEntry('din-studio-desktop-poc.exe')
      if ($exeEntry.Length -ne (Get-Item -LiteralPath $exePath).Length) { throw 'EXE size mismatch in archive' }
      if ($WebView2Runtime -ne '') {
        if ($names -notcontains 'WebView2Runtime/msedgewebview2.exe') { throw 'WebView2Runtime entry missing' }
      }
      Write-Output "ARCHIVE_VERIFY=OK version=$version entries=$($names -join ',')"
    } finally { $archive.Dispose() }

    $hash = (Get-FileHash -LiteralPath $outPath).Hash
    Write-Output "Portable ZIP: $outPath"
    Write-Output "Size: $((Get-Item -LiteralPath $outPath).Length) bytes"
    Write-Output "SHA-256: $hash"
  } finally {
    Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
  }
} finally { Pop-Location }
