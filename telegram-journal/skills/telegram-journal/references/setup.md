# Local setup

1. Create a dedicated bot using [BotFather](https://t.me/BotFather), then open that bot’s private chat in Telegram and tap **Start**.
2. Run `setup.ps1` from the Telegram Journal plugin source on Windows. Enter the bot token at the masked prompt. In your bot’s private chat, send the full `/start journal_…` message shown in PowerShell. Then press Enter in PowerShell. The script retries while Telegram delivers the message and accepts repeated copies from your account. The default time zone is Asia/Kolkata.
3. Ask the local Codex plugin to **Check my Telegram Journal connection**. After sending a journal entry to the bot, ask it to **Sync my Telegram Journal**, then refresh the journal preview. Use a dedicated bot with no other polling worker or active webhook.

The Windows configuration lives at `%LOCALAPPDATA%\TelegramJournal\config.json`. Its adjacent `inbox` folder holds the local entry index and downloaded voice notes. Use a separate configuration directory for each bot or owner. Keep these files in your personal Windows profile. The plugin archive contains source files and its icon.

Telegram queues pending bot updates for up to 24 hours. Sync regularly while using manual import. The cloud Bot API limits file downloads to 20 MB per recording.

[Telegram Bot API](https://core.telegram.org/bots/api)

Opening a journal from the Telegram mobile menu requires a hosted HTTPS Mini App and a backend that validates Telegram’s signed launch data. The local browser preview does not serve as that backend.

[Telegram Mini Apps](https://core.telegram.org/bots/webapps)
