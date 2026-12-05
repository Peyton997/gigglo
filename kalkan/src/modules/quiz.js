'use strict';
const { tx } = require('../i18n');
// Güvenlik farkındalık sınavı: 6 rastgele soru, geçenlere rol verilir. Mod/dosya tuzaklarına karşı en etkili önlem: bilinç.
const crypto = require('crypto');
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, InteractionContextType } = require('discord.js');
const { respond, truncate, fmtDuration } = require('../util');

const PASS = 5;
const PER_QUIZ = 6;
const COOLDOWN_MS = 30 * 60e3;
const SESSION_TTL = 15 * 60e3;

// Her soru: q, doğru cevap (ok), yanlışlar (bad), açıklama (why)
// The question bank is built on use so the text follows the server language.
const pool = () => [
  { q: tx('A "moderator" DMs you saying "run this .jar file to save the server". What do you do?'),
    ok: tx('I don\'t run it; I verify the staff member through another channel (voice or inside the server).'),
    bad: [tx('I run it right away, it\'s an emergency.'), tx('I run it first, and delete it if it doesn\'t work.')],
    why: tx('Malicious mods/files take over your account and your computer. "Rushing you" is a classic scam technique.') },
  { q: tx('A message says "Free Nitro gift! Scan the QR code with your phone". Which is correct?'),
    ok: tx('I don\'t scan it; logging in with a QR code means handing your account to the other person.'),
    bad: [tx('I scan it, I won\'t miss free Nitro.'), tx('I have it scanned from my friend\'s phone.')],
    why: tx('A QR code login gives the attacker permission to sign in to your account. Gifts are never given by scanning a QR code.') },
  { q: tx('What is a Discord "token"?'),
    ok: tx('A secret key that gives full access to your account without a password or 2FA; it is never shared with anyone.'),
    bad: [tx('The invite code needed to join a server.'), tx('The public ID number that bots use.')],
    why: tx('If a token is stolen, the attacker gets into your account bypassing the password and 2FA. This is the sole target of many malware families.') },
  { q: tx('Where is it safest to download a Minecraft mod from?'),
    ok: tx('From the official project page on Modrinth or CurseForge.'),
    bad: [tx('From wherever someone sent it in chat.'), tx('From random "free mod" sites full of ads.')],
    why: tx('The loss of a clan server also started with a malicious mod. Official platforms scan files and track publishers.') },
  { q: tx('Why should you enable two-factor authentication (2FA) on your account?'),
    ok: tx('Even if your password is stolen, the attacker can\'t sign in with it alone.'),
    bad: [tx('So my account opens faster.'), tx('That\'s the only way bots work.')],
    why: tx('2FA is a second lock. It should be mandatory, especially on admin accounts.') },
  { q: tx('A friend suddenly sent a file saying "can you test this new game/mod?", which they normally never do. What most likely happened?'),
    ok: tx('Their account may have been compromised; I won\'t open the file and I\'ll warn them another way.'),
    bad: [tx('They\'re joking, I\'ll open it.'), tx('If the file is small it\'s fine, I\'ll open it.')],
    why: tx('Compromised accounts are used to spread malicious files to their friends list. Even if it comes from someone you trust, verify suspicious behavior.') },
  { q: tx('What do you think about giving everyone the "Administrator" role on a server?'),
    ok: tx('Wrong; everyone should get only the minimum permissions their job needs.'),
    bad: [tx('It shows trust, good idea.'), tx('No problem, there\'s already a bot.')],
    why: tx('When an account is stolen, the damage grows with that account\'s permissions. The "least privilege" principle saves servers.') },
  { q: tx('A bot invite link asks for the "Administrator" permission. What do you do?'),
    ok: tx('I question why it\'s needed and, if possible, add it with only the necessary permissions.'),
    bad: [tx('I grant it and add it; it\'s a bot after all.'), tx('I add it without asking the server owner.')],
    why: tx('If a bot with administrator permission is compromised, the whole server is lost. Adding bots should be done in a controlled way by staff.') },
  { q: tx('Why can shortened links like bit.ly be risky?'),
    ok: tx('The real destination is hidden; you can\'t know where it goes until you click.'),
    bad: [tx('Because they open more slowly.'), tx('There\'s no risk, they\'re all safe.')],
    why: tx('Shorteners are often used to hide fake login pages or malicious downloads.') },
  { q: tx('Which is the best approach for account passwords?'),
    ok: tx('A separate, long password for each account, kept in a password manager.'),
    bad: [tx('Always the same easy password, so it\'s easy to remember.'), tx('My birth date + my name.')],
    why: tx('If the same password leaks somewhere, all your accounts fall together.') },
  { q: tx('A page that looks like the Discord login page has opened. What should you check first?'),
    ok: tx('That the domain in the address bar is exactly discord.com.'),
    bad: [tx('That the page\'s design looks nice.'), tx('Whether the page has a padlock icon.')],
    why: tx('Design and the padlock icon can be copied. Fake sites imitate the address with names like "discorcl.com".') },
  { q: tx('Someone says "let me look at your problem, share your screen" and asks you to stream your screen on Discord. What do you do?'),
    ok: tx('I don\'t share my screen with a stranger; if I need help, I use the official support channel.'),
    bad: [tx('I share it, they want to help.'), tx('I share it, but I only show the server settings.')],
    why: tx('Codes, tokens or personal data may be visible on screen. Genuine help starts with asking about the problem, not with asking for your screen.') },
  { q: tx('What is a file named "game.png.exe"?'),
    ok: tx('An executable program disguised as an image; it must not be opened.'),
    bad: [tx('An image file.'), tx('A safe game installer.')],
    why: tx('Attackers hide the final extension to make a program file look like an image. Make file extensions visible in Windows.') },
  { q: tx('You suspect a staff member\'s account was stolen. What should the first step be?'),
    ok: tx('Tell the server owner/staff immediately; the account owner should change their password and log out of all sessions.'),
    bad: [tx('Wait, maybe it\'ll pass by itself.'), tx('Tell no one before announcing it to everyone in the server.')],
    why: tx('The first minutes are decisive; quick reporting prevents major damage. That\'s what Kalkan\'s alarm is for.') },
  { q: tx('You\'re asked to install an APK from an "unknown source" on your phone. What do you do?'),
    ok: tx('I don\'t install it; I only download from the official store or the publisher\'s official site.'),
    bad: [tx('I install it, the app is free.'), tx('I install it but turn off the antivirus.')],
    why: tx('Malicious apps can steal tokens and session cookies from your phone.') },
];

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function makeSession(uid, gid) {
  const qs = shuffle(pool()).slice(0, PER_QUIZ).map((p) => ({
    q: p.q, why: p.why,
    opts: shuffle([{ t: p.ok, ok: true }, ...p.bad.map((t) => ({ t, ok: false }))]),
  }));
  return { id: crypto.randomBytes(4).toString('hex'), uid, gid, qs, idx: 0, score: 0, answered: false, at: Date.now() };
}

