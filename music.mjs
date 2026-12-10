import {
  joinVoiceChannel as L,
  createAudioPlayer as K,
  createAudioResource as O,
  AudioPlayerStatus as Y,
  VoiceConnectionStatus as v,
  entersState as T,
} from "@discordjs/voice";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } from "discord.js";
import { audius, isAudiusLink, rankTracks } from "./audius.mjs";
import { card, plain } from "./v2.mjs";
import { jamendo } from "./jamendo.mjs";
import { createLimiter, pgStore } from "./music-limit.mjs";

// Music: Audius and Jamendo are the sources (search, cover art and the audio), see audius.mjs / jamendo.mjs.

const j = globalThis.__G,
  { def: V, embed: b, L: B, get: S, tup: s, SCB: p, client: z, SETTINGS: G, byKey: F, CATEGORIES: U, STR: Q, ephemeralL: h } = j;
U.music = {
  label: s("Music", "Müzik", "Musiqi"),
  emoji: "🎵",
  description: s(
    "Play music by song name (Audius and Jamendo)",
    "Şarkı adıyla müzik çal (Audius ve Jamendo)",
    "Mahnı adı ilə musiqi çal (Audius və Jamendo)",
  ),
};
const I = (e) => {
  const t = { scope: "both", ...e };
  (G.push(t), (F[t.key] = t));
};
(I({
  key: "music_enabled",
  category: "music",
  label: "Music enabled",
  description: "Turn all music commands on or off.",
  type: "boolean",
  default: !0,
}),
  I({
    key: "music_default_volume",
    category: "music",
    label: "Default volume",
    description: "Starting volume for new music sessions (1-150).",
    type: "number",
    default: 80,
    min: 1,
    max: 150,
  }),
  I({
    key: "music_pick",
    category: "music",
    label: "Let people pick the song",
    description: "When on, /play with a song name shows the matches and lets the person choose. When off, the best match plays at once.",
    type: "boolean",
    default: !0,
  }),
  I({
    key: "music_max_queue",
    category: "music",
    label: "Max queue size",
    description: "Most songs allowed in the queue at once.",
    type: "number",
    default: 100,
    min: 1,
    max: 500,
  }),
  I({
    key: "music_idle_minutes",
    category: "music",
    label: "Idle leave (minutes)",
    description: "Leave the voice channel after this many idle minutes.",
    type: "number",
    default: 2,
    min: 1,
    max: 30,
  }),
  Object.assign(Q, {
    mu_need_voice: s("🔇 Join a voice channel first.", "🔇 Önce bir ses kanalına katılmalısın.", "🔇 Əvvəlcə səs kanalına qoşulmalısan."),
    mu_no_perm: s(
      "🔇 I don't have permission to connect/speak in that voice channel.",
      "🔇 Bu ses kanalına katılma/konuşma iznim yok.",
      "🔇 Bu səs kanalına qoşulmaq/danışmaq icazəm yoxdur.",
    ),
    mu_same_channel: s(
      "🔇 You need to be in my voice channel to do that.",
      "🔇 Bunu yapmak için benimle aynı ses kanalında olmalısın.",
      "🔇 Bunu etmək üçün mənimlə eyni səs kanalında olmalısan.",
    ),
    mu_resolve_fail: s(
      "❌ I couldn't open that link/search. Check it and try again.",
      "❌ Bu link/sorgu çözümlenemedi. Kontrol edip tekrar dene.",
      "❌ Bu link/sorğu həll edilə bilmədi. Yoxlayıb yenidən cəhd et.",
    ),
    mu_sources_fail: s(
      "❌ The music sources aren't available right now. Try again in a moment.",
      "❌ Müzik kaynakları şu an kullanılamıyor. Biraz sonra tekrar dene.",
      "❌ Musiqi mənbələri hazırda əlçatan deyil. Bir az sonra yenidən yoxla.",
    ),
    mu_only_audius: s(
      "❌ Only song names and Audius links (audius.co) work.",
      "❌ Sadece şarkı adları ve Audius linkleri (audius.co) çalışır.",
      "❌ Yalnız mahnı adları və Audius linkləri (audius.co) işləyir.",
    ),
    mu_limit_user: s(
      "⏳ You've used your {max} songs for today. It resets <t:{reset}:R>.",
      "⏳ Bugünkü {max} şarkı hakkını kullandın. <t:{reset}:R> yenilenir.",
      "⏳ Bugünkü {max} mahnı haqqını istifadə etdin. <t:{reset}:R> yenilənir.",
    ),
    mu_limit_global: s(
      "⏳ The bot has reached its daily music limit. It resets <t:{reset}:R>.",
      "⏳ Bot bugünkü müzik sınırına ulaştı. <t:{reset}:R> yenilenir.",
      "⏳ Bot bugünkü musiqi limitinə çatdı. <t:{reset}:R> yenilənir.",
    ),
    mu_limit_trimmed: s(
      "ℹ️ Only {n} songs fit in today's limit.",
      "ℹ️ Bugünkü hakkına sadece {n} şarkı sığdı.",
      "ℹ️ Bugünkü haqqına yalnız {n} mahnı sığdı.",
    ),
    mu_not_found: s("❌ No results found.", "❌ Sonuç bulunamadı.", "❌ Nəticə tapılmadı."),
    mu_connect_fail: s("❌ I couldn't connect to the voice channel.", "❌ Ses kanalına bağlanamadım.", "❌ Səs kanalına qoşula bilmədim."),
    mu_queue_full: s("❌ The queue is full ({max} songs).", "❌ Kuyruk dolu ({max} şarkı).", "❌ Növbə doludur ({max} mahnı)."),
    mu_title: s("🎵 Music", "🎵 Müzik", "🎵 Musiqi"),
    mu_now: s(
      `🎧 **Now playing:** {title}
⏱️ Length: {dur}
👤 Requested by: {by}`,
      `🎧 **Şimdi çalıyor:** {title}
⏱️ Süre: {dur}
👤 Ekleyen: {by}`,
      `🎧 **İndi çalır:** {title}
⏱️ Müddət: {dur}
👤 Əlavə edən: {by}`,
    ),
    mu_added: s(
      "✅ Added to queue (#{pos}): **{title}** ({dur})",
      "✅ Kuyruğa eklendi (#{pos}): **{title}** ({dur})",
      "✅ Növbəyə əlavə edildi (#{pos}): **{title}** ({dur})",
    ),
    mu_added_many: s("✅ Added **{n}** songs to the queue.", "✅ Kuyruğa **{n}** şarkı eklendi.", "✅ Növbəyə **{n}** mahnı əlavə edildi."),
    mu_play_error: s(
      "⚠️ Could not play **{title}**, skipping.",
      "⚠️ **{title}** çalınamadı, atlanıyor.",
      "⚠️ **{title}** çalına bilmədi, keçilir.",
    ),
    mu_idle_leave: s(
      "👋 The queue is empty, so I left the voice channel.",
      "👋 Kuyrukta şarkı kalmadığı için ses kanalından ayrıldım.",
      "👋 Növbədə mahnı qalmadığı üçün səs kanalından çıxdım.",
    ),
    mu_nothing: s("❌ Nothing is playing right now.", "❌ Şu an çalan bir şey yok.", "❌ Hazırda çalan heç nə yoxdur."),
    mu_queue_empty: s("❌ The queue is empty.", "❌ Kuyruk boş.", "❌ Növbə boşdur."),
    mu_queue_title: s("🎵 Song Queue", "🎵 Şarkı Kuyruğu", "🎵 Mahnı Növbəsi"),
    mu_queue_footer: s("Loop: {loop} • Volume: {vol}%", "Döngü: {loop} • Ses: {vol}%", "Dövr: {loop} • Səs: {vol}%"),
    mu_up_next: s("Nothing else is queued.", "Sırada başka şarkı yok.", "Növbədə başqa mahnı yoxdur."),
    mu_loop_off: s("off", "kapalı", "bağlı"),
    mu_loop_track: s("single song", "tek şarkı", "tək mahnı"),
    mu_loop_queue: s("whole queue", "tüm kuyruk", "bütün növbə"),
    mu_loop_set: s("🔁 Loop mode: **{mode}**", "🔁 Döngü modu: **{mode}**", "🔁 Dövr rejimi: **{mode}**"),
    mu_volume_set: s("🔊 Volume set to **{vol}%**", "🔊 Ses seviyesi **{vol}%** yapıldı", "🔊 Səs səviyyəsi **{vol}%** edildi"),
    mu_paused: s("⏸️ Paused.", "⏸️ Duraklatıldı.", "⏸️ Dayandırıldı."),
    mu_resumed: s("▶️ Resumed.", "▶️ Devam ediyor.", "▶️ Davam edir."),
    mu_skipped: s("⏭️ Skipped.", "⏭️ Şarkı geçildi.", "⏭️ Mahnı keçildi."),
    mu_stopped: s("⏹️ Stopped and cleared the queue.", "⏹️ Durduruldu ve kuyruk temizlendi.", "⏹️ Dayandırıldı və növbə təmizləndi."),
    mu_left: s("👋 Left the voice channel.", "👋 Ses kanalından ayrıldım.", "👋 Səs kanalından çıxdım."),
    mu_pick_title: s("🔎 Pick a song", "🔎 Bir şarkı seç", "🔎 Bir mahnı seç"),
    mu_pick_hint: s(
      "Results for **{q}**. Choose one from the menu below (60 seconds).",
      "**{q}** için sonuçlar. Aşağıdaki menüden birini seç (60 saniye).",
      "**{q}** üçün nəticələr. Aşağıdakı menyudan birini seç (60 saniyə).",
    ),
    mu_pick_placeholder: s("Choose a song…", "Bir şarkı seç…", "Bir mahnı seç…"),
    mu_pick_expired: s("⌛ The list expired. Use /play again.", "⌛ Liste süresi doldu. /play ile tekrar ara.", "⌛ Siyahının vaxtı bitdi. /play ilə yenidən axtar."),
    mu_pick_notyours: s("🔒 Only the person who searched can choose.", "🔒 Sadece arayan kişi seçebilir.", "🔒 Yalnız axtaran şəxs seçə bilər."),
    mu_panel_stale: s("⌛ This panel is no longer active.", "⌛ Bu panel artık aktif değil.", "⌛ Bu panel artıq aktiv deyil."),
    mu_shuffled: s("🔀 Shuffled **{n}** songs.", "🔀 **{n}** şarkı karıştırıldı.", "🔀 **{n}** mahnı qarışdırıldı."),
    mu_panel_footer: s(
      "{src} • Loop: {loop} • Volume: {vol}% • Up next: {n}",
      "{src} • Döngü: {loop} • Ses: {vol}% • Sırada: {n}",
      "{src} • Dövr: {loop} • Səs: {vol}% • Növbədə: {n}",
    ),
    mu_usage_play: s(
      "⚠️ Usage: `{prefix}play <song name or Audius link>`",
      "⚠️ Kullanım: `{prefix}play <şarkı adı veya Audius linki>`",
      "⚠️ İstifadə: `{prefix}play <mahnı adı və ya Audius linki>`",
    ),
  }));
