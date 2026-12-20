/**
 * Creates a single-shot graceful shutdown coordinator.
 * Stops background cleanup, stops accepting new HTTP connections, lets in-flight
 * requests finish within timeoutMs, ignores duplicate signals, and never deletes
 * active repository session directories during shutdown.
 */
export function createGracefulShutdown({
  server,
  stopCleanup,
  timeoutMs = 10000,
  onExit = (code) => process.exit(code),
  logger = console,
}) {
  let shuttingDown = false;

  return async function shutdown(signal = 'SIGTERM') {
    if (shuttingDown) {
      return { ignored: true, signal };
    }
    shuttingDown = true;

    try {
      if (typeof stopCleanup === 'function') {
        stopCleanup();
      }
    } catch (err) {
      logger.warn(`[shutdown] Error stopping cleanup service: ${err?.code || 'UNKNOWN'}`);
    }

    let timer = null;
    const closeResult = await new Promise((resolve) => {
      let settled = false;
      const finish = (outcome) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(outcome);
      };

      timer = setTimeout(() => {
        logger.warn(`[shutdown] Grace period (${timeoutMs}ms) elapsed; forcing exit.`);
        finish({ timedOut: true, exitCode: 1 });
      }, timeoutMs);

      if (typeof timer.unref === 'function') {
        timer.unref();
      }

      if (!server || typeof server.close !== 'function') {
        finish({ timedOut: false, exitCode: 0 });
        return;
      }

      try {
        server.close((err) => {
          if (err) {
            logger.warn(`[shutdown] Error closing HTTP server: ${err?.code || 'UNKNOWN'}`);
            finish({ timedOut: false, exitCode: 1 });
            return;
          }
          finish({ timedOut: false, exitCode: 0 });
        });
      } catch (err) {
        logger.warn(`[shutdown] Synchronous server.close error: ${err?.code || 'UNKNOWN'}`);
        finish({ timedOut: false, exitCode: 1 });
      }
    });

    if (typeof onExit === 'function') {
      onExit(closeResult.exitCode);
    }

    return { ignored: false, signal, ...closeResult };
  };
}
