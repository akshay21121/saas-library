import 'dotenv/config';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { EmailService } from './modules/email/email.service.js';
import { NotificationSchedulerService } from './modules/notifications/notificationCenter.service.js';
import { WhatsappBroadcastScheduler } from './modules/broadcast/broadcastScheduler.service.js';
import { WhatsappReminderScheduler } from './modules/whatsapp/whatsappScheduler.service.js';

const env = loadEnv();
const app = createApp(env);
const emailService = new EmailService(env);
const whatsappScheduler = new WhatsappReminderScheduler(env);
const broadcastScheduler = new WhatsappBroadcastScheduler(env);
const notificationScheduler = new NotificationSchedulerService(env, emailService);

const server = app.listen(env.PORT, () => {
  console.log(`[LibraryPilot API] listening on port ${env.PORT} (${env.NODE_ENV})`);
  whatsappScheduler.start();
  broadcastScheduler.start();
  notificationScheduler.start();
});

function shutdown(signal: string): void {
  console.log(`[LibraryPilot API] received ${signal}, shutting down gracefully`);
  whatsappScheduler.stop();
  broadcastScheduler.stop();
  notificationScheduler.stop();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
