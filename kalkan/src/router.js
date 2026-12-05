'use strict';
const { tx } = require('./i18n');
const crypto = require('crypto');
const { MessageFlags, PermissionFlagsBits: P } = require('discord.js');

// Modüllerin komut, buton, menü ve modal işleyicilerini tek yerde toplar; ortak yetki kontrolü ve hata yönetimini yapar.
//
// router.add(builder, handler, meta?)   meta.access: 'public' (varsayılan) | 'mod' | 'trusted' | 'admin'
//                                       meta.dm: true ise DM'de de çalışır (varsayılan: yalnızca sunucuda)
// Yetki iki yerde denetlenir: Discord tarafında (builder.setDefaultMemberPermissions) ve burada (uygulama tarafı).
function createRouter() {
  const builders = [];
  const handlers = new Map(); // komut adı → { fn, meta }
  const comps = { button: [], select: [], modal: [] };
  const completers = new Map();
  const stats = { total: 0, errors: 0, denied: 0, lastMs: 0, maxMs: 0 };

  function addPrefix(kind, prefix, fn, meta = {}) {
    if (!prefix) throw new Error(`${kind} prefix cannot be empty`);
    if (comps[kind].some((c) => c.prefix === prefix)) throw new Error(`Duplicate ${kind} prefix: ${prefix}`);
    comps[kind].push({ prefix, fn, meta });
    comps[kind].sort((a, b) => b.prefix.length - a.prefix.length); // en uzun önek önce eşleşsin
  }
  const findPrefix = (kind, id) => comps[kind].find((c) => id.startsWith(c.prefix)) || null;

  const STAFF_BITS = [P.ModerateMembers, P.KickMembers, P.BanMembers, P.ManageMessages].filter(Boolean);

  // Uygulama tarafı yetki denetimi. Reddedilirse kullanıcıya gösterilecek metni döndürür.
  function denyReason(ctx, i, meta) {
    const t = (k, v) => (ctx.t ? ctx.t(i.guildId, k, v) : k);
    if (!meta.dm && i.inGuild && !i.inGuild()) return t('err.guildOnly');
    const access = meta.access || 'public';
    if (access === 'public' || !i.guild) return null;
    const uid = i.user.id;
    if (access === 'admin') return ctx.canAdmin(i.guild, uid) ? null : t('err.needOwner');
    if (access === 'trusted') return ctx.isTrusted(i.guild, uid) ? null : t('err.needTrusted');
    if (access === 'mod') {
      if (ctx.isTrusted(i.guild, uid)) return null;
      if (i.memberPermissions && STAFF_BITS.some((b) => i.memberPermissions.has(b))) return null;
      if (ctx.perm && i.member && ctx.perm.isStaff(i.guild, i.member)) return null;
      return t('err.noPerm');
    }
    return null;
  }

  async function reply(i, msg) {
    const payload = { content: msg, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } };
    try {
      if (i.deferred || i.replied) await i.followUp(payload);
      else await i.reply(payload);
    } catch { /* yanıt verilemedi (süre dolmuş olabilir) */ }
  }

  return {
    add(builder, handler, meta = {}) {
      if (handlers.has(builder.name)) throw new Error(`Duplicate command name: ${builder.name}`);
      builders.push(builder);
      handlers.set(builder.name, { fn: handler, meta });
    },
    button(prefix, fn, meta) { addPrefix('button', prefix, fn, meta); },
    select(prefix, fn, meta) { addPrefix('select', prefix, fn, meta); },
    modal(prefix, fn, meta) { addPrefix('modal', prefix, fn, meta); },
    autocomplete(commandName, fn) { completers.set(commandName, fn); },
    json() { return builders.map((b) => b.toJSON()); },
    names() { return [...handlers.keys()]; },
    stats() { return { ...stats }; },
    prefixes() { return { button: comps.button.map((c) => c.prefix), select: comps.select.map((c) => c.prefix), modal: comps.modal.map((c) => c.prefix) }; },

    // Every interaction runs with the server's language as the implicit locale (tx(...)).
    dispatch(ctx, interaction) {
      // Buttons pressed in DMs have no guild: the guild id embedded in the customId (e.g. kb:allow:<guildId>:<botId>) picks the language.
      let gid = interaction.guildId;
      if (!gid && typeof interaction.customId === 'string') { const m = /:(\d{15,25})(?::|$)/.exec(interaction.customId); if (m) gid = m[1]; }
      return ctx.runIn(gid, () => this.run(ctx, interaction));
    },

    async run(ctx, interaction) {
      if (interaction.isAutocomplete?.()) {
        const ac = completers.get(interaction.commandName);
        if (!ac) return;
        try {
          await interaction.respond((await ac(interaction, ctx)).slice(0, 25));
        } catch { /* zaman aşımı: sessizce geç */ }
        return;
      }
      let fn = null;
      let meta = {};
      let label = '';
      if (interaction.isChatInputCommand?.() || interaction.isUserContextMenuCommand?.() || interaction.isMessageContextMenuCommand?.()) {
        const h = handlers.get(interaction.commandName);
        if (h) { fn = h.fn; meta = h.meta; label = `/${interaction.commandName}`; }
      } else if (interaction.isButton?.()) {
        const c = findPrefix('button', interaction.customId); if (c) { fn = c.fn; meta = c.meta || {}; } label = interaction.customId;
      } else if (interaction.isAnySelectMenu?.() || interaction.isStringSelectMenu?.()) {
        const c = findPrefix('select', interaction.customId); if (c) { fn = c.fn; meta = c.meta || {}; } label = interaction.customId;
      } else if (interaction.isModalSubmit?.()) {
        const c = findPrefix('modal', interaction.customId); if (c) { fn = c.fn; meta = c.meta || {}; } label = interaction.customId;
      }
      if (!fn) return;

      const denied = denyReason(ctx, interaction, meta);
      if (denied) { stats.denied++; return reply(interaction, denied); }

      const t0 = Date.now();
      stats.total++;
      try {
        await fn(interaction, ctx);
      } catch (e) {
        stats.errors++;
        // Discord tarafında süresi dolmuş / zaten yanıtlanmış etkileşimler kullanıcıya hata göstermeyi gerektirmez.
        if (e && (e.code === 10062 || e.code === 40060)) {
          ctx.log.warn(`could not reply to interaction (${e.code}): ${label}`);
        } else {
          const id = crypto.randomBytes(3).toString('hex');
          ctx.log.error(`interaction error [${id}] ${label}:`, e);
          const msg = e && e.code === 50013
            ? (ctx.t ? ctx.t(interaction.guildId, 'err.botPerm', { perm: tx('the permission / role order required for this action') }) : tx('The bot\'s permissions are insufficient.'))
            : (ctx.t ? ctx.t(interaction.guildId, 'err.generic', { id }) : tx('An error occurred ({id}).', { id }));
          await reply(interaction, msg);
        }
      } finally {
        stats.lastMs = Date.now() - t0;
        if (stats.lastMs > stats.maxMs) stats.maxMs = stats.lastMs;
      }
    },

    async register(client, guildIds) {
      const json = this.json();
      if (json.length > 100) throw new Error(`Command count exceeds the Discord limit: ${json.length}/100`);
      const ids = guildIds && guildIds.length ? guildIds : [...client.guilds.cache.keys()];
      let ok = 0;
      for (const gid of ids) {
        try {
          await client.application.commands.set(json, gid);
          ok++;
        } catch (e) {
          console.warn(`[commands] could not be registered for ${gid}: ${e.message}`);
        }
      }
      return ok;
    },
  };
}

module.exports = { createRouter };
