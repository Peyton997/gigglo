import {
  joinVoiceChannel as L,
  createAudioPlayer as K,
  createAudioResource as O,
  AudioPlayerStatus as Y,
  VoiceConnectionStatus as v,
  entersState as T,
} from "@discordjs/voice";
import m from "play-dl";
import { youtube as yt } from "./youtube.mjs";
import { audius, matchesSong, isAudiusUrl } from "./audius.mjs";
import { createLimiter, pgStore } from "./music-limit.mjs";
import { createSpotify, parseSpotify, isShortLink, rankCandidates, searchQueryFor } from "./spotify.mjs";

// Music: Spotify is the front door (search, links, cover art, track info). Spotify never hands out audio,
// so each track is matched to an audio source right before it plays (YouTube via youtube.mjs, SoundCloud as backup).
// Without SPOTIFY_CLIENT_ID/SECRET, plain song names still work through the audio sources directly.

const j = globalThis.__G,
  { def: V, embed: b, L: B, get: S, tup: s, SCB: p, client: z, SETTINGS: G, byKey: F, CATEGORIES: U, STR: Q, ephemeralL: h } = j;
U.music = {
  label: s("Music", "Müzik", "Musiqi"),
  emoji: "🎵",
  description: s(
    "Play music from Spotify links or song names",
    "Spotify linkleri veya şarkı adıyla müzik çal",
    "Spotify linkləri və ya mahnı adı ilə musiqi çal",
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
    mu_spotify_fail: s(
      "❌ Spotify isn't available right now. Try again in a moment or search by song name.",
      "❌ Spotify şu an kullanılamıyor. Biraz sonra tekrar dene ya da şarkı adıyla ara.",
      "❌ Spotify hazırda əlçatan deyil. Bir az sonra yenidən yoxla və ya mahnı adı ilə axtar.",
    ),
    mu_only_spotify: s(
      "❌ Only Spotify links and song names work. Paste a Spotify link or type the song name.",
      "❌ Sadece Spotify linkleri ve şarkı adları çalışır. Spotify linki yapıştır ya da şarkı adını yaz.",
      "❌ Yalnız Spotify linkləri və mahnı adları işləyir. Spotify linki yapışdır və ya mahnı adını yaz.",
    ),
    mu_playlist_limited: s(
      "❌ Spotify doesn't let me read that playlist. Try an album, a single song or a song name.",
      "❌ Spotify bu çalma listesini okumama izin vermiyor. Albüm, tek şarkı veya şarkı adı dene.",
      "❌ Spotify bu pleylisti oxumağa icazə vermir. Albom, tək mahnı və ya mahnı adı yoxla.",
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
    mu_usage_play: s(
      "⚠️ Usage: `{prefix}play <song name or Spotify link>`",
      "⚠️ Kullanım: `{prefix}play <şarkı adı veya Spotify linki>`",
      "⚠️ İstifadə: `{prefix}play <mahnı adı və ya Spotify linki>`",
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

// --- audio sources (YouTube first, SoundCloud as backup) ---------------------------------------------
let SCID = null;
let x = null;
function q() {
  return (
    x ||
      (x = (async () => {
        const e = await m.getFreeClientID();
        ((SCID = e), await m.setToken({ soundcloud: { client_id: e } }));
      })().catch((e) => {
        throw ((x = null), e);
      })),
    x
  );
}
const H = (e) =>
  e
    .replace(/[\(\[][^\)\]]*[\)\]]/g, " ")
    .replace(/\b(official|video|audio|lyrics?|hd|hq|4k|music video|mv|ft\.?|feat\.?)\b.*$/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
async function C(e) {
  await q();
  const n = [],
    o = new Set();
  for (const a of [H(e), e]) {
    if (!a || o.has(a)) continue;
    o.add(a);
    const l = await m.search(a, { limit: 4, source: { soundcloud: "tracks" } });
    for (const i of l) {
      const pu = i.permalink || i.url;
      n.some((u) => u.url === pu) || n.push({ url: pu, source: "soundcloud", title: i.name || "", channel: { name: i.user?.name || "" }, durSec: Math.floor((i.durationInMs || 0) / 1e3) });
    }
    if (n.length) break;
  }
  return n;
}
async function scStream(url) {
  await q();
  const r = await fetch("https://api-v2.soundcloud.com/resolve?url=" + encodeURIComponent(url) + "&client_id=" + SCID);
  if (!r.ok) throw new Error("soundcloud resolve " + r.status);
  const t = await r.json();
  if (t.kind !== "track") throw new Error("soundcloud: not a track");
  if (t.policy === "SNIP" || t.policy === "BLOCK") throw new Error("soundcloud: preview/blocked track");
  const tr = (t.media?.transcodings || []).filter((x) => !x.snipped);
  const pick =
    tr.find((x) => x.format?.protocol === "progressive") ||
    tr.find((x) => x.format?.protocol === "hls" && /mpeg/.test(x.format?.mime_type || "")) ||
    tr.find((x) => x.format?.protocol === "hls");
  if (!pick) throw new Error("soundcloud: no full-length stream");
  const u = new URL(pick.url);
  u.searchParams.set("client_id", SCID);
  t.track_authorization && u.searchParams.set("track_authorization", t.track_authorization);
  const j = await fetch(u);
  if (!j.ok) throw new Error("soundcloud stream " + j.status);
  const d = await j.json();
  if (!d.url) throw new Error("soundcloud: empty stream url");
  return { stream: d.url, type: "arbitrary" };
}
let M = 0; // YouTube is skipped until this time after a playback failure
function E(e, t, n) {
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
      const c = /soundcloud\.com/.test(t) ? await scStream(t) : isAudiusUrl(t) ? { stream: t, type: "arbitrary" } : await yt.stream(t);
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
// Find audio for a song and start it. Spotify songs are matched by length so live/cover versions lose.
async function ee(e, t) {
  const want = { durSec: t.durSec, name: t.name, artists: t.artists };
  let last = null;
  if (Date.now() > M) {
    let found = [];
    try {
      found = rankCandidates(await yt.search(t.query, 6), want);
    } catch (a) {
      last = a;
      console.error("[music] youtube search failed:", a?.message);
    }
    let tried = 0;
    for (const c of found.slice(0, 2)) {
      tried++;
      try {
        await E(e, c.url, e.volume);
        t.dur === "?" && c.durationInSec && (t.dur = k(c.durationInSec));
        return;
      } catch (a) {
        last = a;
        console.error("[music] youtube playback failed:", a?.message);
      }
    }
    tried && (M = Date.now() + 10 * 6e4);
  }
  try {
    const hits = (await audius.search(t.query)).filter((c) => matchesSong(c, want));
    for (const c of hits.slice(0, 2))
      try {
        await E(e, c.url, e.volume);
        t.dur === "?" && c.durationInSec && (t.dur = k(c.durationInSec));
        console.log("[music] playing from audius:", t.title);
        return;
      } catch (a) {
        last = a;
        console.error("[music] audius candidate failed:", c.title, a?.message);
      }
  } catch (a) {
    console.error("[music] audius search failed:", a?.message);
  }
  let n = [];
  try {
    n = (await C(t.query)).filter((c) => matchesSong(c, want)); // only the song that was asked for
  } catch (a) {
    last = a;
    console.error("[music] soundcloud search failed:", a?.message);
  }
  for (const a of n.slice(0, 3))
    try {
      await E(e, a.url, e.volume);
      t.dur === "?" && a.durSec && (t.dur = k(a.durSec));
      return;
    } catch (l) {
      ((last = l), console.error("[music] soundcloud candidate failed:", a.url, l?.message));
    }
  throw last || new Error("no playable source for: " + t.title);
}

// --- Spotify front door ---------------------------------------------------------------------------------
const sp = createSpotify();
let limiter = null;
const getLimiter = () => (limiter ||= createLimiter(j.sql ? { store: pgStore(j.sql) } : {}));
class MusicError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const spotifySong = (t, by) => {
  const sec = Math.round((t.durationMs || 0) / 1e3);
  return {
    title: t.title,
    name: t.name,
    artists: t.artists,
    query: searchQueryFor(t),
    source: "spotify",
    dur: sec ? k(sec) : "?",
    durSec: sec,
    link: t.link,
    cover: t.cover,
    by,
  };
};
const nameSong = (text, by) => ({ title: text, query: text, source: "search", dur: "?", durSec: 0, by });
const many = (songs) => ({ songs, many: !0 });
const one = (songs) => ({ songs, many: !1 });

// Turns what the user typed into queue entries: Spotify link, or a song name (searched on Spotify).
async function Z(input, by) {
  const text = String(input).trim();
  let ref = parseSpotify(text);
  if (!ref && isShortLink(text)) {
    try {
      ref = await sp.resolveShortLink(text);
    } catch (e) {
      console.error("[music] spotify short link failed:", e?.message);
    }
    if (!ref) throw new MusicError("resolve");
  }
  if (!ref && /^https?:\/\//i.test(text)) throw new MusicError("only-spotify");
  if (!sp.configured()) {
    if (ref) throw new MusicError("spotify-off");
    return one([nameSong(text, by)]); // no keys yet: names still play
  }
  try {
    if (!ref) {
      const found = await sp.search(text, 1);
      return one(found.length ? [spotifySong(found[0], by)] : []);
    }
    if (ref.type === "track") return one([spotifySong(await sp.track(ref.id), by)]);
    if (ref.type === "album") return many((await sp.album(ref.id)).tracks.map((t) => spotifySong(t, by)));
    if (ref.type === "playlist") return many((await sp.playlist(ref.id)).map((t) => spotifySong(t, by)));
    throw new MusicError("resolve");
  } catch (e) {
    if (e instanceof MusicError) throw e;
    if (e.code === "not-found") return one([]);
    if (e.code === "playlist-unavailable") throw new MusicError("playlist-limited");
    console.error("[music] spotify failed:", e?.message);
    if (!ref) return one([nameSong(text, by)]); // Spotify hiccup: the song name still plays
    throw new MusicError("spotify-off");
  }
}
const failKey = { "only-spotify": "mu_only_spotify", "spotify-off": "mu_spotify_fail", "playlist-limited": "mu_playlist_limited" };

// --- player ------------------------------------------------------------------------------------------------
const esc = (t) => String(t).replace(/[\[\]]/g, "\\$&");
const shown = (song) => (song.link ? `[${esc(song.title)}](${song.link})` : song.title);
async function nowEmbed(gid, song) {
  const em = (await b(gid)).setTitle(await r(gid, "mu_title")).setDescription(await r(gid, "mu_now", { title: shown(song), dur: song.dur, by: song.by }));
  song.cover && em.setThumbnail(song.cover);
  song.source === "spotify" && em.setFooter({ text: "Spotify" });
  return em;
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
      const n = Number(await S(this.guildId, "music_idle_minutes")) || 2;
      this.idle = setTimeout(async () => {
        try {
          await this.text?.send({ content: await r(this.guildId, "mu_idle_leave") });
        } catch {}
        this.destroy();
      }, n * 6e4);
      return;
    }
    ((this.current = t), (this.starting = !0));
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
    await this.text?.send({ embeds: [await nowEmbed(this.guildId, t)] });
  }
  onEnd(t = !1) {
    (!t &&
      this.current &&
      (this.loop === "track" ? this.songs.unshift(this.current) : this.loop === "queue" && this.songs.push(this.current)),
      this.next());
  }
  destroy() {
    this.idle && clearTimeout(this.idle);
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
const f = (e) => V({ enabledKey: "music_enabled", ...e });
(f({
  data: new p()
    .setName("play")
    .setDescription("Play a song from a Spotify link or a song name")
    .addStringOption((e) => e.setName("query").setDescription("Spotify link or song name").setRequired(!0).setMaxLength(300)),
  usage: "<song name or Spotify link>",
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
    let u = _.get(t);
    const d = Number(await S(t, "music_max_queue")) || 100,
      y = d - (u ? u.songs.length : 0);
    if (y <= 0) return e.editReply(await r(t, "mu_queue_full", { max: d }));
    let c = i.songs.slice(0, y),
      trimmed = !1;
    try {
      const lim = await getLimiter().check(e.user.id, c.length);
      if (!lim.allowed)
        return e.editReply(await r(t, lim.reason === "global" ? "mu_limit_global" : "mu_limit_user", { max: lim.max, reset: lim.reset }));
      lim.allowed < c.length && ((c = c.slice(0, lim.allowed)), (trimmed = !0));
    } catch (g) {
      console.error("[music] limit check failed:", g?.message); // never block music because the counter is down
    }
    if (u) u.text = e.channel;
    else {
      ((u = new te(t, e.channel)), (u.volume = Number(await S(t, "music_default_volume")) || 80), _.set(t, u));
      try {
        await u.connect(o);
      } catch (g) {
        return (console.error("[music] connect failed:", g?.message), u.destroy(), e.editReply(await r(t, "mu_connect_fail")));
      }
    }
    try {
      await getLimiter().commit(e.user.id, c.length);
    } catch (g) {
      console.error("[music] limit count failed:", g?.message);
    }
    const note = trimmed ? `\n${await r(t, "mu_limit_trimmed", { n: c.length })}` : "",
      R = !u.current && u.songs.length === 0,
      P = u.songs.length + 1;
    if ((u.songs.push(...c), R)) {
      ((u.skipAnnounce = !0), u.next());
      const A =
        c.length > 1
          ? `
${await r(t, "mu_added_many", { n: c.length - 1 })}`
          : "";
      return e.editReply({ embeds: [await nowEmbed(t, c[0])], content: A + note || void 0 });
    }
    return e.editReply(
      (i.many || c.length > 1
        ? await r(t, "mu_added_many", { n: c.length })
        : await r(t, "mu_added", { pos: P, title: c[0].title, dur: c[0].dur })) + note,
    );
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
      if (t) return (t.player.pause(), e.reply(await r(e.guildId, "mu_paused")));
    },
  }),
  f({
    data: new p().setName("resume").setDescription("Resume the music"),
    async execute(e) {
      const t = await w(e);
      if (t) return (t.player.unpause(), e.reply(await r(e.guildId, "mu_resumed")));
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
      return e.reply({ embeds: [await nowEmbed(t, n.current)] });
    },
  }),
  f({
    data: new p().setName("queue").setDescription("Show the song queue"),
    aliases: ["q"],
    async execute(e) {
      const t = e.guildId,
        n = _.get(t);
      if (!n || (!n.current && !n.songs.length)) return e.reply(await h(t, "mu_queue_empty"));
      const o =
          n.songs.slice(0, 15).map((u, d) => `${d + 1}. **${u.title}** (${u.dur}) — ${u.by}`).join(`
`) || (await r(t, "mu_up_next")),
        a = n.current
          ? `${await r(t, "mu_now", { title: shown(n.current), dur: n.current.dur, by: n.current.by })}

`
          : "",
        l = await r(t, `mu_loop_${n.loop}`),
        i = (await b(t))
          .setTitle(await r(t, "mu_queue_title"))
          .setDescription(a + o)
          .setFooter({ text: await r(t, "mu_queue_footer", { loop: l, vol: n.volume }) });
      return e.reply({ embeds: [i] });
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
      return ((t.volume = n), t.resource?.volume?.setVolume(n / 100), e.reply(await r(e.guildId, "mu_volume_set", { vol: n })));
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
      return ((t.loop = o), e.reply(await r(e.guildId, "mu_loop_set", { mode: await r(e.guildId, `mu_loop_${o}`) })));
    },
  }),
  console.log("[music] module loaded; spotify:", sp.configured() ? "on" : "no keys (song names only)", "; ffmpeg:", Bun.which("ffmpeg") || "not found"));
