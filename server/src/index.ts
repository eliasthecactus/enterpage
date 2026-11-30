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
    dataDir: env.DATA_DIR,
    admin: env.admin ? env.admin.username : 'deaktiviert',
    adminIps: env.envAllowedRanges ?? 'im Adminbereich festgelegt',
    trustProxy: env.TRUST_PROXY,
  },
  'enterpage startet',
);
if (!env.admin) app.log.warn('Kein Admin-Konto gesetzt (ADMIN_USERNAME/ADMIN_PASSWORD): Adminbereich ist deaktiviert.');

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'Beende enterpage');
  await app.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

await app.listen({ port: env.PORT, host: env.HOST });
