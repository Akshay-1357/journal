param([string]$TimeZone = 'Asia/Kolkata')

$ErrorActionPreference = 'Stop'
$configPath = if ($env:TELEGRAM_JOURNAL_CONFIG) { $env:TELEGRAM_JOURNAL_CONFIG } else {
    Join-Path $env:LOCALAPPDATA 'TelegramJournal\config.json'
}
$configPath = [IO.Path]::GetFullPath($configPath)
if (Test-Path -LiteralPath $configPath) {
    throw 'A Telegram Journal configuration already exists.'
}

$secret = Read-Host 'BotFather token' -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
try {
    $botToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secret.Dispose()
}
if ($botToken -notmatch '^\d+:[\w-]+$') { throw 'The token format is invalid.' }

function Invoke-JournalBotMethod($Method, $Body = @{}) {
    for ($requestAttempt = 1; $requestAttempt -le 3; $requestAttempt++) {
        try {
            $response = Invoke-RestMethod -Uri "https://api.telegram.org/bot$botToken/$Method" `
                -Method Post -ContentType 'application/json' -Body ($Body | ConvertTo-Json -Compress) -TimeoutSec 15
            if ($response.ok) { return $response.result }
            $status = [int]$response.error_code
        } catch {
            $status = [int]$_.Exception.Response.StatusCode
        }
        if ($Method -eq 'getUpdates' -and $status -eq 409) {
            throw 'Telegram reports an active webhook or another listener. Use your dedicated journal bot with any other listener stopped.'
        }
        if ($requestAttempt -lt 3 -and ($status -eq 0 -or $status -eq 429 -or $status -ge 500)) {
            Start-Sleep -Seconds (2 * $requestAttempt)
            continue
        }
        if ($status) { throw "Telegram returned HTTP $status for $Method." }
        throw "Could not reach Telegram for $Method. Check the connection and try again."
    }
}

try {
    $bot = Invoke-JournalBotMethod 'getMe'
    $pairingCode = 'journal_' + [guid]::NewGuid().ToString('N')
    $botName = $bot.username
    $codePattern = '^/start(?:@' + [regex]::Escape($botName) + ')?\s+' + [regex]::Escape($pairingCode) + '$'
    Write-Host "Open your bot's private chat at https://t.me/$botName"
    Write-Host 'If Telegram shows a Start button, tap it first. Then send this exact message in the chat:'
    Write-Host "/start $pairingCode" -ForegroundColor Cyan

    $ownerId = $null
    while ($null -eq $ownerId) {
        if ((Read-Host 'Press Enter after sending the message, or type Q to quit') -eq 'q') { return }
        Write-Host 'Checking Telegram for your pairing message...'
        for ($attempt = 1; $attempt -le 6; $attempt++) {
            # Reading without an offset keeps pending messages available for journal sync.
            $updates = @(Invoke-JournalBotMethod 'getUpdates' @{ limit = 100; timeout = 0; allowed_updates = @('message') })
            $matchedOwners = @($updates | ForEach-Object {
                $message = $_.message
                if ($message.chat.type -eq 'private' -and $message.from.id -gt 0 -and
                    $message.from.id -eq $message.chat.id -and ([string]$message.text).Trim() -match $codePattern) {
                    $message.from.id
                }
            } | Sort-Object -Unique)
            if ($matchedOwners.Count -gt 1) { throw 'More than one account sent the code. Restart setup to generate a new code.' }
            if ($matchedOwners.Count -eq 1) {
                $ownerId = $matchedOwners[0]
                break
            }
            if ($updates.Count -ge 100) {
                throw 'This bot has a full queue of older updates. Use a new dedicated bot for pairing.'
            }
            if ($attempt -lt 6) { Start-Sleep -Seconds 2 }
        }
        if ($null -eq $ownerId) {
            Write-Host "The code hasn't arrived. Send this exact message to @$botName, then try again:"
            Write-Host "/start $pairingCode" -ForegroundColor Cyan
        }
    }

    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($configPath)) | Out-Null
    $settings = @{ token = $botToken; ownerId = $ownerId; timeZone = $TimeZone }
    $stream = [IO.File]::Open($configPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
    $writer = [IO.StreamWriter]::new($stream)
    try { $writer.Write(($settings | ConvertTo-Json)) } finally { $writer.Dispose() }
    Write-Host "Paired with @$($bot.username). You can now check the connection in Telegram Journal."
} finally {
    $botToken = $null
    $settings = $null
}
