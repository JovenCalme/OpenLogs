param(
    [Parameter(Mandatory)][string]$InstallDir,
    [Parameter(Mandatory)][string]$PreviousVersion,
    [Parameter(Mandatory)][string]$NewVersion
)

$ErrorActionPreference = 'Stop'
$journal = [Collections.Generic.List[object]]::new()
$work = $null
$lock = $null
$rollbackFailed = $false
$exitCode = 0
$payload = Join-Path $PSScriptRoot 'payload'

function Assert-PlainPath([string]$Path) {
    if (([IO.File]::GetAttributes($Path) -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Unsupported linked installation path: $Path"
    }
}

function Assert-ClientClosed([string]$Executable) {
    # Check this installation even when the installer used a short path alias.
    try {
        [IO.File]::Open($Executable, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None).Dispose()
    } catch {
        throw 'Exit OpenLogs and check write access before applying this update.'
    }
}

function Assert-PackageFile([string]$Path, $Entry) {
    Assert-PlainPath $Path
    $stream = [IO.File]::OpenRead($Path)
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $sum = [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '')
        if ($stream.Length -eq $Entry.size -and $sum -eq $Entry.sha256) { return }
    } finally {
        $hash.Dispose()
        $stream.Dispose()
    }
    throw "Invalid or missing pack: $Path"
}

try {
    $root = [IO.Path]::GetFullPath($InstallDir)
    $directory = [IO.DirectoryInfo]::new($root)
    while ($null -ne $directory) {
        Assert-PlainPath $directory.FullName
        $directory = $directory.Parent
    }
    $packs = Join-Path $root 'packs'
    $currentManifest = Join-Path $packs 'manifest.json'
    $exe = Join-Path $root 'openlogs.exe'
    Assert-PlainPath $packs
    Assert-PlainPath $exe
    Assert-PlainPath $currentManifest

    $lockPath = Join-Path $root '.openlogs-update.lock'
    if (Test-Path -LiteralPath $lockPath) { Assert-PlainPath $lockPath }
    $lock = [IO.FileStream]::new($lockPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::ReadWrite,
        [IO.FileShare]::None, 4096, [IO.FileOptions]::DeleteOnClose)
    $current = Get-Content -LiteralPath $currentManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $sourceManifest = Join-Path $payload 'packs/manifest.json'
    $next = Get-Content -LiteralPath $sourceManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($current.schema -ne 1 -or $current.version -cne $PreviousVersion -or
        [Diagnostics.FileVersionInfo]::GetVersionInfo($exe).ProductVersion -cne $PreviousVersion) {
        throw "This update requires OpenLogs $PreviousVersion and its matching resource packs."
    }
    $newExe = Join-Path $payload 'openlogs.exe'
    if ($next.schema -ne 1 -or $next.version -cne $NewVersion -or
        [Diagnostics.FileVersionInfo]::GetVersionInfo($newExe).ProductVersion -cne $NewVersion) {
        throw 'The update package has an invalid version.'
    }
    Assert-ClientClosed $exe

    $changes = [Collections.Generic.List[object]]::new()
    foreach ($entry in $next.files.PSObject.Properties) {
        $name = $entry.Name
        if ($name -cnotmatch '^(index\.json|[a-zA-Z0-9][a-zA-Z0-9-]*\.pack)$') {
            throw "Invalid pack filename: $name"
        }
        $destination = Join-Path $packs $name
        $source = Join-Path $payload "packs/$name"
        if ([IO.File]::Exists($source)) {
            Assert-PackageFile $source $entry.Value
            $changes.Add(@{ Source = $source; Destination = $destination })
        } else {
            Assert-PackageFile $destination $entry.Value
        }
    }
    # Install the manifest last so the version only advances after the program and packs are ready.
    $changes.Add(@{ Source = $newExe; Destination = $exe })
    $changes.Add(@{ Source = $sourceManifest; Destination = $currentManifest })
    $work = Join-Path $root ('.openlogs-update-' + [Guid]::NewGuid().ToString('N'))
    [void][IO.Directory]::CreateDirectory($work)

    # Stage on the installed filesystem before changing the current version.
    for ($i = 0; $i -lt $changes.Count; $i++) {
        $item = $changes[$i]
        $item.Staged = Join-Path $work "new-$i"
        $item.Backup = Join-Path $work "old-$i"
        if (Test-Path -LiteralPath $item.Destination) { Assert-PlainPath $item.Destination }
        [IO.File]::Copy($item.Source, $item.Staged)
    }
    Assert-ClientClosed $exe
    foreach ($item in $changes) {
        if ([IO.File]::Exists($item.Destination)) {
            [IO.File]::Move($item.Destination, $item.Backup)
        }
        $journal.Add($item)
        [IO.File]::Move($item.Staged, $item.Destination)
        $item.Installed = $true
    }
} catch {
    $exitCode = 1
    $message = $_.Exception.Message
    for ($i = $journal.Count - 1; $i -ge 0; $i--) {
        $item = $journal[$i]
        try {
            if ($item.Installed) { [IO.File]::Delete($item.Destination) }
            if ([IO.File]::Exists($item.Backup)) { [IO.File]::Move($item.Backup, $item.Destination) }
        } catch {
            $rollbackFailed = $true
        }
    }
    if ($rollbackFailed) { $message += " Restore remaining backups in $work." }
    $message | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'error.txt') -Encoding Unicode
} finally {
    if ($null -ne $work -and !$rollbackFailed) {
        # The private staging directory contains only files allocated by this attempt.
        foreach ($item in $changes) {
            foreach ($file in @($item.Staged, $item.Backup)) {
                if ($file -and [IO.File]::Exists($file)) { [IO.File]::Delete($file) }
            }
        }
        [IO.Directory]::Delete($work)
    }
    if ($null -ne $lock) { $lock.Dispose() }
}
exit $exitCode
