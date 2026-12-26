param(
    [Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [Parameter(Mandatory)][string]$Bases,
    [Parameter(Mandatory)][string]$BaseDir,
    [string]$DistDir = 'dist'
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
$baseVersions = @($Bases.Split(',').Trim())
if (@($baseVersions | Where-Object { $_ -notmatch '^\d+\.\d+\.\d+$' }).Count -gt 0 -or
    @($baseVersions | Sort-Object -Unique).Count -ne $baseVersions.Count) {
    throw 'Expected distinct base versions separated by commas.'
}

$sevenZip = Join-Path $env:ProgramFiles '7-Zip/7z.exe'
if (!(Test-Path -LiteralPath $sevenZip -PathType Leaf)) {
    $sevenZip = (Get-Command '7z.exe' -CommandType Application).Source
}

function Expand-Installer([string]$Path, [string]$Destination) {
    & $sevenZip x -y "-o$Destination" $Path | Select-Object -Last 6 | Write-Host
    if ($LASTEXITCODE -ne 0) { throw "Failed to extract $Path" }
}

function Assert-Installation([string]$Directory, [string]$ExpectedVersion, [string]$ExpectedManifest) {
    $exe = Join-Path $Directory 'openlogs.exe'
    $manifestPath = Join-Path $Directory 'packs/manifest.json'
    if ((Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -cne $ExpectedVersion) {
        throw "Unexpected application version in $Directory"
    }
    if ((Get-FileHash -LiteralPath $manifestPath).Hash -ne (Get-FileHash -LiteralPath $ExpectedManifest).Hash) {
        throw "Pack manifest mismatch in $Directory"
    }
    $manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
    if ($manifest.schema -ne 1 -or $manifest.version -cne $ExpectedVersion -or !$manifest.files.'index.json') {
        throw "Invalid pack manifest in $Directory"
    }
    foreach ($entry in $manifest.files.PSObject.Properties) {
        if ($entry.Name -cnotmatch '^(?:index\.json|[a-zA-Z0-9][a-zA-Z0-9-]*\.pack)$') {
            throw "Invalid pack filename $($entry.Name)"
        }
        $file = Join-Path $Directory "packs/$($entry.Name)"
        if ((Get-Item -LiteralPath $file).Length -ne $entry.Value.size -or
            (Get-FileHash -LiteralPath $file).Hash -ne $entry.Value.sha256) {
            throw "Pack mismatch for $file"
        }
    }
}

function Remove-ReleaseDirectory([string]$Directory, [string]$Parent, [string]$NamePattern) {
    $item = Get-Item -LiteralPath $Directory
    if (!$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $item.Parent.FullName -ne $Parent -or $item.Name -cnotmatch $NamePattern) {
        throw "Unexpected temporary directory $Directory"
    }
    Remove-Item -LiteralPath $item.FullName -Recurse -Force
}

$tempRoot = [IO.Path]::TrimEndingDirectorySeparator((Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path)
$work = Join-Path $tempRoot ('openlogs-release-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
try {
    $full = Join-Path $work 'full'
    $manifestPath = Join-Path $DistDir "OpenLogs-$Version-packs.json"
    Expand-Installer (Join-Path $DistDir "OpenLogs-$Version-zh-CN-x64-setup.exe") $full
    Assert-Installation $full $Version $manifestPath
    $newExe = Join-Path $full 'openlogs.exe'
    $newHash = (Get-FileHash -LiteralPath $newExe).Hash
    Write-Host "Verified the OpenLogs $Version installer."

    $updates = foreach ($base in $baseVersions) {
        $baseManifest = Join-Path $BaseDir "OpenLogs-$base-packs.json"
        $baseInstall = Join-Path $work "base-$base"
        Expand-Installer (Join-Path $BaseDir "OpenLogs-$base-zh-CN-x64-setup.exe") $baseInstall
        Assert-Installation $baseInstall $base $baseManifest

        & node ui/scripts/build-incremental.mjs $baseManifest (Join-Path $full 'packs') $newExe $work | Write-Host
        if ($LASTEXITCODE -ne 0) { throw "Failed to build the update from $base" }
        $update = Join-Path $work "OpenLogs-$Version-from-$base-zh-CN-x64-update.exe"
        # NSIS requires /D to be last and unquoted, including paths with spaces.
        $process = Start-Process -FilePath $update -ArgumentList "/S /D=$baseInstall" -WindowStyle Hidden -Wait -PassThru
        if ($process.ExitCode -ne 0) { throw "Update from $base failed with exit code $($process.ExitCode)" }
        Assert-Installation $baseInstall $Version $manifestPath
        if ((Get-FileHash -LiteralPath (Join-Path $baseInstall 'openlogs.exe')).Hash -ne $newHash) {
            throw "Updated executable from $base differs from the full installation"
        }
        Write-Host "Verified the update from $base to $Version."
        Remove-ReleaseDirectory $baseInstall $work '^base-\d+\.\d+\.\d+$'
        $update
    }
    foreach ($update in $updates) {
        Copy-Item -LiteralPath $update -Destination $DistDir
    }
} finally {
    Remove-ReleaseDirectory $work $tempRoot '^openlogs-release-[0-9a-f]{32}$'
}
