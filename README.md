# Gigglo

Gigglo is a global Discord bot: **games** (fun/casino/social commands with a shared economy; some are switched off, see below), **music** (Audius, Jamendo), **protection** (Kalkan, an automatic security module), a **ticket system** and an **AI** (Gemini) that chats, reads screenshots / code and helps Kalkan spot scams and malicious files.

## How it works for every server
- **One set of commands, English names.** Every command, subcommand and option is in English (`/ticket setup`, `/config show`, `/ai ask` …). The language a server picks only changes what the bot *says*, never what the commands are called.
- **Language per server.** English by default. A server admin can choose **English, Turkish or Azerbaijani** with `/admin` → Language (the owner can set a global default in `/owner`). Bot replies follow that choice; unsupported values fall back to English.
- **Works out of the box, customizable per server.** Nothing needs a server ID or manual enabling. Each system has sensible defaults (for example the ticket panel with its default types and welcome message) and each server can change them with the system's own commands. Settings are saved per server, so one server's choices never touch another.

| File | What it is |
| --- | --- |
| `index.ts` | Launcher (Render start command: `bun run index.ts`). Re-runs itself with a larger HTTP header limit, then loads `app.ts`. |
| `app.ts` | The real entry point. Keep-alive ping, loads the modules below, and holds `__disabledCmds` (commands switched off for this server setup; delete a name from the list to bring it back). |
| `legal.mjs` | Public `/terms` and `/privacy` pages (served by the bot, needed for Discord verification). Optional env: `CONTACT_EMAIL`, `SUPPORT_URL`. |
| `roles.mjs` + `roles-*.mjs` | **Role Studio** (`/roles`): role panels with buttons and/or a dropdown, a full editor and the member click handling. `roles-core.mjs` = model, safety rules and storage, `roles-view.mjs` = Components V2 messages, `roles-card.mjs` = banner picture, `roles-text.mjs` = words. `dashboard-roles.mjs` + `site/assets/roles-page.js` = the same panels on the website. Test: `bun test test/roles.test.mjs`. |
| `mod.mjs`, `mod-core.mjs`, `mod-card.mjs` | Moderation: `/ban /kick /mute /warn` + `/mod` (panel, unban, unmute, history, case, unwarn, slowmode, lock, unlock, nick, role, config) and the right-click menus **Moderate** and **Delete & warn**. Tests: `bun test test/mod-core.test.mjs test/mod.test.mjs`. |
| `site-status.mjs` | The status line: the normal rotating statuses plus "Our website is live!" with the site address, which stays longer. Env (all optional): `SITE_STATUS=0` (off), `SITE_STATUS_SECONDS` (default 300), `SITE_STATUS_TEXT`. Test: `bun test test/site-status.test.mjs`. |
| `partner.mjs` | A **Partner** page in `/help` (logo banner + buttons "Go to the official store" / "Join our community", English only; links `KAFKAZ_SHOP_URL`, `KAFKAZ_INVITE_URL`, https only; hidden when `PARTNER_STATUS=0`; banner in `partner-card.mjs`). Logo: `assets/kafkaz-shop.png`. Test: `bun test test/partner.test.mjs`. |
| `purge.mjs` | `/purge` chat cleaning with filters and confirmation. Tests: `bun test test/purge.test.mjs`. |
| `voice.mjs` + `voice-panel.mjs` | Voice Arena (`/voice`): voice XP, levels, streaks, quests, mystery drops, happy hours, live board, weekly server goal, and the admin settings menu. Tests: `bun test test/voice.test.mjs`. |
| `voice-clans.mjs` | Voice Arena Clan War (weekly team race, champion role, coin prize) and `/voice duel` (coin-staked voice time duels). |
| `voice-rooms.mjs` | Voice Arena private rooms: join a "create" channel, get your own room with a control panel, room levels and decorations. |
| `voice-games.mjs` | Voice Arena party games for people in the same voice channel: quiz, find the spy, two truths and a lie. |
| `voice-card.mjs` + `voice-wrapped.mjs` | Voice Wrapped (monthly recap poster) and the profile card, rendered as PNG with `@napi-rs/canvas`. |
Tests for the new voice modules: `bun test test/voice-ext.test.mjs`.
| `premium.mjs` | Premium plumbing (`/premium`). Off by default, see Premium below. Tests: `bun test test/premium.test.mjs`. |
| `mines.mjs` | Interactive Mines game (grid sizes, cash out, golden tile). Tests: `bun test test/mines.test.mjs`. |
| `help.mjs` | Categorized `/help` page (category dropdown, EN/TR/AZ). Commands are grouped by name in `CATEGORIES`; unlisted ones show under "Other". |
| `voice-help-card.mjs` | Banner image for the Voice Arena page of `/help` (sound-wave + four feature tiles, via `globalThis.__voiceHelpCard`; text-only if drawing fails). That page lists every `/voice` subcommand in groups and gives admins a 🎙️ **Voice Setup** button (`vs:open:<uid>`, opens the same panel as `/voice settings`). Test: `bun test test/voice-help-card.test.mjs`. |
| `anime-gif.mjs` | Random anime GIFs for `/slap` (free nekos.best API, waifu.pics as back-up). Fetches a pool of 20 at once, hands each out once (no repeats), validates host/https/.gif; if no source answers `/slap` shows its normal text. Test: `bun test test/anime-gif.test.mjs`. |
| `love.mjs` | `/love @user` Love Meter from **real data** (no dice): voice time together (Voice Arena counters), replies/mentions, reactions, `/hug` `/pat` `/kiss` and active days over the last 30 days. Only counts are stored (table `love_daily`, 90 days), never message text; with no shared activity it shows "not enough data" instead of a number. Toggle: setting `love_enabled`. Test: `bun test test/love.test.mjs`. |
| `guard-card.mjs` | Banner image (security-score ring + setup checklist) for the Guard Setup panel. Drawn on demand through `globalThis.__guardCard`; if drawing fails the panel simply shows text. Test: `bun test test/guard-card.test.mjs`. |
| `exempt-card.mjs` | Banner image (five tiles: roles, channels, links, files, trusted people) for the Exemptions page of Guard Setup, via `globalThis.__exemptCard`; text fallback if drawing fails. Test: `bun test test/exempt-card.test.mjs`. |
| `notice-card.mjs` | Banner image (bell, on/off state, mini/medium/full previews, topic chips) for the Owner alerts panel. Drawn on demand through `globalThis.__noticeCard`. Test: `bun test test/notice-card.test.mjs`. |
| `bot.tsx` | Games, economy, profile card, `/owner` and `/admin` panels, help. |
| `music.mjs` + `audius.mjs` + `music-limit.mjs` | Music module. Sources are Audius and Jamendo: `/play` takes a song name or an audius.co link, `audius.mjs` / `jamendo.mjs` are the small API clients (search, cover art, audio stream). Optional daily limits in `music-limit.mjs`. See Music below. Tests: `bun test test/audius.test.mjs test/music.test.mjs test/music-limit.test.mjs`. |
| `ticket.mjs` | Ticket system: panel with 7 type buttons, short form, private channel per ticket, claim / priority (🟢🟡🔴) / close, HTML transcript to the log channel and the opener, star rating, blacklist, auto-close. Tests: `bun test test/ticket.test.mjs`. |
| `ai.mjs` | AI (Google Gemini): `/ai ask`, `@mention` chat (screenshots and code files too), model fallback chain, per-user / server / global rate limits, and the security helpers used by Kalkan. Tests: `bun test test/ai.test.mjs`. |
| `kalkan-adapter.mjs` + `kalkan/` | Kalkan security module (anti-nuke, auto-moderation, raid shield, backups, recovery…). The adapter activates it in every server and keeps its data in Postgres. Tests: `bun test test/kalkan-adapter.test.mjs` and `cd kalkan && npm test`. |
| `serversetup.mjs` + `setup-*.mjs` | **AI Server Setup** (`/setup`, also a Server Setup page in `/help`): describe a server (or pick one of 8 built-in templates, import a Discord template link or a Gigglo `.json`, export your own server) and Gigglo builds the roles, categories, channels, permissions, welcome/rules posts and the Gigglo features. `setup-core.mjs` = plan model + validator + prompts, `setup-templates.mjs` = templates (EN/TR), `setup-apply.mjs` = the build and undo, `setup-card.mjs` = banner pictures, `serversetup.mjs` = the interface. See Server setup below. Tests: `bun test test/setup-core.test.mjs test/setup-apply.test.mjs test/serversetup.test.mjs`. |
| `dashboard.mjs` + `dashboard-core.mjs` + `dashboard-modules.mjs` | Website and dashboard server: the static site, Discord login (OAuth2), sessions, the JSON API and the per-module forms. See Website and dashboard below. Tests: `bun test test/dashboard-core.test.mjs test/dashboard.test.mjs test/site.test.mjs`. |
| `site/` | The pages and files the website serves (`index.html`, `commands.html`, `dashboard.html`, `assets/`). No build step, no inline script or style (strict CSP), fonts and icons are self-hosted. |