const k = (e) => {
    if (e == null || Number.isNaN(e)) return "?";
    const t = Math.floor(e / 3600),
      n = Math.floor((e % 3600) / 60),
      o = Math.floor(e % 60),
      a = (l) => String(l).padStart(2, "0");
    return t > 0 ? `${t}:${a(n)}:${a(o)}` : `${n}:${a(o)}`;
  },
  r = (e, t, n) => B(e, t, n);

// --- audio -----------------------------------------------------------------------------------------------------
function E(e, song, n) {
  return new Promise(async (o, a) => {
    let l = !1,
      i = null,
      u = null,
      d = null;
    const y = (c) => {
      if (!l) {
        ((l = !0), clearInterval(u), clearTimeout(d));
        try {
          i?.playStream?.destroy();
        } catch {}
        a(c instanceof Error ? c : new Error(String(c)));
      }
    };
    try {
      const c = await (song.source === "jamendo" ? jamendo : audius).stream(song.streamUrl);
      ((i = O(c.stream, { inputType: c.type, inlineVolume: !0 })),
        i.volume?.setVolume(n / 100),
        c.stream.once?.("error", y),
        i.playStream?.once?.("error", y),
        (e.resource = i),
        e.player.play(i),
        (d = setTimeout(() => y(new Error("stream timeout")), 15e3)),
        (u = setInterval(() => {
          i.playbackDuration > 0 && ((l = !0), clearInterval(u), clearTimeout(d), o(i));
        }, 200)));
    } catch (c) {
      y(c);
    }
  });
}
// Start a song; one retry because content nodes are sometimes slow to answer.
async function ee(e, t) {
  let last = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await E(e, t, e.volume);
      return;
    } catch (a) {
      last = a;
      console.error("[music] stream failed:", t.source, t.title, `(try ${attempt})`, a?.message);
    }
  }
  throw last;
}

