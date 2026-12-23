// The partner page in /help (Kafkaz Shop). The bot's status line is in site-status.mjs.
// PARTNER_STATUS=0 hides the page.
export function partnerConfig(env = process.env) {
  return { enabled: String(env.PARTNER_STATUS ?? '1').trim() !== '0' };
}

/* ------------------------------------------------------------------ /help page */
// A "Partner" page in /help: banner with the logo, one short text and two link buttons (English only on purpose).
// Switched off with PARTNER_STATUS=0. Links can be changed with KAFKAZ_SHOP_URL / KAFKAZ_INVITE_URL.
const okUrl = (u, fallback) => { try { const x = new URL(String(u || '')); return x.protocol === 'https:' ? x.toString() : fallback; } catch { return fallback; } };
export const PAGE_TEXT = {
  kicker: 'Partner', name: 'Kafkaz Shop', line: 'Official digital store',
  about: '**Kafkaz Shop** is the official digital store of our friends at Kafkaz, and a partner of Gigglo.\nUse the buttons below to open the store or join their community.',
  shop: 'Go to the official store', join: 'Join our community', footer: 'Partner of Gigglo',
};

let logoCache = null;
export async function page(env = process.env) {
  if (partnerConfig(env).enabled === false) return null;
  const [{ ButtonBuilder, ButtonStyle }, { readFile }, { drawPartnerCard }] = await Promise.all([import('discord.js'), import('node:fs/promises'), import('./partner-card.mjs')]);
  let png = null;
  try {
    logoCache ??= await readFile(new URL('./assets/kafkaz-shop.png', import.meta.url));
    png = await drawPartnerCard({ logo: logoCache, kicker: PAGE_TEXT.kicker, name: PAGE_TEXT.name, line: PAGE_TEXT.line });
  } catch (e) { console.error('[partner] banner failed:', e?.message || e); }
  const link = (label, url) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url);
  return {
    png, blocks: [`## 🛍️ ${PAGE_TEXT.name}\n${PAGE_TEXT.about}`],
    buttons: [link(PAGE_TEXT.shop, okUrl(env.KAFKAZ_SHOP_URL, 'https://kafkaz.online')), link(PAGE_TEXT.join, okUrl(env.KAFKAZ_INVITE_URL, 'https://discord.gg/kafkaz'))],
    footer: PAGE_TEXT.footer,
  };
}
