param(
    [string] $TablesDirectory = 'target/zh117-bonus',
    [string] $OutputDirectory = 'ui/public/hover-data'
)

$ErrorActionPreference = 'Stop'
$builds = @{
    retail = @{ version = '12.1.7.71423'; buildKey = 'c48c90b0e794a715ab3cb605fd964645'; cdnKey = '7fb9853baf594337cef6b5ef7b101d91' }
    forever = @{ version = '1.60.1.71427'; buildKey = '8ef148828ac83e009f604e5db1c4eddb'; cdnKey = 'c9ae0981e9b868fa78c8a0fa991afe3e' }
}
$tables = @('ItemBonus', 'ItemBonusListGroupEntry', 'ItemNameDescription', 'ItemSparse', 'ItemLimitCategory', 'ItemLimitCategoryCondition')
$sparseColumns = 'ID,InventoryType,OverallQualityID,MaxCount,LimitCategory,RequiredLevel,SellPrice,ItemNameDescriptionID,Flags'
New-Item -Path $TablesDirectory -ItemType Directory -Force | Out-Null

foreach ($game in 'retail', 'forever') {
    $build = $builds[$game]
    $gameTables = if ($game -eq 'retail') { $tables + 'ItemScalingConfig' } else { $tables }
    foreach ($table in $gameTables) {
        $arguments = @('data', 'db2', '--product', $game, '--cdn=cn', '--locale', 'zhCN',
            '--build-key', $build.buildKey, '--cdn-key', $build.cdnKey, '--limit', '200000')
        if ($table -eq 'ItemSparse') {
            $arguments += @('--columns', $sparseColumns)
        }
        $result = & lycheedev @arguments $table
        if ($LASTEXITCODE -ne 0) {
            throw "Blizzard CDN DB2 export failed for $game $table ($LASTEXITCODE): $result"
        }
        $result | Set-Content -Encoding utf8 -LiteralPath (Join-Path $TablesDirectory "$game-$table.json")
    }
}
& python (Join-Path $PSScriptRoot 'bonus.export.py') $TablesDirectory (Join-Path $TablesDirectory 'csv') $OutputDirectory --retail-build $builds.retail.version --forever-build $builds.forever.version
if ($LASTEXITCODE -ne 0) {
    throw "Tooltip CSV conversion failed ($LASTEXITCODE)"
}
