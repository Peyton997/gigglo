'use strict';
// English catalog (source language). Shared messages with keys: category.name
module.exports = {
  // --- common errors
  'err.generic': '⚠️ Something went wrong (code: `{id}`). Please try again later; if it persists, give this code to the staff.',
  'err.noPerm': '🔒 You are not allowed to use this command.',
  'err.needTrusted': '🔒 This command is for trusted users only.',
  'err.needOwner': '🔒 This command is for the bot owners only.',
  'err.guildOnly': 'ℹ️ This command can only be used inside a server.',
  'err.botPerm': '❌ The bot is missing the permission: **{perm}**. Grant it to the bot\'s role in Server Settings → Roles.',
  'err.hierarchy': '❌ Could not do that: the target has a role equal to or higher than yours or the bot\'s. Move the bot\'s role above the target\'s role.',
  'err.self': '❌ You cannot do this to yourself.',
  'err.targetOwner': '❌ This cannot be done to the server owner.',
  'err.targetBot': '❌ This cannot be done to the bot itself.',
  'err.notFound': '❌ Not found.',
  'err.expired': '⌛ This interaction has expired. Run the command again.',
  'err.notYours': '🔒 This button/menu is not yours.',
  'err.disabled': 'ℹ️ This feature is turned off on this server. Admins can turn it on with `/config module`.',
  'err.panicGate': '🛑 Panic mode is on: right now only the bot owners can do this.',
  // --- common success / info
  'ok.done': '✅ Done.',
  'info.working': '⏳ Working on it…',
  'info.noData': 'Nothing to show.',
  // --- moderation
  'mod.case': 'Case #{n}',
  'mod.noReason': 'No reason given',
  'mod.dmFail': 'Could not DM the user (their DMs may be closed).',
  // --- privacy
  'priv.consentOn': '✅ You are registered. If access to the server is lost, I will DM you the backup-server announcement. You can opt out any time with `/opt-out`.',
  'priv.consentOff': '✅ Consent withdrawn. You will no longer receive recovery DMs.',
};