// --- what the user typed -> queue entries ------------------------------------------------------------------
let limiter = null;
const getLimiter = () => (limiter ||= createLimiter(j.sql ? { store: pgStore(j.sql) } : {}));
class MusicError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const toSong = (t, by) => ({
  title: t.artist ? `${t.title} — ${t.artist}` : t.title,
  streamUrl: t.streamUrl,
  link: t.link,
  cover: t.cover,
  source: t.source || "audius",
  dur: t.durSec ? k(t.durSec) : "?",
  durSec: t.durSec,
  by,
});
// An audius.co link (track or playlist) or a song name (best match on Audius).
async function Z(input, by) {
  const text = String(input).trim();
  try {
    if (/^https?:\/\//i.test(text)) {
      if (!isAudiusLink(text)) throw new MusicError("only-audius");
      const tracks = await audius.resolve(text);
      return { songs: tracks.map((t) => toSong(t, by)), many: tracks.length > 1 };
    }
    // both sources at once; if one is down the other still answers. Audius first on ties.
    const [a, jm] = await Promise.allSettled([audius.search(text, 5), jamendo.search(text, 5)]);
    for (const x of [a, jm]) x.status === "rejected" && console.error("[music] search failed:", x.reason?.message);
    if ([a, ...(jamendo.configured() ? [jm] : [])].every((x) => x.status === "rejected")) throw a.reason; // every source we asked is down
    const list = rankTracks(text, [...(a.value || []), ...(jm.value || [])]).slice(0, 10);
    return { songs: list.map((t) => toSong(t, by)), many: !1, pick: !0 };
  } catch (e) {
    if (e instanceof MusicError) throw e;
    if (e.code === "not-found") return { songs: [], many: !1 };
    console.error("[music] lookup failed:", e?.message);
    throw new MusicError("sources-off");
  }
}
const failKey = { "only-audius": "mu_only_audius", "sources-off": "mu_sources_fail" };

