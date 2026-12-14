---
name: telegram-journal
description: Use when the user wants to check their personal Telegram journal bot, sync text or voice notes, or see whether their local inbox has entries.
---

# Telegram Journal

Use the Telegram Journal tools on the computer that holds the journal. Use `telegram_status` to verify the bot identity and check its menu and webhook status. Use `journal_inbox_status` to count local entries without loading their contents. Run `telegram_sync` only when the user asks to import notes. Each sync reads up to 100 pending updates from the dedicated bot. When the result reports more updates, repeat while the user’s requested import is ongoing.

If the tools are missing, use the local Codex runtime with this plugin installed. The read-only status and sync tools need a bot configured on that computer. See [Local setup](references/setup.md). Keep the bot token in the operating system’s user profile. Never ask the user to paste it into chat or package it with the plugin.

Tell the user to refresh their journal preview after a successful sync. The recording archive and inbox are available from the preview’s Browse archive control. A live Telegram mobile Mini App requires a separately deployed HTTPS service that authenticates Telegram users and serves their journal. The existing local preview is for this computer.
