// Voice Arena phase 4b: party games for the people sitting in a voice channel.
//   /voice game quiz   — 5 quick questions, fastest correct answers win coins
//   /voice game spy    — one player does not know the secret word, find the spy
//   /voice game truths — two truths and a lie
// Only people who are in the voice channel when the game starts can play. Games live in memory (they last a few minutes).
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';

export const TIMING = { intro: 4000, question: 15000, reveal: 3500, discuss: 180_000, vote: 60_000, prep: 90_000, truthsVote: 45_000, cooldown: 300_000 };
export const PAY = { quiz: [60, 30, 15], spyPlayers: 30, spy: 90, truthGuess: 20, truthFool: 20 };
export const LIMITS = { quizPlayers: [2, 12], spyPlayers: [3, 10], truthsPlayers: [3, 10] };
const LETTERS = ['🇦', '🇧', '🇨', '🇩'];

/* [question EN, question TR, [options EN/TR as string or [en, tr]], correct index] */
const Q = (en, tr, opts, a) => ({ en, tr, opts, a });
export const QUESTIONS = [
  Q('What is the capital of Australia?', 'Avustralya\'nın başkenti neresidir?', ['Sydney', 'Melbourne', 'Canberra', 'Perth'], 2),
  Q('Which is the largest planet in our solar system?', 'Güneş sistemindeki en büyük gezegen hangisidir?', [['Earth', 'Dünya'], ['Jupiter', 'Jüpiter'], ['Saturn', 'Satürn'], ['Neptune', 'Neptün']], 1),
  Q('What is the chemical symbol for gold?', 'Altının kimyasal sembolü nedir?', ['Au', 'Ag', 'Gd', 'Go'], 0),
  Q('How many continents are there?', 'Dünyada kaç kıta vardır?', ['5', '6', '7', '8'], 2),
  Q('Who painted the Mona Lisa?', 'Mona Lisa\'yı kim yapmıştır?', ['Michelangelo', 'Leonardo da Vinci', 'Raphael', 'Van Gogh'], 1),
  Q('Which is the largest ocean?', 'En büyük okyanus hangisidir?', [['Atlantic', 'Atlas'], ['Indian', 'Hint'], ['Arctic', 'Arktik'], ['Pacific', 'Pasifik']], 3),
  Q('Which is the fastest land animal?', 'En hızlı kara hayvanı hangisidir?', [['Lion', 'Aslan'], ['Cheetah', 'Çita'], ['Horse', 'At'], ['Leopard', 'Leopar']], 1),
  Q('What is the smallest prime number?', 'En küçük asal sayı kaçtır?', ['0', '1', '2', '3'], 2),
  Q('What is the hardest natural substance?', 'Doğadaki en sert madde hangisidir?', [['Gold', 'Altın'], ['Iron', 'Demir'], ['Diamond', 'Elmas'], ['Quartz', 'Kuvars']], 2),
  Q('Which planet is called the Red Planet?', 'Hangi gezegene Kızıl Gezegen denir?', [['Venus', 'Venüs'], ['Mars', 'Mars'], ['Mercury', 'Merkür'], ['Saturn', 'Satürn']], 1),
  Q('How many players per team are on the pitch in football?', 'Futbolda sahada takım başına kaç oyuncu bulunur?', ['9', '10', '11', '12'], 2),
  Q('What is the capital of Japan?', 'Japonya\'nın başkenti neresidir?', ['Osaka', 'Kyoto', ['Tokyo', 'Tokyo'], 'Nagoya'], 2),
  Q('What is H2O?', 'H2O nedir?', [['Salt', 'Tuz'], ['Water', 'Su'], ['Oxygen', 'Oksijen'], ['Hydrogen', 'Hidrojen']], 1),
  Q('Which river flows through Cairo?', 'Kahire\'den hangi nehir geçer?', [['Nile', 'Nil'], ['Danube', 'Tuna'], ['Rhine', 'Ren'], ['Seine', 'Sen']], 0),
  Q('How many sides does a hexagon have?', 'Altıgenin kaç kenarı vardır?', ['5', '6', '7', '8'], 1),
  Q('Which language has the most native speakers?', 'Hangi dilin ana dili olarak konuşanı en çoktur?', [['English', 'İngilizce'], ['Spanish', 'İspanyolca'], ['Mandarin Chinese', 'Çince (Mandarin)'], ['Hindi', 'Hintçe']], 2),
  Q('Who wrote "Romeo and Juliet"?', '"Romeo ve Juliet"i kim yazmıştır?', ['Dickens', 'Shakespeare', 'Tolstoy', 'Homer'], 1),
  Q('Which gas do plants take in from the air?', 'Bitkiler havadan hangi gazı alır?', [['Oxygen', 'Oksijen'], ['Nitrogen', 'Azot'], ['Carbon dioxide', 'Karbondioksit'], ['Helium', 'Helyum']], 2),
  Q('How many days are in a leap year?', 'Artık yılda kaç gün vardır?', ['364', '365', '366', '367'], 2),
  Q('Which is the smallest country in the world?', 'Dünyanın en küçük ülkesi hangisidir?', ['Monaco', ['Vatican City', 'Vatikan'], 'Malta', 'San Marino'], 1),
  Q('What is the capital of Turkey?', 'Türkiye\'nin başkenti neresidir?', [['Istanbul', 'İstanbul'], 'Ankara', ['Izmir', 'İzmir'], 'Bursa'], 1),
  Q('What is the capital of Azerbaijan?', 'Azerbaycan\'ın başkenti neresidir?', [['Ganja', 'Gence'], ['Baku', 'Bakü'], ['Sumqayit', 'Sumgayıt'], ['Shaki', 'Şeki']], 1),
  Q('Which planet is famous for its rings?', 'Halkalarıyla ünlü gezegen hangisidir?', ['Mars', ['Saturn', 'Satürn'], ['Venus', 'Venüs'], ['Earth', 'Dünya']], 1),
  Q('Which organ pumps blood through the body?', 'Hangi organ kanı vücuda pompalar?', [['Lungs', 'Akciğer'], ['Liver', 'Karaciğer'], ['Heart', 'Kalp'], ['Kidney', 'Böbrek']], 2),
  Q('How many strings does a standard guitar have?', 'Standart bir gitarın kaç teli vardır?', ['4', '5', '6', '7'], 2),
  Q('In which sport do you score a slam dunk?', 'Smaç hangi sporda yapılır?', [['Tennis', 'Tenis'], ['Basketball', 'Basketbol'], 'Golf', ['Volleyball', 'Voleybol']], 1),
  Q('At what temperature does water boil at sea level (°C)?', 'Su deniz seviyesinde kaç °C\'de kaynar?', ['90', '100', '110', '120'], 1),
  Q('Which element has the symbol "O"?', '"O" sembolü hangi elemente aittir?', [['Gold', 'Altın'], ['Oxygen', 'Oksijen'], 'Osmium', 'Oganesson'], 1),
  Q('What is the largest mammal?', 'En büyük memeli hangisidir?', [['Elephant', 'Fil'], ['Blue whale', 'Mavi balina'], ['Giraffe', 'Zürafa'], ['Hippo', 'Su aygırı']], 1),
  Q('What is 12 × 12?', '12 × 12 kaçtır?', ['124', '134', '144', '154'], 2),
];
export const SPY_WORDS = [
  ['animals', 'Elephant', 'Fil'], ['animals', 'Penguin', 'Penguen'], ['animals', 'Dolphin', 'Yunus'], ['animals', 'Giraffe', 'Zürafa'], ['animals', 'Octopus', 'Ahtapot'],
  ['food', 'Pizza', 'Pizza'], ['food', 'Sushi', 'Suşi'], ['food', 'Burger', 'Hamburger'], ['food', 'Chocolate', 'Çikolata'], ['food', 'Kebab', 'Kebap'],
  ['places', 'Beach', 'Plaj'], ['places', 'Library', 'Kütüphane'], ['places', 'Airport', 'Havalimanı'], ['places', 'Hospital', 'Hastane'], ['places', 'Cinema', 'Sinema'],
  ['jobs', 'Pilot', 'Pilot'], ['jobs', 'Chef', 'Aşçı'], ['jobs', 'Teacher', 'Öğretmen'], ['jobs', 'Doctor', 'Doktor'], ['jobs', 'Astronaut', 'Astronot'],
  ['tech', 'Minecraft', 'Minecraft'], ['tech', 'Keyboard', 'Klavye'], ['tech', 'Robot', 'Robot'], ['tech', 'Smartphone', 'Akıllı telefon'], ['tech', 'Headphones', 'Kulaklık'],
  ['nature', 'Volcano', 'Yanardağ'], ['nature', 'Rainbow', 'Gökkuşağı'], ['nature', 'Desert', 'Çöl'], ['nature', 'Waterfall', 'Şelale'], ['nature', 'Moon', 'Ay'],
  ['sports', 'Football', 'Futbol'], ['sports', 'Basketball', 'Basketbol'], ['sports', 'Swimming', 'Yüzme'], ['sports', 'Chess', 'Satranç'], ['sports', 'Boxing', 'Boks'],
];
const CATS = { animals: ['Animals', 'Hayvanlar'], food: ['Food', 'Yiyecek'], places: ['Places', 'Mekânlar'], jobs: ['Jobs', 'Meslekler'], tech: ['Tech', 'Teknoloji'], nature: ['Nature', 'Doğa'], sports: ['Sports', 'Spor'] };

