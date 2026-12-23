// Discord accepts at most 100 slash commands (and 15 right-click commands of each kind). One command over and it rejects the
// whole list, so no command change reaches Discord at all. New features should be subcommands; this is the safety net.
export const LIMITS = { 1: 100, 2: 15, 3: 15 };
/** Left out first when there are too many: small extras, never moderation, security or settings commands. */
export const EXPENDABLE = ['fight', 'compliment', 'riddle', 'wyr', 'ship', 'dice'];

export function capCommands(list, log = console.error) {
  const dropped = new Set();
  for (const [type, max] of Object.entries(LIMITS)) {
    const mine = list.filter((c) => (c.type ?? 1) === Number(type));
    const order = [...EXPENDABLE.map((n) => mine.find((c) => c.name === n)).filter(Boolean), ...[...mine].reverse()];
    for (let over = mine.length - max, k = 0; over > 0 && k < order.length; k++) {
      if (!dropped.has(order[k])) { dropped.add(order[k]); over--; }
    }
  }
  if (dropped.size) log(`[commands] over Discord's limit, NOT registered: ${[...dropped].map((c) => c.name).join(', ')}. Make new features subcommands.`);
  return list.filter((c) => !dropped.has(c));
}
