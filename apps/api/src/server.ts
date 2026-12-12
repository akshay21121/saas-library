import 'dotenv/config';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { WhatsappReminderScheduler } from './modules/whatsapp/whatsappScheduler.service.js';

const env = loadEnv();
const app = createApp(env);
const whatsappScheduler = new WhatsappReminderScheduler(env);

const server = app.listen(env.PORT, () => {
  console.log(`[LibraryPilot API] listening on port ${env.PORT} (${env.NODE_ENV})`);
  whatsappScheduler.start();
});

function shutdown(signal: string): void {
  console.log(`[LibraryPilot API] received ${signal}, shutting down gracefully`);
  whatsappScheduler.stop();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
