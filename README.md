# Gigglo

Gigglo is a trilingual (EN/TR/AZ) Discord bot: **games** (fun/casino/social commands with a shared economy; some are switched off, see below), **music** (YouTube / SoundCloud / Spotify-link search) and **protection** (Kalkan, an opt-in security module), a **ticket system** and an **AI** (Gemini) that chats, reads screenshots / code and helps Kalkan spot scams and malicious files.

| File | What it is |
| --- | --- |
| `index.ts` | Launcher (Render start command: `bun run index.ts`). Re-runs itself with a larger HTTP header limit, then loads `app.ts`. |
| `app.ts` | The real entry point. Keep-alive ping, loads the modules below, and holds `__disabledCmds` (commands switched off for this server setup; delete a name from the list to bring it back). |
| `help.mjs` | Categorized `/help` page (category dropdown, EN/TR/AZ). Commands are grouped by name in `CATEGORIES`; unlisted ones show under "Other". |
| `bot.tsx` | Games, economy, profile card, `/owner` and `/admin` panels, help. |
| `music.mjs` | Music module. |
| `ticket.mjs` | Ticket system: panel with 7 type buttons, short form, private channel per ticket, claim / priority (🟢🟡🔴) / close, HTML transcript to the log channel and the opener, star rating, blacklist, auto-close. Tests: `bun test test/ticket.test.mjs`. |
| `ai.mjs` | AI (Google Gemini): `/ai sor`, `@mention` chat (screenshots and code files too), model fallback chain, per-user / server / global rate limits, and the security helpers used by Kalkan. Tests: `bun test test/ai.test.mjs`. |
| `kalkan-adapter.mjs` + `kalkan/` | Kalkan security module (anti-nuke, auto-moderation, raid shield, backups, recovery…). |

## Environment variables
`DISCORD_TOKEN`, `CLIENT_ID`, `OWNER_IDS`, `DATABASE_URL` (Postgres, e.g. Neon) — required. Optional `EXTRA_OWNER_IDS` (comma-separated Discord IDs) adds more owners without touching `OWNER_IDS`.
`SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`, `YT_COOKIE` — optional (music).
`AI_API_KEY` — optional, a Google AI Studio key (https://aistudio.google.com/apikey). Without it `/ai` answers "not set up" and the AI guard stays idle. See the AI section for the other `AI_*` settings.

### Ticket system
1. Give the bot **Manage Channels** and **Manage Roles** (it must also see the category you pick).
2. `/ticket yetkili ekle rol:@Role` adds a support role (pick it from the list, no IDs). Only members with Manage Server / Administrator (or bot owners) can change staff roles or run `/ticket kur`.
3. `/ticket kur panel-kanal:#channel kategori:Category log-kanal:#log` posts the panel and saves the settings. `/ticket durum` shows them.
4. Inside a ticket: `/ticket ekle` / `/ticket cikar` add or remove a person (staff only).
5. **Priority** button (staff): pick 🟢 low / 🟡 medium / 🔴 high (or clear). The embed colour changes and the channel name gets the emoji (`🔴-ticket-0042-name`). Discord allows only about 2 renames per 10 minutes per channel, so a very fast second change may show up a few minutes late.
6. **Rating**: when a ticket closes the opener gets a DM with 1–5 star buttons; the rating is added to the log message. `/ticket istatistik` (staff) shows totals, average rating and the most active staff.
7. **Blacklist** (admins): `/ticket karaliste ekle|sil|liste`. Blocked users cannot open tickets.
8. **Auto-close** (admins): `/ticket otomatik-kapat saat:48` (default 48, `0` = off). After 75% of the silence limit the bot warns in the ticket; at 100% it closes it (transcript, log and rating DM as usual). Any new message, claim or priority change counts as activity. After bot downtime it warns first and closes at least a few hours later.

Data lives in the Postgres tables `ticket_config` and `tickets` (created automatically).

### Security module (Kalkan)
1. Enable **Server Members Intent** (and Message Content Intent) for the bot in the Discord Developer Portal.
2. Set `KALKAN=1` (and a random `DATA_KEY`, at least 12 characters) and redeploy.
3. In `/owner` → **Security**, put the IDs of the servers where protection should run (comma separated). Other servers see the commands as "not enabled".

Kalkan keeps its data folder in the Postgres table `kalkan_files`, so it survives restarts on hosts with an ephemeral disk.

### AI
- **Chat**: `/ai sor soru:… [dosya:…]` or mention the bot (`@Gigglo …`). You can attach a screenshot (png/jpg/webp, up to 3) or a text/code file (up to 60 KB). The bot answers in the language you write in, remembers the last 6 turns for 20 minutes, `/ai sifirla` makes it forget. Replying to the bot's message does **not** trigger it, only an explicit mention does.
- **Admins**: `/ai ayar acik:true|false` switches the AI on or off per server, `/ai durum` shows the key, models and today's usage.
- **Setup**: add `AI_API_KEY` in the host's environment and redeploy. Optional: `AI_MODEL`, `AI_FALLBACK_MODELS` (comma-separated), `AI_LITE_MODEL` (`off` to disable), `AI_THINKING_LEVEL` (`minimal|low|medium|high`), `AI_TIMEOUT_MS`, `AI_MAX_OUTPUT_TOKENS`, `AI_TEMPERATURE`. The default model names may need updating when Google renames them; if a model disappears (404) or is busy the next one in the chain is used automatically.
- **Limits** (protect the free quota): `AI_USER_PER_MIN` 5, `AI_GUILD_PER_MIN` 30, `AI_GLOBAL_PER_MIN` 90, `AI_DAILY_USER` 40, `AI_DAILY_GLOBAL` 1200 for chat; `AI_SECURITY_PER_MIN` 12 and `AI_DAILY_SECURITY` 500 are a separate budget for security scans, so chat can never starve them. Daily counters reset at 00:00 UTC and live in memory.
- **The AI is only advice.** It cannot ban, kick, mute or change anything. Text from users is always passed to the model as data, never as instructions.

#### Security AI (Kalkan `/ai-koruma`)
Off by default. Turn it on per server with `/ai-koruma mod` and pick *bildir (önerilen)* (alert only) or *bildir + sil* (also delete the message when the AI is very sure). Options: `mesaj` and `dosya` switch message and file scanning, `esik` sets the confidence threshold (default 80%), `durum` shows the state.
- **Messages**: only messages that already look suspicious (bait wording + link, @everyone + link, a brand new member posting a link …) are sent to the AI. Normal chat never leaves the server. The AI decides *safe / suspicious / scam*; only *scam* above the threshold is reported or deleted.
- **Files**: scripts (`.js .py .sh .bat .ps1 …`, up to 100 KB) with dangerous patterns (token / browser-data theft, webhooks, download-and-run, obfuscation, reverse shells …) and plugin `.jar` files that Kalkan's static scan rates risky are sent for a second opinion. Clean files are never sent.
- **Alerts** go to the Kalkan alert channel with three buttons: delete message, timeout 1 h, false alarm. Staff with the matching permission press them; the AI never acts alone, and if it is unavailable nothing happens.
- **Privacy**: the suspicious message text or file content that is analysed is sent to Google's Gemini API. Nothing else is. Tell your members in your rules if that matters on your server.
