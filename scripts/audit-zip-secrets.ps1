$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$patterns = @(
    'sk-or-v1-[a-zA-Z0-9]{20,}',
    'AIza[0-9A-Za-z_-]{35}',
    '-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
    'ghp_[A-Za-z0-9]{36}',
    'cfut_[A-Za-z0-9]{20,}',
    'postgres(?:ql)?://[^:\s]+:(?!ci-only|example|placeholder)[^@\s]{8,}@(?!127\.0\.0\.1|localhost)'
)
$archivePath = Join-Path (Get-Location) 'IS488_Entrega_Final_Evidencias.zip'
$archive = [System.IO.Compression.ZipFile]::OpenRead($archivePath)
$findings = @()
$checked = 0
$skipped = 0
$nestedArchives = 0
try {
    foreach ($entry in $archive.Entries) {
        if (-not $entry.Name) { continue }
        if ($entry.FullName -match '\.zip$') { $nestedArchives++; continue }
        if ($entry.FullName -match '\.(png|jpg|jpeg|svg|ico|woff2?)$') { $skipped++; continue }
        $reader = [System.IO.StreamReader]::new($entry.Open())
        try { $content = $reader.ReadToEnd() } finally { $reader.Dispose() }
        $checked++
        foreach ($pattern in $patterns) {
            if ($content -match $pattern) { $findings += $entry.FullName; break }
        }
    }
} finally { $archive.Dispose() }
Write-Output "Archive entries scanned: $checked; binary files excluded: $skipped; nested archives excluded: $nestedArchives; findings: $($findings.Count)"
$findings | ForEach-Object { Write-Output $_ }
if ($findings.Count) { exit 1 }