// --- player ------------------------------------------------------------------------------------------------
const esc = (t) => String(t).replace(/[\[\]]/g, "\\$&");
const shown = (song) => (song.link ? `[${esc(song.title)}](${song.link})` : song.title);
async function nowCard(gid, song, sess, { live = !0, note = "" } = {}) {
  const src = song.source === "jamendo" ? "Jamendo" : "Audius";
  return card({
    title: (await r(gid, "mu_title")) + (sess?.paused ? " ⏸" : ""),
    text: (await r(gid, "mu_now", { title: shown(song), dur: song.dur, by: song.by })) + (note ? `\n\n${note}` : ""),
    thumb: /^https?:\/\//.test(song.cover || "") ? song.cover : undefined,
    footer: sess
      ? await r(gid, "mu_panel_footer", { src, loop: await r(gid, `mu_loop_${sess.loop}`), vol: sess.volume, n: sess.songs.length })
      : src,
    rows: live && sess ? controls(sess) : [],
  });
}
// The control panel: embed + two rows of icon buttons (customId "mu:<action>", handled by onButton below).
function controls(sess) {
  const btn = (id, emoji, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(`mu:${id}`).setEmoji(emoji).setStyle(style);
  return [
    new ActionRowBuilder().addComponents(
      btn("pause", sess.paused ? "▶️" : "⏸️", ButtonStyle.Primary),
      btn("skip", "⏭️"),
      btn("shuffle", "🔀"),
      btn("loop", sess.loop === "track" ? "🔂" : "🔁", sess.loop === "off" ? ButtonStyle.Secondary : ButtonStyle.Success),
      btn("stop", "⏹️", ButtonStyle.Danger),
    ),
    new ActionRowBuilder().addComponents(btn("vdn", "🔉"), btn("vup", "🔊"), btn("queue", "📜")),
  ];
}
const panelPayload = (gid, sess, song = sess.current, opts) => nowCard(gid, song, sess, opts);
async function queueCard(t, n, ephemeral = !1) {
  const o = n.songs.slice(0, 15).map((u, d) => `${d + 1}. **${u.title}** (${u.dur}) — ${u.by}`).join("\n") || (await r(t, "mu_up_next")),
    a = n.current ? `${await r(t, "mu_now", { title: shown(n.current), dur: n.current.dur, by: n.current.by })}\n\n` : "";
  return card({
    title: await r(t, "mu_queue_title"),
    text: a + o,
    footer: await r(t, "mu_queue_footer", { loop: await r(t, `mu_loop_${n.loop}`), vol: n.volume }),
    ephemeral,
  });
}
const _ = new Map();
class te {
  guildId;
  text;
  connection = null;
  voiceChannelId = "";
  songs = [];
  current = null;
  loop = "off";
  volume = 80;
  player = K();
  resource = null;
  idle = null;
  skipAnnounce = !1;
  starting = !1;
  paused = !1;
  panel = null; // the message that carries the live buttons
  panelSong = null;
  constructor(t, n) {
    ((this.guildId = t),
      (this.text = n),
      this.player.on(Y.Idle, () => {
        this.starting || this.onEnd();
      }),
      this.player.on("error", (o) => {
        (console.error("[music] player error:", o?.message), this.starting || this.onEnd(!0));
      }));
  }
  async connect(t) {
    ((this.voiceChannelId = t.id),
      (this.connection = L({ channelId: t.id, guildId: t.guild.id, adapterCreator: t.guild.voiceAdapterCreator, selfDeaf: !0 })),
      this.connection.subscribe(this.player),
      this.connection.on("error", (n) => console.error("[voice error]", n?.message)),
      await T(this.connection, v.Ready, 2e4),
      this.connection.on(v.Disconnected, async () => {
        try {
          await Promise.race([T(this.connection, v.Signalling, 5e3), T(this.connection, v.Connecting, 5e3)]);
        } catch {
          this.destroy();
        }
      }));
  }
  async next() {
    this.idle && (clearTimeout(this.idle), (this.idle = null));
    const t = this.songs.shift();
    if (!t) {
      this.current = null;
      this.retire();
      const n = Number(await S(this.guildId, "music_idle_minutes")) || 2;
      this.idle = setTimeout(async () => {
        try {
          await this.text?.send({ content: await r(this.guildId, "mu_idle_leave") });
        } catch {}
        this.destroy();
      }, n * 6e4);
      return;
    }
    ((this.current = t), (this.starting = !0), (this.paused = !1));
    try {
      (await ee(this, t), (this.starting = !1), this.skipAnnounce ? (this.skipAnnounce = !1) : this.announce(t).catch(() => {}));
    } catch (n) {
      ((this.starting = !1), (this.skipAnnounce = !1), console.error("[music] could not play", t.title, n?.message));
      try {
        await this.text?.send({ content: await r(this.guildId, "mu_play_error", { title: t.title }) });
      } catch {}
      ((this.current = null), this.next());
    }
  }
  async announce(t) {
    await this.retire();
    const m = await this.text?.send(await panelPayload(this.guildId, this, t));
    ((this.panel = m?.edit ? m : null), (this.panelSong = t));
  }
  pause() {
    (this.player.pause(), (this.paused = !0));
  }
  resume() {
    (this.player.unpause(), (this.paused = !1));
  }
  // take the buttons off the old panel so only the newest one is live
  async retire() {
    const m = this.panel,
      song = this.panelSong || this.current;
    this.panel = null;
    try {
      // same card without the buttons (a V2 message cannot just drop its components)
      m && song && (await m.edit(await panelPayload(this.guildId, this, song, { live: !1 })));
    } catch {}
  }
  // redraw the panel after a change made by a slash/prefix command
  async refresh() {
    try {
      this.current && (await this.panel?.edit(await panelPayload(this.guildId, this, this.panelSong || this.current)));
    } catch {}
  }
  onEnd(t = !1) {
    (!t &&
      this.current &&
      (this.loop === "track" ? this.songs.unshift(this.current) : this.loop === "queue" && this.songs.push(this.current)),
      this.next());
  }
  destroy() {
    this.idle && clearTimeout(this.idle);
    this.retire();
    try {
      (this.player.stop(!0), this.connection?.destroy());
    } catch {}
    _.delete(this.guildId);
  }
}
async function w(e, t = !0) {
  const n = e.guildId,
    o = _.get(n);
  return !o || (t && !o.current)
    ? (await e.reply(await h(n, "mu_nothing")), null)
    : e.member?.voice?.channelId !== o.voiceChannelId
      ? (await e.reply(await h(n, "mu_same_channel")), null)
      : o;
}
// --- adding songs to the queue (shared by /play and the pick menu) ----------------------------------------
async function enqueue(ctx, songs, many) {
  const { t, user, vc } = ctx;
  let u = _.get(t);
  const d = Number(await S(t, "music_max_queue")) || 100,
    y = d - (u ? u.songs.length : 0);
  if (y <= 0) return ctx.respond(await r(t, "mu_queue_full", { max: d }));
  let c = songs.slice(0, y),
    trimmed = !1;
  try {
    const lim = await getLimiter().check(user.id, c.length);
    if (!lim.allowed)
      return ctx.respond(await r(t, lim.reason === "global" ? "mu_limit_global" : "mu_limit_user", { max: lim.max, reset: lim.reset }));
    lim.allowed < c.length && ((c = c.slice(0, lim.allowed)), (trimmed = !0));
  } catch (g) {
    console.error("[music] limit check failed:", g?.message); // never block music because the counter is down
  }
  if (u) u.text = ctx.channel;
  else {
    ((u = new te(t, ctx.channel)), (u.volume = Number(await S(t, "music_default_volume")) || 80), _.set(t, u));
    try {
      await u.connect(vc);
    } catch (g) {
      return (console.error("[music] connect failed:", g?.message), u.destroy(), ctx.respond(await r(t, "mu_connect_fail")));
    }
  }
  try {
    await getLimiter().commit(user.id, c.length);
  } catch (g) {
    console.error("[music] limit count failed:", g?.message);
  }
  const note = trimmed ? `\n${await r(t, "mu_limit_trimmed", { n: c.length })}` : "",
    R = !u.current && u.songs.length === 0,
    P = u.songs.length + 1;
  if ((u.songs.push(...c), R)) {
    ((u.skipAnnounce = !0), u.next());
    const A = c.length > 1 ? `\n${await r(t, "mu_added_many", { n: c.length - 1 })}` : "";
    const sent = await ctx.respond(await panelPayload(t, u, c[0], { note: (A + note).trim() }));
    ((u.panel = sent?.edit ? sent : ctx.message || null), (u.panelSong = c[0]));
    return;
  }
  return ctx.respond(
    (many || c.length > 1
      ? await r(t, "mu_added_many", { n: c.length })
      : await r(t, "mu_added", { pos: P, title: c[0].title, dur: c[0].dur })) + note,
  );
}

// --- "pick one of the matches" menu -----------------------------------------------------------------------
const picks = new Map();
const PICK_MS = 60e3;
async function showPicker(e, t, query, songs) {
  const id = Math.random().toString(36).slice(2, 8) + Date.now().toString(36);
  picks.set(id, { user: e.user.id, songs, t });
  const list = songs.map((x, n) => `**${n + 1}.** ${esc(x.title)} · ${x.dur} · ${x.source === "jamendo" ? "Jamendo" : "Audius"}`).join("\n");
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`mu:pick:${id}`)
    .setPlaceholder(await r(t, "mu_pick_placeholder"))
    .addOptions(
      songs.map((x, n) => ({
        label: `${n + 1}. ${x.title}`.slice(0, 100),
        description: `${x.source === "jamendo" ? "Jamendo" : "Audius"} · ${x.dur}`,
        value: String(n),
      })),
    );
  await e.editReply(
    card({
      title: await r(t, "mu_pick_title"),
      text: `${await r(t, "mu_pick_hint", { q: query.slice(0, 80) })}\n\n${list}`,
      rows: [new ActionRowBuilder().addComponents(menu)],
    }),
  );
  const timer = setTimeout(async () => {
    if (!picks.delete(id)) return;
    try {
      await e.editReply(plain(await r(t, "mu_pick_expired")));
    } catch {}
  }, PICK_MS);
  timer.unref?.();
}
async function onPick(i) {
  const gid = i.guildId,
    id = i.customId.split(":")[2],
    entry = picks.get(id);
  if (!entry) return i.update(plain(await r(gid, "mu_pick_expired")));
  if (i.user.id !== entry.user) return i.reply(await h(gid, "mu_pick_notyours"));
  const vc = i.member?.voice?.channel;
  if (!vc) return i.reply(await h(gid, "mu_need_voice"));
  const perms = vc.permissionsFor(z.user);
  if (!perms?.has("Connect") || !perms?.has("Speak")) return i.reply(await h(gid, "mu_no_perm"));
  const cur = _.get(gid);
  if (cur && cur.voiceChannelId !== vc.id) return i.reply(await h(gid, "mu_same_channel"));
  picks.delete(id);
  const song = entry.songs[Number(i.values?.[0])];
  const wrap = (x) => i.update(typeof x === "string" ? plain(x) : x); // the pick message is V2, so every edit of it is too
  if (!song) return wrap(await r(gid, "mu_not_found"));
  return enqueue({ t: gid, user: i.user, channel: i.channel, vc, respond: wrap, message: i.message }, [song], !1);
}

