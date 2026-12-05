param(
    [Parameter(Mandatory)] [string] $Source,
    [Parameter(Mandatory)] [string] $Plan,
    [Parameter(Mandatory)] [string] $Destination
)

$ErrorActionPreference = 'Stop'
$documentPath = (Resolve-Path -LiteralPath $Source).Path
$figures = (Get-Content -Raw -LiteralPath $Plan | ConvertFrom-Json).figures
$outputPath = (New-Item -ItemType Directory -Force -Path $Destination).FullName
$openReadOnlyWithMacrosDisabled = [int16]0x1CA
$visio = New-Object -ComObject Visio.InvisibleApp

function Get-Result($Shape, [string] $Name) {
    if ($Shape.CellExistsU($Name, 0)) { return [double]($Shape.CellsU($Name).ResultIU) }
    return 0.0
}

function Get-ShapeText($Shape, [string] $Name) {
    if ($Shape.CellExistsU($Name, 0)) {
        $value = ([string]($Shape.CellsU($Name).ResultStrU(0))).Trim()
        if ($value -notmatch '^0(?:[.,]0+)?$') { return $value }
    }
    return ''
}

function Get-Bounds($Shape, [int16]$Flags) {
    $left = $bottom = $right = $top = 0.0
    $Shape.BoundingBox($Flags, [ref]$left, [ref]$bottom, [ref]$right, [ref]$top)
    return @{ left = $left; bottom = $bottom; right = $right; top = $top }
}

try {
    $document = $visio.Documents.OpenEx($documentPath, $openReadOnlyWithMacrosDisabled)
    try {
        $results = foreach ($figure in $figures) {
            $page = $document.Pages.Item([int]$figure.page)
            $shape = $page.Shapes.ItemFromID([int]$figure.id)
            $file = "figure-$($figure.page)-$($figure.id).svg"
            $ports = if ($shape.SectionExists(7, 0)) {
                for ($index = 0; $index -lt $shape.RowCount(7); $index++) {
                    $cell = $shape.CellsSRC(7, $index, 0)
                    $key = [string]$cell.NameU
                    $label = ''
                    if ($key -match '(TVC\d+)') { $label = Get-ShapeText $shape "Prop.$($Matches[1])" }
                    [ordered]@{
                        key = $key
                        label = $label
                        x = [double]$cell.ResultIU
                        y = [double]$shape.CellsSRC(7, $index, 1).ResultIU
                    }
                }
            }
            $shape.Export((Join-Path $outputPath $file))
            [ordered]@{
                id = $figure.id; page = $figure.page; image = $file
                article = Get-ShapeText $shape 'Prop.Article'
                name = Get-ShapeText $shape 'Prop.Name'
                model = Get-ShapeText $shape 'Prop.Model'
                angle = Get-Result $shape 'Angle'
                flipX = (Get-Result $shape 'FlipX') -ne 0
                flipY = (Get-Result $shape 'FlipY') -ne 0
                width = Get-Result $shape 'Width'; height = Get-Result $shape 'Height'
                locX = Get-Result $shape 'LocPinX'; locY = Get-Result $shape 'LocPinY'
                pinX = Get-Result $shape 'PinX'; pinY = Get-Result $shape 'PinY'
                outline = Get-Bounds $shape 1
                visible = Get-Bounds $shape 6
                ports = @($ports | Where-Object { $null -ne $_ })
            }
        }
        ConvertTo-Json -InputObject @($results) -Depth 7 |
            Set-Content -LiteralPath (Join-Path $outputPath 'shapes.json') -Encoding utf8
        for ($index = 1; $index -le $document.Pages.Count; $index++) {
            $document.Pages.Item($index).Export((Join-Path $outputPath "page-$index.svg"))
        }
    } finally {
        $document.Saved = $true
        $document.Close()
    }
} finally {
    $visio.Quit()
}
