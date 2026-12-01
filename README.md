# Gigglo

Gigglo is a trilingual (EN/TR/AZ) Discord bot: **games** (fun/casino/social commands with a shared economy; some are switched off, see below), **music** (YouTube / SoundCloud / Spotify-link search) and **protection** (Kalkan, an opt-in security module) and a **ticket system**.

| File | What it is |
| --- | --- |
| `index.ts` | Launcher (Render start command: `bun run index.ts`). Re-runs itself with a larger HTTP header limit, then loads `app.ts`. |
| `app.ts` | The real entry point. Keep-alive ping, loads the modules below, and holds `__disabledCmds` (commands switched off for this server setup; delete a name from the list to bring it back). |
| `help.mjs` | Categorized `/help` page (category dropdown, EN/TR/AZ). Commands are grouped by name in `CATEGORIES`; unlisted ones show under "Other". |
| `bot.tsx` | Games, economy, profile card, `/owner` and `/admin` panels, help. |
| `music.mjs` | Music module. |
| `ticket.mjs` | Ticket system: panel with 7 type buttons, short form, private channel per ticket, claim / priority (🟢🟡🔴) / close, HTML transcript to the log channel and the opener, star rating, blacklist, auto-close. Tests: `bun test test/ticket.test.mjs`. |
| `kalkan-adapter.mjs` + `kalkan/` | Kalkan security module (anti-nuke, auto-moderation, raid shield, backups, recovery…). |

## Environment variables
`DISCORD_TOKEN`, `CLIENT_ID`, `OWNER_IDS`, `DATABASE_URL` (Postgres, e.g. Neon) — required. Optional `EXTRA_OWNER_IDS` (comma-separated Discord IDs) adds more owners without touching `OWNER_IDS`.
`SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`, `YT_COOKIE` — optional (music).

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