// --- panel buttons ----------------------------------------------------------------------------------------
async function onButton(i) {
  const gid = i.guildId,
    act = i.customId.slice(3),
    sess = _.get(gid);
  if (!sess || !sess.current) {
    return i.reply(await h(gid, "mu_panel_stale"));
  }
  if (i.member?.voice?.channelId !== sess.voiceChannelId) return i.reply(await h(gid, "mu_same_channel"));
  switch (act) {
    case "pause":
      sess.paused ? sess.resume() : sess.pause();
      return i.update(await panelPayload(gid, sess));
    case "skip":
      sess.loop === "track" && (sess.loop = "off");
      sess.player.stop(!0);
      return i.deferUpdate();
    case "shuffle": {
      for (let n = sess.songs.length - 1; n > 0; n--) {
        const k2 = Math.floor(Math.random() * (n + 1));
        [sess.songs[n], sess.songs[k2]] = [sess.songs[k2], sess.songs[n]];
      }
      await i.update(await panelPayload(gid, sess));
      return i.followUp({ content: await r(gid, "mu_shuffled", { n: sess.songs.length }), ephemeral: !0 });
    }
    case "loop":
      sess.loop = sess.loop === "off" ? "queue" : sess.loop === "queue" ? "track" : "off";
      return i.update(await panelPayload(gid, sess));
    case "vdn":
    case "vup":
      sess.volume = Math.min(150, Math.max(1, sess.volume + (act === "vup" ? 10 : -10)));
      sess.resource?.volume?.setVolume(sess.volume / 100);
      return i.update(await panelPayload(gid, sess));
    case "queue":
      return i.reply(await queueCard(gid, sess, !0));
    case "stop":
      sess.panel = null;
      await i.update(plain(await r(gid, "mu_stopped")));
      return sess.destroy();
  }
}
z.on?.("interactionCreate", async (i) => {
  try {
    if (!i.customId?.startsWith?.("mu:")) return;
    if (i.isButton?.()) return await onButton(i);
    if (i.isStringSelectMenu?.() && i.customId.startsWith("mu:pick:")) return await onPick(i);
  } catch (err) {
    console.error("[music] component failed:", err?.message);
  }
});

