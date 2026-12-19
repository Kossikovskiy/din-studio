param(
  [Parameter(Mandatory = $true)][string]$Path,
  [int]$ProcessId = 0,
  [string]$ProcessName = 'din-studio-desktop-poc'
)
# Native IFileDialog smoke helper (open and save). Locate the filename control
# directly or via descendants, then submit WM_SETTEXT and WM_COMMAND/IDOK.
# Keep the script ASCII for Windows PowerShell 5.1.
Add-Type -Namespace Din -Name Native -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
[DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hwndParent, EnumProc lpEnumFunc, IntPtr lParam);
public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder lpClassName, int nMaxCount);
[DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr GetDlgItem(IntPtr hDlg, int nIDDlgItem);
[DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hWnd);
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
$script:combo = [IntPtr]::Zero
$findFileName = [Din.Native+EnumProc]{
  param($control, $lParam)
  $id = [Din.Native]::GetDlgCtrlID($control)
  $class = New-Object System.Text.StringBuilder 64
  [void][Din.Native]::GetClassName($control, $class, 64)
  if (($id -eq 1148 -and $class.ToString() -eq 'ComboBox') -or
      ($id -eq 1001 -and $class.ToString() -eq 'Edit')) {
    $script:combo = $control
    return $false
  }
  return $true
}
$callback = [Din.Native+EnumProc]{
  param($hWnd, $lParam)
  $pid2 = [uint32]0
  [void][Din.Native]::GetWindowThreadProcessId($hWnd, [ref]$pid2)
  if ($pid2 -eq $targetPid) {
    $sb = New-Object System.Text.StringBuilder 256
    [void][Din.Native]::GetClassName($hWnd, $sb, 256)
    if ($sb.ToString() -ne '#32770') { return $true }
    $script:combo = [Din.Native]::GetDlgItem($hWnd, 1148)
    if ($script:combo -eq [IntPtr]::Zero) { [void][Din.Native]::EnumChildWindows($hWnd, $findFileName, [IntPtr]::Zero) }
    if ($script:combo -ne [IntPtr]::Zero) { $script:dialog = $hWnd; return $false }
  }
  return $true
}

# The dialog is created asynchronously after the shortcut.
$deadline = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $deadline -and $script:dialog -eq [IntPtr]::Zero) {
  [void][Din.Native]::EnumWindows($callback, [IntPtr]::Zero)
  if ($script:dialog -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 400 }
}
if ($script:dialog -eq [IntPtr]::Zero) { Write-Output 'WINDOW=NOT_FOUND'; exit 1 }
$dlg = $script:dialog
Write-Output ('WINDOW=FOUND pid=' + $targetPid)

$combo = $script:combo
Write-Output 'COMBO=FOUND'

# WM_SETTEXT sets the filename field.
[void][Din.Native]::SendMessage($combo, 0x000C, [IntPtr]::Zero, $Path)
Start-Sleep -Milliseconds 400

# WM_COMMAND (0x0111) with IDOK (1) submits the dialog.
[void][Din.Native]::SetForegroundWindow($dlg)
[void][Din.Native]::PostMessage($dlg, 0x0111, [IntPtr]::new(1), [IntPtr]::Zero)
Start-Sleep -Milliseconds 800
Write-Output 'SUBMITTED'