const TEXT = {
  en: {
    err_off: 'Voice Arena party games are turned off on this server.', err_voice: '❌ Join a voice channel first, the game is played with the people in it.',
    err_min: '❌ This game needs at least **{n}** people in your voice channel.', err_max: '❌ This game supports up to **{n}** people. Try with a smaller channel.',
    err_busy: '❌ A game is already running in your voice channel.', err_cool: '❌ Your voice channel needs a short break ({min} min) before the next game.', err_daily: '❌ This server reached today\'s party game limit ({n}).',
    not_player: 'You are not part of this game. Join the voice channel before the next one!', over: 'This game is over.', locked: 'Answer locked in!', vote_saved: 'Vote saved. You can change it until the vote ends.',
    quiz_title: '🧠 Voice Quiz', quiz_intro: '{n} questions • {s} seconds each\nPlayers: {players}\nFast answers score more. Top 3 win coins!', quiz_q: 'Question {k}/{n}', quiz_ends: 'Time ends {t}',
    quiz_right: '✅ Correct answer: **{a}**', quiz_who: 'Got it right: {who}', quiz_nobody: 'Nobody got it.', quiz_result: '🏆 Quiz results',
    spy_title: '🕵️ Find the Spy', spy_intro: 'Players ({n}): {players}\nPress the button to see your secret word. **One of you is the spy** and does not know it!\nTalk in voice, describe the word without saying it, then vote. Discussion ends {t}.',
    spy_btn: 'Show my word', spy_early: 'Start the vote', spy_early_n: 'Vote starts when most players press this ({k}/{n})', spy_word: '🔑 Your word: **{w}**', spy_you: '🕵️ You are the **SPY**! The category is **{c}**. Blend in!',
    spy_vote: '🗳️ Who is the spy?', spy_vote_pick: 'Pick the spy', spy_vote_desc: 'Vote now! Ends {t}', spy_caught: '🎉 The spy {spy} was caught! The word was **{w}**.', spy_escaped: '🕵️ The spy {spy} escaped! The word was **{w}**.',
    spy_votes: 'Votes', spy_paid: 'Winners got coins.', truths_title: '🤥 Two Truths and a Lie', truths_intro: '{author} will write three statements about themselves: two truths and one lie.\nEveryone else guesses the lie!',
    truths_btn: 'Write my statements', truths_not_you: 'Only {user} can write the statements.', truths_modal: 'Two truths, one lie', truths_s: 'Statement {n}', truths_lie: 'Which one is the lie? (1, 2 or 3)',
    truths_vote: 'Which one is the lie?', truths_vote_desc: 'Vote now! Ends {t}', truths_bad: '❌ Fill all statements and pick 1, 2 or 3 as the lie.', truths_ok: 'Statements saved!',
    truths_result: '✅ The lie was **#{n}**: {lie}', truths_guessed: 'Guessed right: {who}', truths_none: 'Nobody guessed it, {author} wins big!', truths_timeout: '⌛ {author} did not write the statements in time. Game cancelled.',
    paid: '💰 Coins: {list}', nobody: 'nobody',
  },
  tr: {
    err_off: 'Voice Arena parti oyunları bu sunucuda kapalı.', err_voice: '❌ Önce bir ses kanalına gir, oyun kanaldaki kişilerle oynanır.',
    err_min: '❌ Bu oyun için ses kanalında en az **{n}** kişi olmalı.', err_max: '❌ Bu oyun en fazla **{n}** kişiyle oynanır. Daha küçük bir kanalla dene.',
    err_busy: '❌ Ses kanalında zaten bir oyun sürüyor.', err_cool: '❌ Ses kanalının bir sonraki oyundan önce kısa bir molaya ({min} dk) ihtiyacı var.', err_daily: '❌ Bu sunucu bugünkü parti oyunu sınırına ulaştı ({n}).',
    not_player: 'Bu oyunun oyuncusu değilsin. Bir sonrakinden önce ses kanalına gir!', over: 'Bu oyun bitti.', locked: 'Cevabın kilitlendi!', vote_saved: 'Oyun kaydedildi. Oylama bitene kadar değiştirebilirsin.',
    quiz_title: '🧠 Ses Bilgi Yarışması', quiz_intro: '{n} soru • her biri {s} saniye\nOyuncular: {players}\nHızlı cevap daha çok puan verir. İlk 3 kişi coin kazanır!', quiz_q: 'Soru {k}/{n}', quiz_ends: 'Süre bitişi {t}',
    quiz_right: '✅ Doğru cevap: **{a}**', quiz_who: 'Bilenler: {who}', quiz_nobody: 'Kimse bilemedi.', quiz_result: '🏆 Yarışma sonuçları',
    spy_title: '🕵️ Casusu Bul', spy_intro: 'Oyuncular ({n}): {players}\nGizli kelimeni görmek için düğmeye bas. **Biriniz casus** ve bunu bilmiyorsunuz!\nSeste konuşun, kelimeyi söylemeden anlatın, sonra oylayın. Tartışma bitişi {t}.',
    spy_btn: 'Kelimemi göster', spy_early: 'Oylamayı başlat', spy_early_n: 'Çoğunluk basınca oylama başlar ({k}/{n})', spy_word: '🔑 Kelimen: **{w}**', spy_you: '🕵️ Sen **CASUSSUN**! Kategori: **{c}**. Fark ettirme!',
    spy_vote: '🗳️ Casus kim?', spy_vote_pick: 'Casusu seç', spy_vote_desc: 'Şimdi oyla! Bitiş {t}', spy_caught: '🎉 Casus {spy} yakalandı! Kelime **{w}** idi.', spy_escaped: '🕵️ Casus {spy} kaçtı! Kelime **{w}** idi.',
    spy_votes: 'Oylar', spy_paid: 'Kazananlar coin aldı.', truths_title: '🤥 İki Doğru Bir Yalan', truths_intro: '{author} kendisi hakkında üç cümle yazacak: iki doğru, bir yalan.\nDiğerleri yalanı bulur!',
    truths_btn: 'Cümlelerimi yaz', truths_not_you: 'Cümleleri sadece {user} yazabilir.', truths_modal: 'İki doğru, bir yalan', truths_s: '{n}. cümle', truths_lie: 'Hangisi yalan? (1, 2 ya da 3)',
    truths_vote: 'Hangisi yalan?', truths_vote_desc: 'Şimdi oyla! Bitiş {t}', truths_bad: '❌ Tüm cümleleri doldur ve yalan olarak 1, 2 ya da 3 seç.', truths_ok: 'Cümleler kaydedildi!',
    truths_result: '✅ Yalan **{n}. cümleydi**: {lie}', truths_guessed: 'Doğru bilenler: {who}', truths_none: 'Kimse bilemedi, {author} büyük kazandı!', truths_timeout: '⌛ {author} cümleleri zamanında yazmadı. Oyun iptal.',
    paid: '💰 Coinler: {list}', nobody: 'kimse',
  },
};
const fill = (s, p = {}) => String(s).replace(/\{(\w+)\}/g, (_, k) => (Object.hasOwn(p, k) && p[k] != null ? p[k] : `{${k}}`));
export const gt = (lang, key, vars) => fill((TEXT[lang] || TEXT.en)[key] ?? TEXT.en[key] ?? key, vars);
export { TEXT as GAME_TEXT };
const opt = (o, lang) => (Array.isArray(o) ? (lang === 'tr' ? o[1] : o[0]) : o);
const shuffle = (arr, rng) => { const a = [...arr]; for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; };
const pickOne = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];

