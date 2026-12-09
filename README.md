# Gigglo

Gigglo is a global Discord bot: **games** (fun/casino/social commands with a shared economy; some are switched off, see below), **music** (Spotify links and song names), **protection** (Kalkan, an automatic security module), a **ticket system** and an **AI** (Gemini) that chats, reads screenshots / code and helps Kalkan spot scams and malicious files.

## How it works for every server
- **One set of commands, English names.** Every command, subcommand and option is in English (`/ticket setup`, `/config show`, `/ai ask` …). The language a server picks only changes what the bot *says*, never what the commands are called.
- **Language per server.** English by default. A server admin can switch to **Turkish** with `/admin` → Language (the owner can set a global default in `/owner`). Everything the bot writes (games, tickets, Kalkan, help) follows that choice. Only English and Turkish are supported; anything else falls back to English.
- **Works out of the box, customizable per server.** Nothing needs a server ID or manual enabling. Each system has sensible defaults (for example the ticket panel with its default types and welcome message) and each server can change them with the system's own commands. Settings are saved per server, so one server's choices never touch another.

| File | What it is |
| --- | --- |
| `index.ts` | Launcher (Render start command: `bun run index.ts`). Re-runs itself with a larger HTTP header limit, then loads `app.ts`. |
| `app.ts` | The real entry point. Keep-alive ping, loads the modules below, and holds `__disabledCmds` (commands switched off for this server setup; delete a name from the list to bring it back). |
| `legal.mjs` | Public `/terms` and `/privacy` pages (served by the bot, needed for Discord verification). Optional env: `CONTACT_EMAIL`, `SUPPORT_URL`. |
| `purge.mjs` | `/purge` chat cleaning with filters and confirmation. Tests: `bun test test/purge.test.mjs`. |
| `voice.mjs` + `voice-panel.mjs` | Voice Arena (`/voice`): voice XP, levels, streaks, quests, mystery drops, happy hours, live board, weekly server goal, and the admin settings menu. Tests: `bun test test/voice.test.mjs`. |
| `voice-clans.mjs` | Voice Arena Clan War (weekly team race, champion role, coin prize) and `/voice duel` (coin-staked voice time duels). |
| `voice-rooms.mjs` | Voice Arena private rooms: join a "create" channel, get your own room with a control panel, room levels and decorations. |
| `voice-games.mjs` | Voice Arena party games for people in the same voice channel: quiz, find the spy, two truths and a lie. |
| `voice-card.mjs` + `voice-wrapped.mjs` | Voice Wrapped (monthly recap poster) and the profile card, rendered as PNG with `@napi-rs/canvas`. |
Tests for the new voice modules: `bun test test/voice-ext.test.mjs`.
| `premium.mjs` | Premium plumbing (`/premium`). Off by default, see Premium below. Tests: `bun test test/premium.test.mjs`. |
| `mines.mjs` | Interactive Mines game (grid sizes, cash out, golden tile). Tests: `bun test test/mines.test.mjs`. |
| `help.mjs` | Categorized `/help` page (category dropdown, EN/TR). Commands are grouped by name in `CATEGORIES`; unlisted ones show under "Other". |
| `bot.tsx` | Games, economy, profile card, `/owner` and `/admin` panels, help. |
| `music.mjs` + `spotify.mjs` + `youtube.mjs` | Music module. Spotify is the front door (`/play` takes a Spotify track / album / playlist link or a song name), `spotify.mjs` is the small Web API client. Spotify gives no audio, so each song is matched to YouTube (by length, live/cover versions lose) right before it plays; `youtube.mjs` does the YouTube search and audio with youtubei.js (tries several clients), SoundCloud is the backup (it mostly serves 30 second previews). See Music below. Tests: `bun test test/spotify.test.mjs test/youtube.test.mjs test/music.test.mjs`. |
| `ticket.mjs` | Ticket system: panel with 7 type buttons, short form, private channel per ticket, claim / priority (🟢🟡🔴) / close, HTML transcript to the log channel and the opener, star rating, blacklist, auto-close. Tests: `bun test test/ticket.test.mjs`. |
| `ai.mjs` | AI (Google Gemini): `/ai ask`, `@mention` chat (screenshots and code files too), model fallback chain, per-user / server / global rate limits, and the security helpers used by Kalkan. Tests: `bun test test/ai.test.mjs`. |
| `kalkan-adapter.mjs` + `kalkan/` | Kalkan security module (anti-nuke, auto-moderation, raid shield, backups, recovery…). The adapter activates it in every server and keeps its data in Postgres. Tests: `bun test test/kalkan-adapter.test.mjs` and `cd kalkan && npm test`. |

