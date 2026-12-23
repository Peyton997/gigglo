// Starts the real bot with Discord stubbed out and prints the command list it would register (needs a PostgreSQL in DATABASE_URL).
import { Client, REST } from 'discord.js';

REST.prototype.put = async function (route, { body }) {
  console.log(`COMMANDS ${JSON.stringify(body.map((c) => ({ name: c.name, type: c.type ?? 1 })))}`);
  setTimeout(() => process.exit(0), 200);
  return body;
};
Client.prototype.login = async function () { return 'stub'; };
setTimeout(() => process.exit(1), 40_000);
await import('../../app.ts');