export async function installGames(api, { fmtDur }) {
  void fmtDur;
  const { G, premium } = api;
  const { client } = G;
  const timing = api.gameTiming = { ...TIMING };
  const games = new Map(); // id -> game
  const channelGame = new Map(); // voice channel id -> game id
  const cooldownUntil = new Map(); // voice channel id -> ms
  const daily = new Map(); // `${gid}:${day}` -> count
  const sleepers = new Set();
  const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); t.unref?.(); sleepers.add(t); });
  api.stops.push(() => { for (const t of sleepers) clearTimeout(t); });
  const newId = () => Math.random().toString(36).slice(2, 9);
  const mention = (ids) => ids.map((u) => `<@${u}>`).join(' ') || '—';
  const stamp = (ms) => `<t:${Math.floor(ms / 1000)}:R>`;
  const emb = (gid) => G.embed(gid);
  const noPing = { parse: [] };

  async function payout(game, entries) {
    const paid = [];
    for (const [uid, n] of entries) if (n > 0) { await G.pay(game.gid, uid, n).catch(() => {}); paid.push(`<@${uid}> +${n}`); }
    return paid.length ? gt(game.lang, 'paid', { list: paid.join(', ') }) : '';
  }

  /* ------------------------------ start ------------------------------ */
  async function start(i, lang) {
    const gid = i.guildId;
    await i.deferReply();
    const type = i.options.getString('type') || 'quiz';
    const bad = (key, vars) => i.editReply({ content: gt(lang, key, vars), allowedMentions: noPing });
    const cfg = await api.cfg(gid);
    if (!(await api.enabledIn(gid)) || !cfg.enabled || !cfg.games.enabled) return bad('err_off');
    const guild = i.guild || client.guilds.cache.get(gid);
    const me = api.statesOf(guild).find((s) => s.userId === i.user.id);
    if (!me?.channelId) return bad('err_voice');
    const vc = me.channelId;
    const players = api.statesOf(guild).filter((s) => s.channelId === vc && !s.bot).map((s) => s.userId);
    const [min, max] = LIMITS[`${type}Players`] || LIMITS.quizPlayers;
    if (players.length < min) return bad('err_min', { n: min });
    if (players.length > max) return bad('err_max', { n: max });
    if (channelGame.has(vc)) return bad('err_busy');
    if ((cooldownUntil.get(vc) || 0) > api.now()) return bad('err_cool', { min: Math.ceil(timing.cooldown / 60000) });
    const dayKey = `${gid}:${api.guildDay(cfg)}`;
    const limit = await premium.value(gid, 'voice_games_daily');
    if ((daily.get(dayKey) || 0) >= limit) return bad('err_daily', { n: limit });
    daily.set(dayKey, (daily.get(dayKey) || 0) + 1);
    const game = { id: newId(), type, gid, guild, vc, lang, players, channelId: i.channelId, host: i.user.id, over: false, started: api.now() };
    games.set(game.id, game); channelGame.set(vc, game.id);
    const finish = () => { game.over = true; games.delete(game.id); channelGame.delete(vc); cooldownUntil.set(vc, api.now() + timing.cooldown); };
    const run = type === 'spy' ? runSpy : type === 'truths' ? runTruths : runQuiz;
    // the game runs in the background; the command reply becomes the game message
    run(game, i).catch((e) => console.error('[voice] game', e?.message || e)).finally(finish);
    return game;
  }
  api.startGame = start;
  api.registerSub('game', {
    build: (s) => s.setDescription('Play a party game with the people in your voice channel')
      .addStringOption((o) => o.setName('type').setDescription('Which game?').setRequired(true)
        .addChoices({ name: 'Quiz (2+ players)', value: 'quiz' }, { name: 'Find the spy (3+ players)', value: 'spy' }, { name: 'Two truths and a lie (3+ players)', value: 'truths' })),
    run: start,
  });

  /* ------------------------------ quiz ------------------------------ */
  async function runQuiz(game, i) {
    const { lang, gid } = game;
    const qs = shuffle(QUESTIONS, api.rng).slice(0, 5);
    game.scores = new Map(game.players.map((u) => [u, 0]));
    const intro = (await emb(gid)).setTitle(gt(lang, 'quiz_title')).setDescription(gt(lang, 'quiz_intro', { n: qs.length, s: Math.round(timing.question / 1000), players: mention(game.players) }));
    const msg = await i.editReply({ embeds: [intro], components: [], allowedMentions: noPing });
    await sleep(timing.intro);
    for (let k = 0; k < qs.length; k++) {
      const q = qs[k];
      const order = shuffle([0, 1, 2, 3], api.rng);
      const texts = order.map((o) => opt(q.opts[o], lang));
      const correct = order.indexOf(q.a);
      const endsAt = api.now() + timing.question;
      game.q = { correct, answers: new Map(), endsAt, resolve: null };
      const allIn = new Promise((r) => { game.q.resolve = r; });
      const e = (await emb(gid)).setTitle(`${gt(lang, 'quiz_title')} • ${gt(lang, 'quiz_q', { k: k + 1, n: qs.length })}`)
        .setDescription(`**${q[lang === 'tr' ? 'tr' : 'en']}**\n\n${texts.map((x, n) => `${LETTERS[n]} ${x}`).join('\n')}\n\n⏱️ ${gt(lang, 'quiz_ends', { t: stamp(endsAt) })}`);
      const row = new ActionRowBuilder().addComponents(texts.map((x, n) => new ButtonBuilder().setCustomId(`vg:${game.id}:a${n}`).setStyle(ButtonStyle.Primary).setLabel(String(x).slice(0, 80)).setEmoji(LETTERS[n])));
      await msg.edit({ embeds: [e], components: [row], allowedMentions: noPing });
      await Promise.race([sleep(timing.question), allIn]);
      game.q.closed = true;
      const right = [];
      for (const [uid, a] of game.q.answers) if (a.idx === correct) { right.push(uid); game.scores.set(uid, (game.scores.get(uid) || 0) + 100 + Math.round(Math.max(0, endsAt - a.at) / timing.question * 100)); }
      const rev = (await emb(gid)).setTitle(`${gt(lang, 'quiz_title')} • ${gt(lang, 'quiz_q', { k: k + 1, n: qs.length })}`)
        .setDescription(`**${q[lang === 'tr' ? 'tr' : 'en']}**\n\n${gt(lang, 'quiz_right', { a: `${LETTERS[correct]} ${texts[correct]}` })}\n${right.length ? gt(lang, 'quiz_who', { who: mention(right) }) : gt(lang, 'quiz_nobody')}`);
      await msg.edit({ embeds: [rev], components: [], allowedMentions: noPing });
      if (k < qs.length - 1) await sleep(timing.reveal);
    }
    const ranking = [...game.scores].sort((a, b) => b[1] - a[1]);
    const pay = ranking.slice(0, 3).filter(([, s]) => s > 0).map(([u], k) => [u, PAY.quiz[k]]);
    const paid = await payout(game, game.players.length >= 2 ? pay : []);
    const end = (await emb(gid)).setTitle(gt(lang, 'quiz_result'))
      .setDescription(`${ranking.map(([u, s], k) => `${['🥇', '🥈', '🥉'][k] || '▫️'} <@${u}> • **${s}**`).join('\n')}${paid ? `\n\n${paid}` : ''}`);
    await msg.edit({ embeds: [end], components: [], allowedMentions: noPing });
    game.result = { ranking, pay };
  }

  /* ------------------------------ spy ------------------------------ */
  async function runSpy(game, i) {
    const { lang, gid } = game;
    const [cat, en, tr] = pickOne(SPY_WORDS, api.rng);
    const word = lang === 'tr' ? tr : en;
    const spy = pickOne(game.players, api.rng);
    Object.assign(game, { word, cat, spy, votes: new Map(), early: new Set(), phase: 'talk' });
    const endsAt = api.now() + timing.discuss;
    const e = (await emb(gid)).setTitle(gt(lang, 'spy_title')).setDescription(gt(lang, 'spy_intro', { n: game.players.length, players: mention(game.players), t: stamp(endsAt) }))
      .setFooter({ text: gt(lang, 'spy_early_n', { k: 0, n: game.players.length }) });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`vg:${game.id}:show`).setStyle(ButtonStyle.Primary).setEmoji('🔑').setLabel(gt(lang, 'spy_btn')),
      new ButtonBuilder().setCustomId(`vg:${game.id}:early`).setStyle(ButtonStyle.Secondary).setEmoji('🗳️').setLabel(gt(lang, 'spy_early')));
    const msg = await i.editReply({ embeds: [e], components: [row], allowedMentions: noPing });
    game.msg = msg;
    game.earlyDone = new Promise((r) => { game.earlyResolve = r; });
    await Promise.race([sleep(timing.discuss), game.earlyDone]);
    // voting
    game.phase = 'vote';
    const voteAt = api.now() + timing.vote;
    const names = await Promise.all(game.players.map(async (u) => ({ u, name: (game.guild.members?.cache?.get?.(u)?.displayName) || (client.users?.cache?.get?.(u)?.username) || u })));
    const menu = new StringSelectMenuBuilder().setCustomId(`vg:${game.id}:vote`).setPlaceholder(gt(lang, 'spy_vote_pick'))
      .addOptions(names.map((n) => ({ label: String(n.name).slice(0, 100), value: n.u, emoji: '🕵️' })));
    const ve = (await emb(gid)).setTitle(gt(lang, 'spy_vote')).setDescription(gt(lang, 'spy_vote_desc', { t: stamp(voteAt) }));
    await msg.edit({ embeds: [ve], components: [new ActionRowBuilder().addComponents(menu)], allowedMentions: noPing });
    game.allVoted = new Promise((r) => { game.voteResolve = r; });
    await Promise.race([sleep(timing.vote), game.allVoted]);
    game.phase = 'done';
    const tally = new Map();
    for (const target of game.votes.values()) tally.set(target, (tally.get(target) || 0) + 1);
    const sorted = [...tally].sort((a, b) => b[1] - a[1]);
    const caught = sorted.length > 0 && sorted[0][0] === spy && (sorted.length === 1 || sorted[1][1] < sorted[0][1]);
    const winners = caught ? game.players.filter((u) => u !== spy).map((u) => [u, PAY.spyPlayers]) : [[spy, PAY.spy]];
    const paid = await payout(game, winners);
    const out = (await emb(gid)).setTitle(gt(lang, 'spy_title'))
      .setDescription(`${gt(lang, caught ? 'spy_caught' : 'spy_escaped', { spy: `<@${spy}>`, w: word })}\n\n**${gt(lang, 'spy_votes')}**\n${sorted.map(([u, n]) => `<@${u}> • ${n}`).join('\n') || '—'}${paid ? `\n\n${paid}` : ''}`);
    await msg.edit({ embeds: [out], components: [], allowedMentions: noPing });
    game.result = { caught, spy, winners };
  }

  /* ------------------------------ two truths and a lie ------------------------------ */
  async function runTruths(game, i) {
    const { lang, gid } = game;
    const author = pickOne(game.players, api.rng);
    Object.assign(game, { author, phase: 'prep', votes: new Map(), statements: null, lie: null });
    const e = (await emb(gid)).setTitle(gt(lang, 'truths_title')).setDescription(gt(lang, 'truths_intro', { author: `<@${author}>` }));
    const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`vg:${game.id}:write`).setStyle(ButtonStyle.Primary).setEmoji('✍️').setLabel(gt(lang, 'truths_btn')));
    const msg = await i.editReply({ content: `<@${author}>`, embeds: [e], components: [row], allowedMentions: { users: [author] } });
    game.msg = msg;
    game.prepDone = new Promise((r) => { game.prepResolve = r; });
    await Promise.race([sleep(timing.prep), game.prepDone]);
    if (!game.statements) {
      const t = (await emb(gid)).setTitle(gt(lang, 'truths_title')).setDescription(gt(lang, 'truths_timeout', { author: `<@${author}>` }));
      await msg.edit({ content: '', embeds: [t], components: [], allowedMentions: noPing });
      return;
    }
    game.phase = 'vote';
    const voteAt = api.now() + timing.truthsVote;
    const voters = game.players.filter((u) => u !== author);
    game.voters = voters;
    const ve = (await emb(gid)).setTitle(`${gt(lang, 'truths_title')} • ${gt(lang, 'truths_vote')}`)
      .setDescription(`<@${author}>\n\n${game.statements.map((s, n) => `**${n + 1}.** ${s}`).join('\n')}\n\n${gt(lang, 'truths_vote_desc', { t: stamp(voteAt) })}`);
    const vrow = new ActionRowBuilder().addComponents([0, 1, 2].map((n) => new ButtonBuilder().setCustomId(`vg:${game.id}:t${n}`).setStyle(ButtonStyle.Primary).setLabel(String(n + 1))));
    await msg.edit({ content: '', embeds: [ve], components: [vrow], allowedMentions: noPing });
    game.allVoted = new Promise((r) => { game.voteResolve = r; });
    await Promise.race([sleep(timing.truthsVote), game.allVoted]);
    game.phase = 'done';
    const right = [...game.votes].filter(([, v]) => v === game.lie).map(([u]) => u);
    const fooled = [...game.votes].filter(([, v]) => v !== game.lie).length;
    const entries = [...right.map((u) => [u, PAY.truthGuess]), [author, Math.min(fooled * PAY.truthFool, PAY.truthFool * 3)]];
    const paid = await payout(game, entries);
    const out = (await emb(gid)).setTitle(gt(lang, 'truths_title'))
      .setDescription(`${gt(lang, 'truths_result', { n: game.lie + 1, lie: game.statements[game.lie] })}\n${right.length ? gt(lang, 'truths_guessed', { who: mention(right) }) : gt(lang, 'truths_none', { author: `<@${author}>` })}${paid ? `\n\n${paid}` : ''}`);
    await msg.edit({ content: '', embeds: [out], components: [], allowedMentions: noPing });
    game.result = { right, fooled, author };
  }

  /* ------------------------------ interactions ------------------------------ */
  async function onInteraction(i) {
    const [, id, action] = i.customId.split(':');
    const game = games.get(id);
    const lang = await api.getLang(i.guildId);
    const eph = (c) => i.reply({ content: c, flags: MessageFlags.Ephemeral, allowedMentions: noPing });
    if (!game || game.over) return eph(gt(lang, 'over'));
    if (!game.players.includes(i.user.id)) return eph(gt(lang, 'not_player'));
    // quiz answers
    if (action?.startsWith('a') && game.type === 'quiz') {
      const q = game.q;
      if (!q || q.closed || api.now() > q.endsAt) return eph(gt(lang, 'over'));
      if (!q.answers.has(i.user.id)) q.answers.set(i.user.id, { idx: Number(action.slice(1)), at: api.now() });
      if (q.answers.size >= game.players.length) q.resolve?.();
      return eph(gt(lang, 'locked'));
    }
    if (game.type === 'spy') {
      if (action === 'show') return eph(i.user.id === game.spy ? gt(lang, 'spy_you', { c: CATS[game.cat][lang === 'tr' ? 1 : 0] }) : gt(lang, 'spy_word', { w: game.word }));
      if (action === 'early' && game.phase === 'talk') {
        game.early.add(i.user.id);
        if (game.early.size * 2 > game.players.length) game.earlyResolve?.();
        return eph(gt(lang, 'spy_early_n', { k: game.early.size, n: game.players.length }));
      }
      if (action === 'vote' && game.phase === 'vote') {
        game.votes.set(i.user.id, i.values[0]);
        if (game.votes.size >= game.players.length) game.voteResolve?.();
        return eph(gt(lang, 'vote_saved'));
      }
    }
    if (game.type === 'truths') {
      if (action === 'write' && game.phase === 'prep') {
        if (i.user.id !== game.author) return eph(gt(lang, 'truths_not_you', { user: `<@${game.author}>` }));
        const inp = (cid, label, max) => new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(cid).setLabel(label.slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(max));
        return i.showModal(new ModalBuilder().setCustomId(`vg:${game.id}:modal`).setTitle(gt(lang, 'truths_modal')).addComponents(
          inp('a', gt(lang, 'truths_s', { n: 1 }), 100), inp('b', gt(lang, 'truths_s', { n: 2 }), 100), inp('c', gt(lang, 'truths_s', { n: 3 }), 100), inp('d', gt(lang, 'truths_lie'), 1)));
      }
      if (action === 'modal' && game.phase === 'prep') {
        if (i.user.id !== game.author) return eph(gt(lang, 'truths_not_you', { user: `<@${game.author}>` }));
        const st = ['a', 'b', 'c'].map((k) => String(i.fields.getTextInputValue(k) || '').trim());
        const lie = Number(String(i.fields.getTextInputValue('d') || '').trim()) - 1;
        if (st.some((x) => !x) || !Number.isInteger(lie) || lie < 0 || lie > 2) return eph(gt(lang, 'truths_bad'));
        game.statements = st; game.lie = lie; game.prepResolve?.();
        return eph(gt(lang, 'truths_ok'));
      }
      if (/^t[0-2]$/.test(action || '') && game.phase === 'vote') {
        if (i.user.id === game.author) return eph(gt(lang, 'truths_not_you', { user: `<@${game.author}>` }));
        game.votes.set(i.user.id, Number(action[1]));
        if (game.votes.size >= game.voters.length) game.voteResolve?.();
        return eph(gt(lang, 'locked'));
      }
    }
    return eph(gt(lang, 'over'));
  }
  client.on('interactionCreate', async (i) => {
    if (!i.customId?.startsWith?.('vg:')) return;
    try { await onInteraction(i); } catch (e) {
      console.error('[voice] game interaction', e?.message || e);
      try { if (!i.replied && !i.deferred) await i.reply({ content: '❌ Error', flags: MessageFlags.Ephemeral }); } catch { /* ignore */ }
    }
  });
  api.games = games;

  // settings section: one switch plus an overview
  const ST = {
    en: { label: 'Party games', desc: 'Quiz, find the spy, two truths and a lie', status: '**Party games:** {on}\n**Games per day:** {n}\n\n🧠 **Quiz** — fastest correct answers win coins (2+ players)\n🕵️ **Find the spy** — one player does not know the word (3-10 players)\n🤥 **Two truths and a lie** — spot the lie (3-10 players)\n\nPlayers use `/voice game` while they sit in a voice channel.', toggle: 'Party games', on: 'ON', off: 'OFF' },
    tr: { label: 'Parti oyunları', desc: 'Bilgi yarışması, casusu bul, iki doğru bir yalan', status: '**Parti oyunları:** {on}\n**Günlük oyun sayısı:** {n}\n\n🧠 **Bilgi yarışması** — en hızlı doğru cevap coin kazanır (2+ kişi)\n🕵️ **Casusu bul** — biri kelimeyi bilmiyor (3-10 kişi)\n🤥 **İki doğru bir yalan** — yalanı bul (3-10 kişi)\n\nOyuncular ses kanalındayken `/voice game` kullanır.', toggle: 'Parti oyunları', on: 'AÇIK', off: 'KAPALI' },
  };
  api.registerSection({
    id: 'games', emoji: '🎲', label: { en: ST.en.label, tr: ST.tr.label }, desc: { en: ST.en.desc, tr: ST.tr.desc },
    async text(lang, cfg, ctx) { const x = ST[lang] || ST.en; return fill(x.status, { on: cfg.games.enabled ? x.on : x.off, n: await ctx.value('voice_games_daily') }); },
    async components(lang, cfg) {
      const x = ST[lang] || ST.en;
      return [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('vs:xx:games:toggle').setLabel(`${x.toggle}: ${cfg.games.enabled ? x.on : x.off}`).setStyle(cfg.games.enabled ? ButtonStyle.Success : ButtonStyle.Secondary))];
    },
    actions: { toggle: { run: async (ctx) => { await ctx.update((c) => { c.games.enabled = !c.games.enabled; }); } } },
  });
  api.gameWaiters = { wait: async (game) => { while (!game.over) await new Promise((r) => setTimeout(r, 2)); } };
}