## Environment variables
`DISCORD_TOKEN`, `CLIENT_ID`, `OWNER_IDS`, `DATABASE_URL` (Postgres, e.g. Neon) — required. Optional `EXTRA_OWNER_IDS` (comma-separated Discord IDs) adds more owners without touching `OWNER_IDS`.
`SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` — Spotify app keys for music (optional `SPOTIFY_MARKET`, default `US`). Without them `/play` still plays song names, but Spotify links say "Spotify isn't available". `YT_COOKIE` — optional (cookie header of a logged-in YouTube browser session), helps when YouTube says "sign in to confirm you're not a bot" to the server. `YT_PROXY` — optional (`http://user:pass@host:port`), sends all YouTube traffic through a proxy; needed when YouTube answers 403 to the hosting provider's IP addresses (check the Render logs for `youtube client … failed … 403`).
`AI_API_KEY` — optional, a Google AI Studio key (https://aistudio.google.com/apikey). Without it `/ai` answers "not set up" and the AI guard stays idle. See the AI section for the other `AI_*` settings.

### Music
`/play <song name or Spotify link>`, `/skip /pause /resume /stop /disconnect /nowplaying /queue /volume /loop` (also with the prefix). Search, links, cover art, title and length come from Spotify (client-credentials flow, `spotify.mjs`); the now-playing card links back to Spotify. YouTube and SoundCloud links are not accepted any more.
- Spotify never gives audio and does not allow streaming it, so the audio of every song is looked up right before it plays: YouTube first (the result closest in length wins, live/cover/remix/karaoke versions lose), SoundCloud as the backup. If YouTube fails, it is skipped for 10 minutes.
- Albums and playlists are queued instantly (up to 100 songs), audio is looked up song by song.
- Spotify's Development Mode apps (Feb 2026): the app owner needs an active Spotify Premium, search returns at most 10 results, and a playlist can only be read if the app owner owns or collaborates on it. Other playlists answer with "Spotify doesn't let me read that playlist"; albums, tracks and names always work.
- If Spotify has a hiccup, a song name falls back to a plain audio search so music keeps playing.
- **Backup audio** (`audius.mjs`): when YouTube fails, Audius (free, full length, mostly independent music) and then SoundCloud are tried, but only results that really are the Spotify song are accepted (every word of the title, the artist, length within a few seconds). A look-alike is never played; if nothing matches the song is skipped. `AUDIUS=off` turns Audius off, `AUDIUS_API` changes its host. Look for `[music] playing from audius:` in the logs.
- **Daily limit** (`music-limit.mjs`): every song that streams costs proxy traffic, so each person gets `MUSIC_DAILY_LIMIT_USER` songs per day (default 10) and the whole bot `MUSIC_DAILY_LIMIT_GLOBAL` (default 150); `0` = unlimited. Bot owners are not limited. Albums are trimmed to what is left, the message shows when it resets (UTC midnight). Counts live in Postgres (`music_usage`), and if the counter is down music keeps working. Tests: `bun test test/music-limit.test.mjs`.

### Voice Arena
`/voice me | top | channels | quests | war | duel | game | wrapped | forget | settings`. People earn XP for time spent **with other people** in voice (not deafened, not in the AFK channel, two minute-ticks in a row, so join/leave farming does not work). The bot never listens to audio.
- Levels (coins and optional reward roles), daily streaks with an XP bonus, daily quests (time, friends) plus extras (explore, weekly marathon), random mystery coin drops, happy hours, a live board message and a weekly server goal everyone shares.
- `/voice settings` opens a menu (Manage Server): General, XP & rules, Level rewards, Quests, Drops, Happy hour, Live board, Server goal. Everything is changed from the menu, nothing needs a command.
- **Clan War:** every week the voice time of each team is added up. Teams are made automatically (red/blue, up to four with premium) or come from server roles. The winners get coins and an optional champion role, a results post is made when the week ends (`/voice war` shows the live standings).
- **Duels:** `/voice duel user bet minutes` stakes coins on who spends more *active* voice time in the next 15-120 minutes. The opponent accepts with a button, both stakes are taken, the winner gets the pot minus 5%, a draw refunds both.
- **Private rooms:** members join the creator channel and get their own temporary voice room with an owner panel (lock, hide, rename, limit, kick, give ownership). Rooms level up with time spent together and unlock decorations. The bot needs **Manage Channels** and **Move Members**. Empty rooms are deleted.
- **Party games:** `/voice game quiz | spy | truths` for 2-12 people in the same voice channel, small coin prizes, a daily limit per server.
- **Voice Wrapped:** `/voice wrapped` makes a monthly recap poster (total time, active days, best day, favourite channel, top voice friends), `/voice me` shows a profile card. Admins can turn on an automatic recap post on the 1st of the month. Card themes: some are premium. The look is the Noir design by default (flat dark card with a very soft backdrop); `VOICE_CARD_DESIGN` (noir | poster | paper | blocks | sakura) switches the design.
- All of these are set up from `/voice settings` (sections War, Rooms, Party games, Wrapped).
- Admins can turn it off per server with the `voice_enabled` setting; `/voice forget` deletes a person's own stats, team and finished duels.

### Premium (off by default)
Nothing is sold yet. **Owner panel → Premium → `premium_enabled` is OFF**, so every feature is free for everyone. When you switch it ON, premium-marked features (more reward roles, higher streak bonus, extra quests and custom targets, custom drops, scheduled happy hour, up to 4 war teams, room decorations, Wrapped themes, more party games per day) need a premium server. Give one with `/premium grant server_id [days] [note]` (owner only), remove with `/premium revoke`, list with `/premium list`. Everyone can see their plan with `/premium status`. New premium features are added once in `FEATURES` inside `premium.mjs` and read with `G.premium.value(guildId, 'feature')`.

### Purge (chat cleaning)
`/purge amount:<1-500> [filter] [user] [contains] [channel]` deletes recent messages with smart filters (needs **Manage Messages** for you and the bot).
- Filters: all, humans only, bots only, with links, with invites, with attachments, with embeds, with mentions. Combine them with a specific user and/or a text snippet.
- Looks through the latest 1000 messages for matches, skips pinned messages, and never touches messages older than 14 days (Discord cannot bulk delete them).
- More than 100 matches ask for confirmation first (Delete / Cancel, only the person who ran it can press them). The result is shown only to you.

### Mines
`/mines bet:<n> [size] [mines]` is an interactive game: click tiles on a button grid, every safe 💎 raises the multiplier, a 💣 ends the game and **Cash Out** takes the win.
- **Default is the classic 3×3** (2 mines). `size:hard` gives 4×4 (4 mines), `size:extreme` gives 5×4 (6 mines); `mines:` sets your own number of mines (more mines = more risk and payout).
- Live display of what you would get now and for the next tile; a rare golden tile 🌟 (10% of games) multiplies your payout by 1.5; payouts are capped at 50x; 6% house edge on every step.
- Only the player can click; idle games cash out automatically after 90 s (bet refunded if nothing was revealed). Games are kept in Postgres (`mines_games`), so they survive restarts. Bet limits use the usual `mines_max_bet` / `min_bet` settings.

### Ticket system
Works with **no setup at all** once a staff member runs `/ticket setup` (every option is optional), and everything can be customized per server. System messages (panel, welcome message, buttons, DMs) are in the server's language.
1. Give the bot **Manage Channels** and **Manage Roles** (it must also see the category you pick).
2. `/ticket setup [panel-channel] [category] [log-channel] [staff-role] [max-open]` posts the panel and saves the settings. Anything you leave out gets a default: the panel goes in the current channel, a private **Tickets** category and a **ticket-logs** channel are created. `/ticket status` shows what is set up and what is still default.
3. **Make it yours** (admins; Manage Server / Administrator or bot owners):
   - `/ticket panel edit` changes the panel text (title, description, footer) or style (color, image, thumbnail); `/ticket panel send` posts it again or moves it to another channel.
   - `/ticket type list | add | edit | remove | reset` manages the ticket types and their forms (`reset` returns to the built-in defaults).
   - `/ticket welcome` changes the message posted in every new ticket.
   - `/ticket settings [max-open] [rating-dm] [transcript-dm]` changes limits and behavior and shows the current values.
   - `/ticket staff add | remove | list` manages the support roles (pick roles from the list, no IDs).
4. Inside a ticket: `/ticket add` / `/ticket remove` add or remove a person (staff only).
5. **Priority** button (staff): pick 🟢 low / 🟡 medium / 🔴 high (or clear). The embed colour changes and the channel name gets the emoji (`🔴-ticket-0042-name`). Discord allows only about 2 renames per 10 minutes per channel, so a very fast second change may show up a few minutes late.
6. **Rating**: when a ticket closes the opener gets a DM with 1–5 star buttons (can be turned off with `/ticket settings rating-dm:false`); the rating is added to the log message. `/ticket stats` (staff) shows totals, average rating and the most active staff.
7. **Blacklist** (admins): `/ticket blacklist add | remove | list`. Blocked users cannot open tickets.
8. **Auto-close** (admins): `/ticket autoclose hours:48` (default 48, `0` = off). After 75% of the silence limit the bot warns in the ticket; at 100% it closes it (transcript, log and rating DM as usual). Any new message, claim or priority change counts as activity. After bot downtime it warns first and closes at least a few hours later.

Data lives in the Postgres tables `ticket_config` and `tickets` (created automatically; new columns are added on startup).

### Security module (Kalkan)
Kalkan is **on in every server automatically**: no server IDs, no owner switch. Just invite the bot with the permissions you want it to use.
1. Enable **Server Members Intent** (and Message Content Intent) for the bot in the Discord Developer Portal.
2. Set a random `DATA_KEY` (at least 12 characters) in the host's environment and redeploy. `KALKAN=0` switches the whole module off; `SECURITY_DISABLED_GUILD_IDS` (comma-separated) is an optional opt-out list for single servers.
3. **Defaults for servers that never configured it:** threat protection is on (malicious files, scam links, anti-nuke, raid shield, honeypots, backups), while chat filters (profanity, ads, invite blocking, spam) stay **off** until an admin turns them on with `/config`. Servers keep their own settings from then on; Kalkan's messages follow the server's language.

Main commands (all English; admins see the ones they may use): `/config show | channel | trusted | exempt-role | file-allow | module | link-allow | profanity-level | profanity-word | night-mode | verification-role | jit | quiz-role | punishment | value`, `/panic`, `/raid`, `/verification setup | status | remove`, `/backup create | list | restore`, `/recovery …`, `/account link | code | status | unlink`, `/elevate request | drop | revoke | list`, `/watch add | remove | list | report | note`, `/report-user`, `/blocklist`, `/incident`, `/status`, `/security`, `/audit`, `/member info | rollback`, `/honeypot setup | remove`, `/bot-allow add | remove | list`, `/scan-file`, `/scan-link`, `/ai-guard`, `/quiz`, and the member privacy commands `/my-data`, `/export-data`, `/delete-my-data`, `/opt-in`, `/opt-out`, `/access-log`. Durations accept `30s`, `5m`, `2h`, `7d`, `2w` (`s` = seconds).

Kalkan keeps its data folder in the Postgres table `kalkan_files`, so it survives restarts on hosts with an ephemeral disk.

### AI
- **Chat**: `/ai ask question:… [file:…]` or mention the bot (`@Gigglo …`). You can attach a screenshot (png/jpg/webp, up to 3) or a text/code file (up to 60 KB). The bot answers in the language you write in, remembers the last 6 turns for 20 minutes, `/ai reset` makes it forget. Replying to the bot's message does **not** trigger it, only an explicit mention does.
- **Admins**: `/ai toggle enabled:true|false` switches the AI on or off per server, `/ai status` shows the key, models and today's usage.
- **Setup**: add `AI_API_KEY` in the host's environment and redeploy. Optional: `AI_MODEL`, `AI_FALLBACK_MODELS` (comma-separated), `AI_LITE_MODEL` (`off` to disable), `AI_THINKING_LEVEL` (`minimal|low|medium|high`), `AI_TIMEOUT_MS`, `AI_MAX_OUTPUT_TOKENS`, `AI_TEMPERATURE`. The default model names may need updating when Google renames them; if a model disappears (404) or is busy the next one in the chain is used automatically.
- **Limits** (protect the free quota): `AI_USER_PER_MIN` 5, `AI_GUILD_PER_MIN` 30, `AI_GLOBAL_PER_MIN` 90, `AI_DAILY_USER` 40, `AI_DAILY_GLOBAL` 1200 for chat; `AI_SECURITY_PER_MIN` 12 and `AI_DAILY_SECURITY` 500 are a separate budget for security scans, so chat can never starve them. Daily counters reset at 00:00 UTC and live in memory.
- **The AI is only advice.** It cannot ban, kick, mute or change anything. Text from users is always passed to the model as data, never as instructions.

#### Security AI (Kalkan `/ai-guard`)
Off by default. Turn it on per server with `/ai-guard mode` and pick *alert* (recommended, alert only) or *delete* (also delete the message when the AI is very sure). Options: `/ai-guard messages` and `/ai-guard files` switch message and file scanning, `/ai-guard threshold` sets the confidence threshold in percent (default 80), `/ai-guard status` shows the state.
- **Messages**: only messages that already look suspicious (bait wording + link, @everyone + link, a brand new member posting a link …) are sent to the AI. Normal chat never leaves the server. The AI decides *safe / suspicious / scam*; only *scam* above the threshold is reported or deleted.
- **Files**: scripts (`.js .py .sh .bat .ps1 …`, up to 100 KB) with dangerous patterns (token / browser-data theft, webhooks, download-and-run, obfuscation, reverse shells …) and plugin `.jar` files that Kalkan's static scan rates risky are sent for a second opinion. Clean files are never sent.
- **Alerts** go to the Kalkan alert channel with three buttons: delete message, timeout 1 h, false alarm. Staff with the matching permission press them; the AI never acts alone, and if it is unavailable nothing happens.
- **Privacy**: the suspicious message text or file content that is analysed is sent to Google's Gemini API. Nothing else is. Tell your members in your rules if that matters on your server.
