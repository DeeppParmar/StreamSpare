import { app } from './app.js';
import { env } from './config/env.js';
import { ensureDbInitialized } from './db/pool.js';

async function start() {
  await ensureDbInitialized();
  app.listen(env.port, () => {
    console.log(`StreamSphere API listening on http://localhost:${env.port}`);
  });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