const f = (e) => V({ enabledKey: "music_enabled", ...e });
(f({
  data: new p()
    .setName("play")
    .setDescription("Play a song by name or an Audius link")
    .addStringOption((e) => e.setName("query").setDescription("Song name or Audius link").setRequired(!0).setMaxLength(300)),
  usage: "<song name or Audius link>",
  aliases: ["p"],
  async execute(e) {
    const t = e.guildId,
      n = Array.isArray(e.args) ? e.args.join(" ").trim() : String(e.options.getString("query", !0) || "").trim();
    if (!n) return e.reply(await r(t, "mu_usage_play", { prefix: await S(t, "command_prefix") }));
    const o = e.member?.voice?.channel;
    if (!o) return e.reply(await h(t, "mu_need_voice"));
    const a = o.permissionsFor(z.user);
    if (!a?.has("Connect") || !a?.has("Speak")) return e.reply(await h(t, "mu_no_perm"));
    const l = _.get(t);
    if (l && l.voiceChannelId !== o.id) return e.reply(await h(t, "mu_same_channel"));
    await e.deferReply();
    let i;
    try {
      i = await Z(n, e.user.username);
    } catch (g) {
      return (
        console.error("[music] resolve failed:", g?.message),
        e.editReply(await r(t, failKey[g?.code] || "mu_resolve_fail"))
      );
    }
    if (!i.songs.length) return e.editReply(await r(t, "mu_not_found"));
    if (i.pick && i.songs.length > 1 && (await S(t, "music_pick")) !== !1) return showPicker(e, t, n, i.songs);
    i.pick && (i = { songs: i.songs.slice(0, 1), many: !1 });
    return enqueue({ t, user: e.user, channel: e.channel, vc: o, respond: (x) => e.editReply(x) }, i.songs, i.many);
  },
}),
  f({
    data: new p().setName("skip").setDescription("Skip the current song"),
    aliases: ["s"],
    async execute(e) {
      const t = await w(e);
      if (t) return (t.loop === "track" && (t.loop = "off"), t.player.stop(!0), e.reply(await r(e.guildId, "mu_skipped")));
    },
  }),
  f({
    data: new p().setName("pause").setDescription("Pause the music"),
    async execute(e) {
      const t = await w(e);
      if (t) return (t.pause(), t.refresh(), e.reply(await r(e.guildId, "mu_paused")));
    },
  }),
  f({
    data: new p().setName("resume").setDescription("Resume the music"),
    async execute(e) {
      const t = await w(e);
      if (t) return (t.resume(), t.refresh(), e.reply(await r(e.guildId, "mu_resumed")));
    },
  }),
  f({
    data: new p().setName("stop").setDescription("Stop the music, clear the queue and leave"),
    async execute(e) {
      const t = await w(e, !1);
      if (t) return (t.destroy(), e.reply(await r(e.guildId, "mu_stopped")));
    },
  }),
  f({
    data: new p().setName("disconnect").setDescription("Leave the voice channel"),
    aliases: ["dc", "leave"],
    async execute(e) {
      const t = await w(e, !1);
      if (t) return (t.destroy(), e.reply(await r(e.guildId, "mu_left")));
    },
  }),
  f({
    data: new p().setName("nowplaying").setDescription("Show the song that is playing now"),
    aliases: ["np"],
    async execute(e) {
      const t = e.guildId,
        n = _.get(t);
      if (!n?.current) return e.reply(await h(t, "mu_nothing"));
      return e.reply(await panelPayload(t, n));
    },
  }),
  f({
    data: new p().setName("queue").setDescription("Show the song queue"),
    aliases: ["q"],
    async execute(e) {
      const t = e.guildId,
        n = _.get(t);
      if (!n || (!n.current && !n.songs.length)) return e.reply(await h(t, "mu_queue_empty"));
      return e.reply(await queueCard(t, n));
    },
  }),
  f({
    data: new p()
      .setName("volume")
      .setDescription("Set the music volume (1-150)")
      .addIntegerOption((e) => e.setName("level").setDescription("Volume 1-150").setRequired(!0).setMinValue(1).setMaxValue(150)),
    usage: "<1-150>",
    async execute(e) {
      const t = await w(e);
      if (!t) return;
      const n = Math.min(150, Math.max(1, e.options.getInteger("level", !0)));
      return ((t.volume = n), t.resource?.volume?.setVolume(n / 100), t.refresh(), e.reply(await r(e.guildId, "mu_volume_set", { vol: n })));
    },
  }),
  f({
    data: new p()
      .setName("loop")
      .setDescription("Set the loop mode")
      .addStringOption((e) =>
        e
          .setName("mode")
          .setDescription("Loop mode")
          .setRequired(!0)
          .addChoices({ name: "Off", value: "off" }, { name: "Single song", value: "track" }, { name: "Whole queue", value: "queue" }),
      ),
    usage: "<off|track|queue>",
    async execute(e) {
      const t = await w(e, !1);
      if (!t) return;
      const n = String(e.options.getString("mode", !0)).toLowerCase(),
        o = n === "track" || n === "song" || n === "one" ? "track" : n === "queue" || n === "all" ? "queue" : "off";
      return ((t.loop = o), t.refresh(), e.reply(await r(e.guildId, "mu_loop_set", { mode: await r(e.guildId, `mu_loop_${o}`) })));
    },
  }),
  console.log("[music] module loaded; sources: audius", jamendo.configured() ? "+ jamendo" : "(jamendo: no JAMENDO_CLIENT_ID)", "; ffmpeg:", Bun.which("ffmpeg") || "not found"));
