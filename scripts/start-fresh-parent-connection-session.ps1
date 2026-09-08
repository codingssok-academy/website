# Explicit clipboard capture; key contents never appear in prompts or arguments.
param([switch]$FakePrivateIntegration, [switch]$FakePublicIntegration)
$ErrorActionPreference = 'Stop'
$taskDbKey = $null
$taskNotionKey = $null
$taskPayload = $null
try {
    if ($FakePrivateIntegration -and $FakePublicIntegration) { throw 'Choose one mode' }
    $taskAction = Read-Host 'Copy the fresh-test Secret key on this PC, then type database (or cancel)'
    if ($taskAction -ne 'database') { throw 'Cancelled' }
    $taskDbKey = Get-Clipboard -Raw
    if ([string]::IsNullOrWhiteSpace($taskDbKey) -or $taskDbKey.Trim() -notmatch '^sb_secret_[A-Za-z0-9_-]{20,500}$') { throw 'Invalid key' }
    if ((Get-Clipboard -Raw) -eq $taskDbKey) { Set-Clipboard -Value '' }
    $taskDbKey = $taskDbKey.Trim()
    $taskAction = Read-Host 'Copy the test-only Notion reader key, then type notion (or cancel)'
    if ($taskAction -ne 'notion') { throw 'Cancelled' }
    $taskNotionKey = Get-Clipboard -Raw
    if ([string]::IsNullOrWhiteSpace($taskNotionKey) -or $taskNotionKey.Trim() -notmatch '^(ntn_|secret_)[A-Za-z0-9_-]{20,500}$') { throw 'Invalid key' }
    if ((Get-Clipboard -Raw) -eq $taskNotionKey) { Set-Clipboard -Value '' }
    $taskNotionKey = $taskNotionKey.Trim()
    $taskPayload = @{ databaseKey = $taskDbKey; notionKey = $taskNotionKey } | ConvertTo-Json -Compress
    if ($FakePublicIntegration) {
        $taskPayload | node (Join-Path $PSScriptRoot 'fresh-parent-integration.mjs') --fake-public-integration
    } elseif ($FakePrivateIntegration) {
        $taskPayload | node (Join-Path $PSScriptRoot 'fresh-parent-integration.mjs') --fake-private-integration
    } else {
        $taskPayload | node (Join-Path $PSScriptRoot 'fresh-parent-connection-session.mjs') --read-only
    }
    if ($LASTEXITCODE -ne 0) { throw 'Check failed' }
} catch {
    Write-Output 'SESSION_STOPPED: cancelled, invalid input, or check failed; no key contents displayed.'
    exit 1
} finally {
    $taskPayload = $null
    $taskDbKey = $null
    $taskNotionKey = $null
}