## Environment variables
`DISCORD_TOKEN`, `CLIENT_ID`, `OWNER_IDS`, `DATABASE_URL` (Postgres, e.g. Neon) — required. Optional `EXTRA_OWNER_IDS` (comma-separated Discord IDs) adds more owners without touching `OWNER_IDS`.
`AI_API_KEY` — optional, a Google AI Studio key (https://aistudio.google.com/apikey). Without it `/ai` answers "not set up" and the AI guard stays idle. See the AI section for the other `AI_*` settings.


### Music
`/play <song name or Audius link>`, `/skip /pause /resume /stop /nowplaying /queue /volume /loop` (also with the prefix; `disconnect`, `dc` and `leave` are text aliases of stop). Search, links, cover art and the audio itself come from [Audius](https://audius.co) (free, no key). Spotify and YouTube are not used any more: Spotify gives no audio and needs an owner with Premium, and YouTube blocks the hosting provider's IP.
- Audius has mostly independent music (electronic, hip-hop, remixes). Big label pop is mostly missing, so some songs will not be found. A song name plays the best match (a result with every word of the query is preferred); an audius.co track or playlist link plays exactly that.
- **Control panel**: the now-playing message has buttons (pause/resume, skip, shuffle, loop, stop, volume -/+, queue). Only people in the bot's voice channel can use them; only the newest panel stays live.
- **Pick menu**: `/play <name>` lists the matches from both sources in a select menu (60 s, only the person who searched can choose). Turn it off with the `music_pick` setting to play the best match at once.
- **Jamendo** (`jamendo.mjs`) is a second source with a bigger independent catalog. It needs a free `JAMENDO_CLIENT_ID` (devportal.jamendo.com); without it only Audius is used. A name search asks both at once and plays the result that has every word of the query (Audius wins ties); if one is down the other still answers. Many Jamendo tracks are Creative Commons non-commercial: do not sell access to this source.
- The audio is fetched by the bot itself, so failures are explicit in the Render logs (`audius stream failed: ... HTTP 404` / `no answer in 12s` / `unexpected content type`) and a failed stream is retried once. `AUDIUS_API` changes the API host.
- **Daily limit** (`music-limit.mjs`, off by default): `MUSIC_DAILY_LIMIT_USER` songs per person and `MUSIC_DAILY_LIMIT_GLOBAL` for the whole bot per day (`0` = unlimited). Bot owners are never limited. Counts live in Postgres (`music_usage`), and if the counter is down music keeps working.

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
`/purge amount:<1-500> [filter] [user] [contains] [channel]` deletes recent messages with smart filters (needs **Manage Messages** for you and the bot; for a `channel:` other than the current one you also need **View Channel**, **Read Message History** and **Manage Messages** in that channel).
- Filters: all, humans only, bots only, with links, with invites, with attachments, with embeds, with mentions. Combine them with a specific user and/or a text snippet.
- Looks through the latest 1000 messages for matches, skips pinned messages, and never touches messages older than 14 days (Discord cannot bulk delete them).
- More than 100 matches ask for confirmation first (Delete / Cancel, only the person who ran it can press them). The result is shown only to you.

### Moderation (`/ban /kick /mute /warn /mod`)
- Every action is a numbered **case** (tables `mod_cases`, `mod_config`, `mod_tasks`, created automatically). The result is a banner card with **Undo** and **History** buttons; the person can be told by DM and every case can go to a mod-log channel.
- Quick use: right-click a person → **Apps → Moderate** opens a panel (Warn / Kick / Ban buttons with a reason box, a "mute for…" menu, history). Right-click a message → **Delete & warn**. `/mute duration:` and `/ban duration:` suggest `10m`, `1h`, `1d`… and accept things like `1h30m`, `2d`, `1w` (mute max 28 days; a ban with a length ends by itself, checked every minute).
- Safety: nobody can act on themselves, the bot, the server owner or someone whose highest role is not below theirs **and** the bot's; administrators cannot be muted (Discord rule); the moderator's own permission is re-checked on every button.
- Warnings add up: `/mod config mute_at:3 mute_minutes:60 ban_at:0` (defaults: mute at 3 warnings for 60 min, never ban). `/mod unwarn` removes one warning (case number) or all of a person.
- Needed bot permissions: Ban Members, Kick Members, Timeout Members; Manage Channels / Nicknames / Roles for `/mod slowmode|lock|unlock|nick|role`. The bot's role must be above the people it moderates.
- Discord allows 100 slash commands: with these five Gigglo uses 99 (`/kill` and `/lick` included). Add new features as sub-commands.

### Role Studio (self-assignable roles)
- `/roles` opens the studio (needs **Manage Roles**): make up to 25 panels per server, or create colour / notification roles and their panel in one click.
- Each panel is a Components V2 message with **buttons, a dropdown or both**: title, text, footer, side colour, automatic banner (drawn with the role names) or your own image, small picture, role list, and per role a label, emoji, description, button colour and position.
- Rules: add or remove, only one, verify (add only) or remove only; a maximum number per member; a required role; a “Remove all” button.
- Publish to any text channel. Every later change updates the live message; choosing another channel moves it.
- Safety: managed roles, `@everyone`, roles with staff permissions and roles above the bot are never handed out (re-checked on every click); admins can only add roles below their own highest role.
- The website has the same editor (**Dashboard → Role panels**) with a live preview of the Discord message. It needs Manage Server to log in to the server plus **Manage Roles**, and follows the same safety rules.
- Panels made with the old `/roles panel` are moved into the studio automatically and their posted menus keep working. The studio speaks English and Turkish; members also get Azerbaijani.
- The automatic banner is served by the bot's web server, so it needs a public address (`PUBLIC_URL`, `DASHBOARD_URL` or Render's `RENDER_EXTERNAL_URL`).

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

#### Exemptions menu (/help → Guard Setup → Exemptions)
One place for "who or where may skip what", replacing the separate `/config exempt-role`, `link-allow`, `file-allow` and `trusted` commands (they still work):
- **Exempt roles** skip every chat filter (links, invites, ads, profanity, spam) and the AI guard. **Exempt channels** switch the chat filters off in a channel; a category covers all its channels and threads.
- **Link permissions**: roles / channels that may post links and invites while every other filter still applies to them, plus allowed sites and invite codes (added through a text box) and the well-known-sites / smart-link-check switches.
- **File permissions**: roles / channels / file types that may post normally blocked files, and whether trusted people may post any file.
- **Trusted people** (max 15, no bots): skip all filters and anti-nuke.
- Scam links, look-alikes, executables and leaked tokens are caught for everybody, exempt or not. Only the server owner (or the bot owner) can edit; other staff see the pages read-only. Every change goes to the audit log and the alert channel.

#### Link Intel (smart link and file reputation)
Instead of blocking every unknown link blindly, Kalkan now checks whether an address is actually bad (`modules/reputation.js`). Per server: `/config value automod.links.smart true|false` (default on; the *strict* protection level turns it off).
- **What is checked:** public phishing feeds (Phishing.Database, a Discord phishing list and DevSpen's scam list, downloaded in the background every 6 h and checked locally, so message text never leaves the bot), lookalike / fake-brand addresses (`disc0rd-gift.com`, `discord.com.login.ru`), suspicious address patterns, and the **domain's age** through the free keyless RDAP service. A domain registered days ago is suspicious; a clean domain older than 30 days is let through.
- **Verdicts:** *bad* (in a feed, VirusTotal ≥ 3 engines, Safe Browsing match) → deleted, 1 h timeout; *suspicious* → deleted with the reason; *clean* → allowed; *unknown* (lookup failed, no data, shared hosting such as `github.io`) → blocked exactly as before. Only positive evidence lets an unknown link through. Never more than 3 lookups per message, 8 s limit, results cached.
- **Files:** attachments the extension rules allow (archives, PDF, Office, HTML/SVG) are also refused when their SHA-256 is already known to be malicious (local blocklist or VirusTotal). Needs a VirusTotal key or at least one known bad hash.
- **The bot never opens the linked page itself** (no IP leak): only the feeds and the lookup services below are contacted.
- **Optional env:** `VIRUSTOTAL_API_KEY` (domain + file hash lookups; the free tier allows 4 requests/min and 500/day, non-commercial use only; the bot stays under that), `GOOGLE_SAFE_BROWSING_KEY` (Google sees the link URLs it checks; free for non-commercial use), `REPUTATION=0` (turns everything off), `REPUTATION_FEEDS` (comma-separated HTTPS feed URLs replacing the defaults; `0` = no feeds).

Kalkan keeps its data folder in the Postgres table `kalkan_files`, so it survives restarts on hosts with an ephemeral disk.

### AI
- **Chat**: `/ai ask question:… [file:…]` or mention the bot (`@Gigglo …`). You can attach a screenshot (png/jpg/webp, up to 3) or a text/code file (up to 60 KB). The bot answers in the language you write in, remembers the last 6 turns for 20 minutes, `/ai reset` makes it forget. Replying to the bot's message does **not** trigger it, only an explicit mention does.
- **Replies and speed**: reply (Discord reply) to any answer of the AI and it continues the chat; the replied message is given to it as context, so short follow-ups like "and the second one?" work. `@Gigglo` while replying to someone else's message (or under a screenshot) makes it answer that message. Answers appear after the first words and grow while they are written (edited about every 1.2 s), the typing indicator stays on, short casual messages use minimal thinking, a slow or busy model is given up after a few seconds and the next one in the chain takes over. A plain reply is ignored when it pings somebody else, or when the AI is switched off. Tuning: `AI_STREAM=0` turns the live writing off, `AI_CHAT_THINKING` (`auto|minimal|low|medium|high`, default `auto`), `AI_CHAT_TIMEOUT_MS` (20000), `AI_FIRST_TOKEN_MS` (12000). The ids of the AI's messages are kept 14 days in the `ai_replies` table.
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

## Add to my apps (user install)

People can add Gigglo to their own Discord account ("Add to my apps") and use a few commands in DMs, group chats and servers that do not have the bot. `/apps` (also **/help → My Apps**) shows a card that explains it, with the install button; `/help` outside a server shows the same card.

- **One-time setup in the Discord Developer Portal**: your application → **Installation** → under *Installation Contexts* tick **User Install**, and make sure the default install settings list the `applications.commands` scope. Without this the button opens but Discord refuses the install. The bot registers its commands with user-install support on every start (if Discord rejects the new fields it registers them the old way and logs `[apps] registering with user-install fields failed`).
- **What works there**: `/hug /slap /pat /kiss /kill /lick /8ball /roast /compliment /ship /rate /fight /fact /joke /wyr /horoscope /ai ask /ai reset /apps` (list: `PORTABLE` in `apps.mjs`). They only get the command itself (the people picked, the question, an attachment), never the chat. Every other command stays server-only (`contexts: [Guild]`) and is not even offered outside servers. Switch-offs set by the bot owner still apply.
- **Language** outside a server: the person's Discord language (Turkish → Turkish, anything else → English). Inside a server that has the bot, the server setting is used as before.
- `BOT_INVITE_URL` (optional): a Discord invite link; when set, the card also gets an **Add to a server** button.
- To make another command portable: it must only use `e.options`, `e.user`, `e.reply/followUp` and `e.guildId` for settings (never `e.guild`, `e.member`, `e.channel`); add its name to `PORTABLE`. `test/apps.test.mjs` fails if a portable command touches those.

## Emojis

Gigglo has its own emoji set, Prism (60 glossy gradient tiles with white glyphs: ✅ ❌ ⚠ ℹ 🔒 🛡 🎵 🏆 …). At startup `emoji.mjs` uploads the PNGs in `emoji/` as the bot's *application emojis* (named `g2_<name>`, nothing to set up, they work in every server and in DMs) and from then on message text shows them instead of the plain unicode emojis.

- Only message text is changed (content, embed title/description/fields, text displays); buttons, menus, footers and author lines keep unicode because custom emojis do not render there.
- If anything fails (rate limit, offline) the unicode emojis simply stay. `GG_EMOJI=0` switches the whole thing off.
- Change the art in `emoji-art.mjs`, run `bun run emoji:build` (add a path to also get a preview sheet), and give `PREFIX` in `emoji.mjs` a new value (or delete the changed emoji in the Developer Portal, Emojis tab), then redeploy. The earlier `gg_` set stays uploaded so old messages still show it.


### Emoji packs (`emoji-packs.mjs`)
84 more emojis in `emoji/packs/` (list: `manifest.json`): animated hug / kiss / pat, Bubu & Dudu, blurple Discord-style UI icons, Discord utility icons and 15 pastel treasure chests. They are uploaded once as application emojis named `ggp_<name>` (the first start uploads them in the background, so they show up a few minutes later; a failed upload is retried at the next start). Until an emoji exists nothing changes in the messages. `EMOJI_PACKS=0` switches it off.
- `/hug` `/kiss` `/pat`: a random animated emoji above the card (alone in the message, so Discord shows it big).
- `/daily`: a pastel chest in the title, a different colour for every streak day.
- `/love`: Bubu & Dudu above the hearts. Winter Fest hub and welcome card: a winter Bubu in the title.
- `/help`: the category menu uses the blurple icons. Moderation panel and result card: report/rules icons on Warn and History.
- Other modules can use `globalThis.__pack.str(key)`, `.obj(key)` (buttons/menus), `.pick(group)`, `.chest(n)`.

## Message layout (Components V2) and transparent look

- `v2.mjs` has `card({ title, text, thumb, fields, rows, footer })`: one container with no stripe colour, so it blends into the chat background. The music panel, the pick menu, `/queue` and `/help` use it. A V2 message cannot carry `content` or embeds, and the flag can never be removed from it, so every later edit of such a message must be V2 too (`plain(text)` for short texts).
- Embeds still exist elsewhere (profile, tickets, games). Their default colour is now `#2B2D31`, Discord's dark embed background, so the stripe looks transparent. It is still the per-server `embed_color` setting; status colours (win/lose, ticket priority) are kept on purpose.
- Next to migrate: voice panel, ticket panel, games.

## Profile card

`/profile` (aliases `/profil`, `/level`) draws `profile-card.mjs`: Noir look in Gigglo green (avatar with a level-progress ring, XP bar, balance / daily streak / total XP / rank; top 3 ranks get gold, silver, bronze). From Dec 1 to Jan 10 it automatically gets the New Year look (Santa hat on the avatar, soft snow, gold line). `CARD_SEASON=winter` forces that look, `CARD_SEASON=off` keeps it plain all year. If the new card ever fails to draw, the command falls back to the old one.

## Winter Fest (New Year festival)

On by default in every server from **Dec 1 to Jan 10**, no setup needed (`fest-core.mjs` rules, `fest.mjs` engine and Components V2 cards, `fest-text.mjs` EN/TR texts). It is separate from the normal profile level.

- **Festival level (0–40)** from Snow Points (SP) with titles from *Snowflake* to *New Year Legend*; every level pays coins.
- **SP sources:** chatting (cooldown + daily cap), the advent calendar, falling gifts, `/snowball`, daily quests, midnight fireworks, liked wishes.
- **Advent calendar:** one door per day (Dec 1 – Jan 1 = 32 doors), big rewards on 24, 25, 31 and the New Year door, streak bonus from 3 days.
- **Teams:** 🎅 Santa, 🧝 Elf, ⛄ Frost. New players join the weakest team automatically, one free change, then once per 24 h. SP counts for the team you were in when you earned it.
- **Gift drops:** in busy channels about every 40 minutes (common / rare / legendary), the first click wins, it melts after 3 minutes.
- **Giant Snowman:** every 10 SP is 1 snow for the whole server; each finished part pays everyone who helped.
- **Daily quests** (3 per day, same for everyone, mega bonus), **wishes** (`/wish`, likes give the author SP), **coin gifts** (`/gift`, 5% winter tax), **leaderboards** (SP, teams, snowballs, generosity).
- **New Year fireworks:** at local midnight a public card with a launch button for 20 minutes; the top 3 launchers get bonus coins. Only if the bot is online within 6 hours after midnight.
- **Commands:** `/fest` (hub with all panels), `/snowball`, `/wish`, `/gift`. Admins (Manage Server) get a settings page in `/fest`: festival on/off, drops on/off, drop/announcement channel, time zone (default UTC+3), and a "drop a gift now" test button.
- **Festival Mode (`/fest` → Setup, admins):** one tap creates a `🎄 Winter Fest` category with a `❄️┃festival` channel (drops and announcements go there, a welcome card is pinned), 3 team roles and 9 level-title roles (members get theirs automatically and they follow level-ups and team changes), and turns the festival level into the server's level: while it is on, `/profile` and `/level` show the festival level (Snow Points, title, SP rank) instead of the normal XP level. Needs **Manage Channels** and **Manage Roles** (the page shows what is missing; Repair fixes it). **Restore** (with a confirm step) deletes only what the setup created and brings the normal level back; festival points are kept. After Jan 10 it ends by itself: a thank-you card with the winning team and top 3, the roles are removed, the normal level is back and the festival channel stays.
- **Storage:** one small table `fest_kv(guild_id, key, data)` created automatically, written behind a cache every 10 s. `FEST_START` / `FEST_END` (YYYY-MM-DD) change the season, `FEST_FORCE=on|off` forces it on or off for testing.

## Server setup (`/setup`)

Needs **Manage Server** (the bot owner too). Gigglo needs **Administrator**, or **Manage Roles + Manage Channels**; if something is missing the build is refused with a clear message and nothing is changed.

- **Ways to start:** `/setup` opens a private menu (✨ Build with AI, 📚 Templates, 📥 Import, 📤 Export, ↩️ Undo last). Shortcuts: `/setup prompt:<text>`, `/setup link:<discord.new link or code>`, `/setup file:<gigglo template .json>` (file first, then link, then prompt). Export gives a `.json` of your server's roles, channels and permissions (no messages, no members) that any server can import.
- **Always a preview first:** a banner and a short summary with the counts, the Gigglo features it will set up and anything the safety checks adjusted. Buttons: **Build it**, **Change with AI** (describe what to change, the AI edits the plan), **Cancel**, toggles for *Gigglo features*, *Posts* (welcome/rules messages) and *Names* (emoji or clean), and *Save file*.
- **It only adds.** Nothing existing is renamed, changed or deleted; roles and channels with the same name are reused, so running it twice does not duplicate. Welcome/rules posts go only into channels it just created. Progress is shown live; the done card lists what was created, reused or failed, and has **Undo**, which deletes exactly what that setup created (after a confirmation). The undo record is kept in memory and in the `setup_undo` table when the database answers (so it survives a restart); one record per server, the newest.
- **Gigglo features it can set up** (only the ones the plan asks for, each reports ✅ / ⚠️): **Tickets** (private Tickets category, `ticket-logs`, staff roles, panel posted), **Guard** (preset level + alert channel; skipped if the security module is off), **Mod log** channel, **Voice Arena private rooms** (creator channel), **Self roles** (a role menu; members toggle roles, and every press re-checks that the role is still harmless).
- **Safety:** everything (AI output, template files, Discord templates, the live-server export) goes through one validator: links, invites and mentions are stripped from posts; Administrator, Manage Server and Manage Webhooks are never given to any role; self-pick roles can't carry permissions; sizes are capped (40 roles, 100 channels, 15 categories); the AI sees the user's text only as fenced data. A bot without a permission cannot hand it out (the role is reduced, and the done card says so). Without the Community feature, announcement/forum/stage channels become text/voice.
- **AI:** uses `AI_API_KEY` (Gemini) through `globalThis.__aiPlan`, counts against the normal AI limits, respects `/ai toggle enabled:false`; without AI the templates, import and export still work. Import files are only downloaded from Discord's CDN (max 256 KB).
- Only one setup or undo runs per server at a time; pending plans live 30 minutes in memory (a restart clears them, the finished setup stays).

## Website and dashboard

The bot's own web server also serves a small website: a landing page (`/`), the command list (`/commands`) and a **control panel** (`/dashboard`) where server admins log in with Discord and change Gigglo's settings from a phone or a computer (English / Türkçe). It runs in the same process on the same Render service, so nothing else needs hosting. `WEBSITE=0` switches it off.

- **Pages:** `/` landing, `/commands` live command list (the same catalogue as `/help`), `/dashboard` the panel, `/invite` (add the bot; `BOT_INVITE_URL` overrides the built link, which never asks for Administrator), `/support` (goes to `SUPPORT_URL`), `/healthz`, `/terms`, `/privacy`.
- **Panel modules (first version):** *Games and economy* (every `/config` setting), *Security* (Guard: protection level, filters, channels, exemptions), *Moderation* (mod log, steps after warnings), *Tickets* (staff roles, category, limits, post the panel), *Voice Arena* (XP, quests, drops, games, private rooms), *AI* (on / off) and *Role panels* (the Role Studio editor, needs Manage Roles too). Only servers where the person has **Manage Server** and the bot is present are listed. Changing *Security* needs the **server owner** (the same rule as Guard Setup); other admins can look but not change. Not in the panel yet: Server Setup, Flood guard.
- **Turn the login on (one time):** Discord Developer Portal → your application → **OAuth2**: copy the **Client Secret** and set it on the host as `DISCORD_CLIENT_SECRET`, and add `https://<your-service-url>/auth/callback` under **Redirects**. Until the secret is set the site works and the login button says that login is not set up yet.
- **Env (all optional except the secret):** `DISCORD_CLIENT_SECRET`; `PUBLIC_URL` (or `DASHBOARD_URL`) the address of the site, default Render's `RENDER_EXTERNAL_URL`; `SESSION_SECRET` (16+ characters, default derived from `DISCORD_TOKEN`); `BOT_INVITE_URL`; `SUPPORT_URL`; `WEBSITE=0`.
- **Security:** OAuth2 code flow with the scopes `identify guilds`; the Discord token is used once, then revoked and thrown away. A session is a random id in an HttpOnly cookie (only its hash is stored, table `web_sessions`, 7 days, 5 per person); every request re-checks the person's permission on that server (cached 30 s). Writes need a CSRF token, the same origin and JSON. Values are checked on the server (channels and roles must exist in that server, ranges, no `@everyone` or app-managed roles, text cleaned). Rate limits per address and per person. Strict CSP (no inline script or style, images only from Discord's CDN), HSTS, no framing. Changes are written to `web_audit` by key name only (never the value) and shown as "Recent changes".
- **Add a module:** the feature registers a small handle in `globalThis.__dashHooks`, and `dashboard-modules.mjs` describes its form (sections of fields: `bool`, `int`, `text`, `choice`, `color`, `channel`, `channels`, `role`, `roles`, plus `get` / `set`, and optionally `summary`, `actions`, `access`, `available`). Extra modules can be added at runtime in `globalThis.__dashModules[id]`. The page builds itself from that description, so a new module needs no front-end code.
- **Check it yourself:** `bun test test/dashboard-core.test.mjs test/dashboard.test.mjs test/site.test.mjs`.

## Custom bot profile per server (`/botprofile`)

Lets one server give the bot its **own name, avatar, banner and bio** that show only there (Discord's per-server bot profile, `PATCH /guilds/{id}/members/@me`). Nothing changes in other servers.

- **Unlock (bot owner):** `/owner` → **Customization** (🎨) → **Unlocked servers** → ✏️ and type the server IDs (separated by space or comma; "none" = nobody). Server ID: Discord → right click the server → Copy Server ID.
- **Use (server admin, Manage Server) in an unlocked server:** `/botprofile set` with any of `name`, `bio`, `avatar`, `banner` (upload a PNG/JPG/GIF/WebP), `/botprofile reset` (everything or one part) and `/botprofile view`. A server that is not unlocked is told its server ID to send to the owner. The bot owner can use it in any server for testing.
- Pictures must be uploaded to Discord (only `cdn.discordapp.com` / `media.discordapp.net` links are downloaded), at most 8 MB, checked by their real file bytes. At most one change per 10 seconds per server. The name needs the bot to have **Change Nickname**. The bio is write-only (Discord does not let the bot read it back).

## Flood guard (`/floodguard`)

A moderator command for **every server**: pick channels (wallpapers, fan art, memes …) and a rule like "4 messages within 10 seconds → mute for 10 minutes". Built for media channels where people should post pictures, not chat (`floodguard.mjs`).

- **Commands (need Timeout Members, Manage Server or Administrator):** `/floodguard add [channel] [messages] [seconds] [mute] [count] [delete]` (also changes an existing rule, options left out keep their value), `/floodguard remove [channel]`, `/floodguard list`, `/floodguard log [channel]` (logs every action there; leave empty to turn it off). Defaults: **4 messages / 10 seconds / 10 minutes**, `count: text`, `delete: yes`. Limits: 2–20 messages, 3–120 seconds, 1–40320 minutes (28 days, Discord's maximum), 25 channels per server.
- **What counts:** by default only **text-only** messages. Posts with images or files, stickers, forwards and messages that are only links never count, so people can post as many pictures as they want. `count: every message` makes it a plain rate limit (media included).
- **What happens:** the member gets a Discord timeout (audit log reason included), the flood messages are deleted (not their image posts), a short notice appears in the channel and removes itself after 10 seconds, and the log channel gets a line. A burst is punished once; the same member is counted again after 30 seconds.
- **Never touched:** bots, webhooks and anyone with Manage Messages, Timeout Members, Manage Server or Administrator. Members the bot cannot mute (their role is above the bot's) still lose the flood messages, and the log says why.
- **Threads and forum posts** inside a protected forum, text or announcement channel are covered by the parent's rule (counted per thread).
- **Bot needs:** **Timeout Members** (server) and **Manage Messages** (channel, only for deleting). `add` and `list` warn when one is missing. A deleted channel loses its rule automatically.
- **Storage:** one small table `floodguard_cfg(guild_id, data)` created automatically and loaded once at start; counting happens in memory only.
