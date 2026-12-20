import { createApp } from './app.js';
import { env } from './config/env.js';
import {
  startSessionCleanupService,
  stopSessionCleanupService,
} from './services/sessionCleanupService.js';
import { createGracefulShutdown } from './utils/gracefulShutdown.js';

const app = createApp();

const server = app.listen(env.port, () => {
  startSessionCleanupService();
  console.log(`RepoMind AI backend listening on http://localhost:${env.port}`);
});

const shutdown = createGracefulShutdown({
  server,
  stopCleanup: stopSessionCleanupService,
  timeoutMs: env.shutdownTimeoutMs,
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  shutdown('SIGINT');
});
