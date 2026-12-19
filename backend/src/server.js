import { createApp } from './app.js';
import { env } from './config/env.js';
import {
  startSessionCleanupService,
  stopSessionCleanupService,
} from './services/sessionCleanupService.js';

const app = createApp();

const server = app.listen(env.port, () => {
  startSessionCleanupService();
  console.log(`RepoMind AI backend listening on http://localhost:${env.port}`);
});

function handleShutdown() {
  stopSessionCleanupService();
  server.close(() => {
    process.exit(0);
  });
}

process.once('SIGTERM', handleShutdown);
process.once('SIGINT', handleShutdown);
