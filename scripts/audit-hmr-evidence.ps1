$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$pattern = 'wss?://[^\s"'']*[?&]token=[^\s"''&]+'
$matchesFound = @()
Get-ChildItem -LiteralPath 'evidence' -File -Recurse | ForEach-Object {
    $text = [System.Text.Encoding]::UTF8.GetString([System.IO.File]::ReadAllBytes($_.FullName))
    if ($text -match $pattern) { $matchesFound += $_.FullName }
}
$archivePath = Join-Path (Get-Location) 'IS488_Entrega_Final_Evidencias.zip'
if (Test-Path -LiteralPath $archivePath) {
    $archive = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
    try {
        foreach ($entry in $archive.Entries) {
            if ($entry.Name) {
                $reader = [System.IO.StreamReader]::new($entry.Open())
                try { $content = $reader.ReadToEnd() } finally { $reader.Dispose() }
                if ($content -match $pattern) { $matchesFound += "$archivePath!$($entry.FullName)" }
            }
        }
    } finally { $archive.Dispose() }
}
Write-Output "HMR URL token matches: $($matchesFound.Count)"
$matchesFound | ForEach-Object { Write-Output $_ }
if ($matchesFound.Count) { exit 1 }
