param([string]$Root='D:\Мои фигуры',[Parameter(Mandatory)][string]$Destination,[switch]$RetryEmptyFailures,[string[]]$Brands=@('Systeme electric','WirenBoard','Блоки питания','EKF','IEK'))
$ErrorActionPreference='Stop'
$rootPath=(Resolve-Path -LiteralPath $Root).Path
$output=(New-Item -ItemType Directory -Force -Path $Destination).FullName
function Get-Text($s,[string]$name){try{if($s.CellExistsU($name,0)){return ([string]$s.CellsU($name).ResultStrU(0)).Trim()}}catch{};return ''}
function Get-Value($s,[string]$name){try{if($s.CellExistsU($name,0)){return [double]$s.CellsU($name).ResultIU}}catch{};return 0.0}
function Read-Shape($s,$master,$brand,$relative,$file,$id){
 $props=[ordered]@{};if($s.SectionExists(243,0)){for($i=0;$i -lt $s.RowCount(243);$i++){try{$c=$s.CellsSRC(243,$i,0);$name=[string]$c.Name;$props[$name]=[ordered]@{value=[string]$c.ResultStrU(0);formula=[string]$c.FormulaU}}catch{}}}
 $ports=@();if($s.SectionExists(7,0)){for($i=0;$i -lt $s.RowCount(7);$i++){try{$c=$s.CellsSRC(7,$i,0);$key=[string]$c.Name;$label='';if($key -match '(TVC\d+)'){$label=Get-Text $s "Prop.$($Matches[1])"};$ports+= [ordered]@{key=$key;label=$label;x=[double]$c.ResultIU;y=[double]$s.CellsSRC(7,$i,1).ResultIU}}catch{}}}
 $s.Export($file)
 return [ordered]@{id=$id;name=[string]$master.Name;brand=$brand;source=$relative;article=(Get-Text $s 'Prop.Article');displayName=(Get-Text $s 'Prop.Name');model=(Get-Text $s 'Prop.Model');width=(Get-Value $s 'Width');height=(Get-Value $s 'Height');ports=@($ports);properties=$props;svg=[IO.Path]::GetFileName($file)}
}
$sha=[Security.Cryptography.SHA256]::Create()
$files=foreach($brand in $Brands){$dir=Join-Path $rootPath $brand;if(Test-Path -LiteralPath $dir){Get-ChildItem -LiteralPath $dir -Recurse -File | Where-Object {$_.Extension -in '.vss','.vssx','.vssm' -and $_.Name -notmatch '^_|debug|PowerSupplyDinTimVisio' -and ($brand -ne 'TimVisio' -or $_.Name -match '^(Дин рейки|Клипсы|Коробка|Перфорированные кабель|Рама с динрейками|Резисторы|Шина соединительная|Шина TimVisio|Шины нулевые)') -and ($brand -ne 'Новый' -or $_.Name -match 'Блок питания')} | Sort-Object FullName}}
$visio=New-Object -ComObject Visio.InvisibleApp
try{
 foreach($f in $files){
  $relative=$f.FullName.Substring($rootPath.Length+1);$brand=$relative.Split('\')[0];$key=([Convert]::ToHexString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($relative)))).Substring(0,16).ToLower()
  $manifest=Join-Path $output "$key.json";if(Test-Path -LiteralPath $manifest){if(!$RetryEmptyFailures){continue};$prior=Get-Content -LiteralPath $manifest -Raw|ConvertFrom-Json;if($prior.records.Count -gt 0 -or !($prior.errors -match 'null-valued')){continue}}
  $records=@();$failures=@();$doc=$null;$drawing=$null
  try{
   $doc=$visio.Documents.OpenEx($f.FullName,[int16]0x1CA)
   $drawing=$visio.Documents.Add('')
   $page=$drawing.Pages.Item(1)
   for($i=1;$i -le $doc.Masters.Count;$i++){
    $shape=$null
    try{$master=$doc.Masters.Item($i);$id="visio-local-$key-$($master.ID)";$svg=Join-Path $output "$id.svg";$shape=$page.Drop($master,4,4);$records+=Read-Shape $shape $master $brand $relative $svg $id}
    catch{$failures+= "Master $i : $($_.Exception.Message)"}
    finally{if($shape){try{$shape.Delete()}catch{}}}
   }
  }catch{$failures+= $_.Exception.Message}
  finally{if($drawing){try{$drawing.Saved=$true;$drawing.Close()}catch{}};if($doc){try{$doc.Saved=$true;$doc.Close()}catch{}}}
  $payload=[ordered]@{source=$relative;records=@($records);errors=@($failures)}
  $payload|ConvertTo-Json -Depth 10|Set-Content -LiteralPath $manifest -Encoding utf8
  Write-Output "$relative : $($records.Count) masters, $($failures.Count) errors"
 }
}finally{$visio.Quit();$sha.Dispose()}
