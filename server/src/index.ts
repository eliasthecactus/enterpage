import { buildApp } from './app.js';
import { loadEnv } from './env.js';
import { createStorage } from './storage/index.js';

let env: ReturnType<typeof loadEnv>;
try {
  env = loadEnv();
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

const app = await buildApp(env, createStorage(env), {
  level: env.LOG_LEVEL,
  redact: ['req.headers.cookie', 'req.headers.authorization'],
});

app.log.info(
  {
    publicUrl: env.PUBLIC_URL,
    storage: env.STORAGE_DRIVER,
    sso: env.ssoEnabled,
    localAccounts: env.localAccounts.map((a) => `${a.username}${a.isAdmin ? ' (admin)' : ''}`),
  },
  'enterpage startet',
);
if (env.localAccounts.length > 0 && env.isProduction) {
  app.log.warn('ACHTUNG: Lokale Konten sind in Produktion aktiv. Nur als Notzugang verwenden und Passwörter rotieren.');
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Beende enterpage');
  await app.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: env.PORT, host: env.HOST });
