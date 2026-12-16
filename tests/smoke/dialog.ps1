param(
  [Parameter(Mandatory = $true)][string]$Path,
  [int]$ProcessId = 0,
  [string]$ProcessName = 'din-studio-desktop-poc'
)
# Razovyy pomoshchnik smoke-testa: nativnyy dialog otkrytiya fayla (rfd).
# Upravlenie cherez Win32-soobshcheniya: WM_SETTEXT v pole imeni fayla (ID 1148)
# i WM_COMMAND IDOK v dialog. Klaviatura/UIAutomation nedostupny dlya etogo
# dialoga, poetomu ispolzuetsya pryamaya adresaciya. Tolko ASCII.
Add-Type -Namespace Din -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder lpClassName, int nMaxCount);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetDlgItem(IntPtr hDlg, int nIDDlgItem);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, string lParam);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
'@

$proc = $null
$targetPid = [uint32]0
if ($ProcessId -gt 0) {
  $targetPid = [uint32]$ProcessId
} else {
  $proc = Get-Process $ProcessName -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $proc) { Write-Output 'PROCESS=NOT_FOUND'; exit 1 }
  $targetPid = [uint32]$proc.Id
}
if ($targetPid -eq 0) { Write-Output 'PROCESS=NOT_FOUND'; exit 1 }

$script:dialog = [IntPtr]::Zero
$callback = [Din.Native+EnumProc]{
  param($hWnd, $lParam)
  $pid2 = [uint32]0
  [void][Din.Native]::GetWindowThreadProcessId($hWnd, [ref]$pid2)
  if ($pid2 -eq $targetPid) {
    $sb = New-Object System.Text.StringBuilder 256
    [void][Din.Native]::GetClassName($hWnd, $sb, 256)
    if ($sb.ToString() -eq '#32770') { $script:dialog = $hWnd; return $false }
  }
  return $true
}

# Dialog poyavlyaetsya asinhronno posle Ctrl+O.
$deadline = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $deadline -and $script:dialog -eq [IntPtr]::Zero) {
  [void][Din.Native]::EnumWindows($callback, [IntPtr]::Zero)
  if ($script:dialog -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 400 }
}
if ($script:dialog -eq [IntPtr]::Zero) { Write-Output 'WINDOW=NOT_FOUND'; exit 1 }
$dlg = $script:dialog
Write-Output ('WINDOW=FOUND pid=' + $targetPid)

$combo = [Din.Native]::GetDlgItem($dlg, 1148)
if ($combo -eq [IntPtr]::Zero) { Write-Output 'COMBO=NOT_FOUND'; exit 1 }
Write-Output 'COMBO=FOUND'

# WM_SETTEXT = 0x000C: tekst popadaet v edit polya imeni fayla.
[void][Din.Native]::SendMessage($combo, 0x000C, [IntPtr]::Zero, $Path)
Start-Sleep -Milliseconds 400

# WM_COMMAND (0x0111) s IDOK (1) zapuskaet podtverzhdenie dialoga.
[void][Din.Native]::SetForegroundWindow($dlg)
[void][Din.Native]::PostMessage($dlg, 0x0111, [IntPtr]::new(1), [IntPtr]::Zero)
Start-Sleep -Milliseconds 800
Write-Output 'SUBMITTED'