const LETTERS = ['A', 'B', 'C'];

function questionView(s) {
  const q = s.qs[s.idx];
  const embed = new EmbedBuilder().setColor(0x3498db)
    .setTitle(tx('🛡️ Security quiz — Question {v}/{length}', { v: s.idx + 1, length: s.qs.length }))
    .setDescription(`**${q.q}**\n\n${q.opts.map((o, n) => `**${LETTERS[n]})** ${o.t}`).join('\n\n')}`)
    .setFooter({ text: tx('You need {PASS}/{length} correct to pass', { PASS, length: s.qs.length }) });
  const row = new ActionRowBuilder().addComponents(q.opts.map((_, n) => new ButtonBuilder().setCustomId(`quiz:a:${s.id}:${n}`).setLabel(LETTERS[n]).setStyle(ButtonStyle.Primary)));
  return { embeds: [embed], components: [row] };
}

function init(ctx) {
  const { store } = ctx;
  const sessions = new Map();
  const db = (gid) => (store.data.quiz[gid] ||= {});

  ctx.every(5 * 60e3, () => {
    const now = Date.now();
    for (const [id, s] of sessions) if (now - s.at > SESSION_TTL) sessions.delete(id);
  }, 'quiz-cleanup');

  async function finish(i, s) {
    sessions.delete(s.id);
    const guild = i.guild;
    const cfg = ctx.gcfg(guild.id);
    const rec = (db(guild.id)[s.uid] ||= { attempts: 0, best: 0, passedAt: null, lastAt: 0 });
    rec.attempts += 1;
    rec.best = Math.max(rec.best, s.score);
    rec.lastAt = Date.now();
    const passed = s.score >= PASS;
    let roleNote = '';
    if (passed) {
      if (!rec.passedAt) rec.passedAt = Date.now();
      if (cfg.quiz.roleId) {
        const role = guild.roles.cache.get(cfg.quiz.roleId);
        const member = await guild.members.fetch(s.uid).catch(() => null);
        if (role && member && role.editable) {
          try { await member.roles.add(role, 'Kalkan: passed the security quiz'); roleNote = tx('\nYour role was granted: <@&{roleId}>', { roleId: role.id }); } catch { roleNote = tx('\n(The role could not be granted; let the staff know.)'); }
        } else roleNote = tx('\n(The role could not be granted; let the staff know.)');
      }
      ctx.stat(guild.id, 'quizPassed');
    }
    ctx.save();
    const embed = new EmbedBuilder().setColor(passed ? 0x2ecc71 : 0xe67e22)
      .setTitle(passed ? tx('✅ You passed the quiz!') : tx('❌ Not this time'))
      .setDescription(`Skorun: **${s.score}/${s.qs.length}**${roleNote}\n\n${passed
        ? tx('Thank you! Remember to tell staff whenever you see a suspicious file, link or DM.')
        : tx('You need {PASS} correct to pass. You can try again after {fmtDuration}; the questions change every time.', { PASS, fmtDuration: fmtDuration(COOLDOWN_MS) })}`);
    return i.update({ embeds: [embed], components: [] });
  }

  ctx.router.add(
    new SlashCommandBuilder().setName('quiz').setDescription('Security awareness quiz')
      .setContexts(InteractionContextType.Guild)
      .addSubcommand((s) => s.setName('start').setDescription('Start the quiz'))
      .addSubcommand((s) => s.setName('status').setDescription('Your quiz status'))
      .addSubcommand((s) => s.setName('list').setDescription('List of people who passed the quiz (staff)')),
    async (i) => {
      const guild = i.guild;
      const sub = i.options.getSubcommand();
      const rec = db(guild.id)[i.user.id];
      if (sub === 'status') {
        if (!rec) return respond(i, tx('ℹ️ You haven\'t taken the quiz yet. You can start with `/quiz start`.'));
        return respond(i, tx('{status} • Best score: **{best}/{per}** • Attempts: {attempts}', { status: rec.passedAt ? tx('✅ You passed the quiz') : tx('❌ You haven\'t passed yet'), best: rec.best, per: PER_QUIZ, attempts: rec.attempts }));
      }
      if (sub === 'list') {
        if (!i.memberPermissions.has(PermissionFlagsBits.ManageGuild) && !ctx.isTrusted(guild, i.user.id)) return respond(i, tx('🔒 This command is for staff.'));
        const rows = Object.entries(db(guild.id));
        const passed = rows.filter(([, r]) => r.passedAt);
        return respond(i, tx('**Passed:** {length} • **Total attempts:** {length2}\n{truncate}', { length: passed.length, length2: rows.length, truncate: truncate(passed.slice(-25).map(([id, r]) => `<@${id}> — ${r.best}/${PER_QUIZ}`).join('\n') || '-', 1700) }));
      }
      // başla
      if (rec && rec.passedAt) return respond(i, tx('✅ You already passed the quiz, no need to take it again.'));
      if (rec && Date.now() - rec.lastAt < COOLDOWN_MS) return respond(i, tx('⏳ Wait {fmtDuration} to try again.', { fmtDuration: fmtDuration(COOLDOWN_MS - (Date.now() - rec.lastAt)) }));
      for (const [id, s] of sessions) if (s.uid === i.user.id) sessions.delete(id);
      const s = makeSession(i.user.id, guild.id);
      sessions.set(s.id, s);
      return respond(i, questionView(s));
    },
  );

  ctx.router.button('quiz:', async (i) => {
    const [, act, sid, n] = i.customId.split(':');
    const s = sessions.get(sid);
    if (!s) return i.update({ content: tx('⌛ This quiz has expired. Start again with `/quiz start`.'), embeds: [], components: [] });
    if (s.uid !== i.user.id) return respond(i, tx('🔒 This quiz isn\'t yours.'));
    s.at = Date.now();
    if (act === 'n') {
      if (!s.answered) return i.deferUpdate();
      s.idx += 1;
      s.answered = false;
      if (s.idx >= s.qs.length) return finish(i, s);
      return i.update(questionView(s));
    }
    if (act === 'a') {
      if (s.answered) return i.deferUpdate();
      const q = s.qs[s.idx];
      const pick = q.opts[Number(n)];
      if (!pick) return i.deferUpdate();
      s.answered = true;
      if (pick.ok) s.score += 1;
      const right = q.opts.findIndex((o) => o.ok);
      const embed = new EmbedBuilder().setColor(pick.ok ? 0x2ecc71 : 0xe74c3c)
        .setTitle(tx('{result} — Question {n}/{total}', { result: pick.ok ? tx('✅ Correct') : tx('❌ Wrong'), n: s.idx + 1, total: s.qs.length }))
        .setDescription(`${pick.ok ? '' : tx('Correct answer: **{v})** {t}\n\n', { v: LETTERS[right], t: q.opts[right].t })}${q.why}`)
        .setFooter({ text: tx('So far: {score} correct', { score: s.score }) });
      const last = s.idx + 1 >= s.qs.length;
      const row = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`quiz:n:${s.id}`).setLabel(last ? tx('See the result') : tx('Next question')).setStyle(ButtonStyle.Success));
      return i.update({ embeds: [embed], components: [row] });
    }
    return i.deferUpdate();
  });
}

module.exports = { name: 'quiz', init, get POOL() { return pool(); }, PASS, PER_QUIZ, makeSession };
