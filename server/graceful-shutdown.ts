import type { Server } from "node:http";

interface GracefulShutdownOptions {
  server: Server;
  closeResources: () => Promise<unknown>;
  log: (message: string) => void;
  timeoutMs?: number;
}

interface InstallGracefulShutdownOptions {
  server?: Server;
  closeQueue: () => Promise<void>;
  log: (message: string) => void;
  shutdownTimeoutMs?: number;
  queueShutdownTimeoutMs?: number;
  closeBackground?: () => Promise<void>;
}

class ShutdownTimeoutError extends Error {
  constructor(resource: string, timeoutMs: number) {
    super(`${resource} cleanup timed out after ${timeoutMs}ms`);
    this.name = "ShutdownTimeoutError";
  }
}

export function createGracefulShutdown({
  server,
  closeResources,
  log,
  timeoutMs = 10_000,
}: GracefulShutdownOptions) {
  let shutdownPromise: Promise<void> | null = null;

  return (signal: ShutdownSignal): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;

    log(`${signal} received, shutting down`);
    const closeHttpServer = new Promise<void>((resolve) => {
      const forceCloseTimer = setTimeout(() => {
        log(`Shutdown timeout reached after ${timeoutMs}ms, closing remaining connections`);
        server.closeAllConnections();
      }, timeoutMs);
      forceCloseTimer.unref();

      server.close(() => {
        clearTimeout(forceCloseTimer);
        resolve();
      });
    });

    shutdownPromise = Promise.all([
      closeHttpServer,
      closeResources(),
    ]).then(() => {
      log("Server shutdown complete");
    });

    return shutdownPromise;
  };
}

export function installGracefulShutdown({
  server: initialServer,
  closeQueue,
  log,
  shutdownTimeoutMs = 10_000,
  queueShutdownTimeoutMs = shutdownTimeoutMs,
  closeBackground = async () => {},
}: InstallGracefulShutdownOptions) {
  let server = initialServer;
  let shutdownPromise: Promise<void> | null = null;
  const lifecycle = new AbortController();

  const shutdown = (signal: ShutdownSignal): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    log(`${signal} received, shutting down`);
    lifecycle.abort();

    const closeHttpServer = async () => {
      if (!server) return;
      const httpServer = server;
      await new Promise<void>((resolve, reject) => {
        let forced = false;
        const timer = setTimeout(() => {
          forced = true;
          httpServer.closeAllConnections();
          reject(new ShutdownTimeoutError("HTTP", shutdownTimeoutMs));
        }, shutdownTimeoutMs);
        timer.unref();
        httpServer.close((error) => {
          clearTimeout(timer);
          if (forced) return;
          if (error && (error as NodeJS.ErrnoException).code !== "ERR_SERVER_NOT_RUNNING") reject(error);
          else resolve();
        });
      });
    };

    shutdownPromise = Promise.allSettled([
      logShutdownStage("http", closeHttpServer, log),
      logShutdownStage("queue", () => rejectAfterTimeout(
        Promise.resolve().then(closeQueue), queueShutdownTimeoutMs, "Queue",
      ), log),
      logShutdownStage("background", () => rejectAfterTimeout(
        Promise.resolve().then(closeBackground), 10_000, "Background",
      ), log),
    ]).then((results) => {
      const failure = results.find((result) => result.status === "rejected");
      if (failure?.status === "rejected") throw failure.reason;
      log("Server shutdown complete");
    });

    return shutdownPromise;
  };

  process.once("SIGTERM", () => {
    void exitAfterShutdown("SIGTERM");
  });
  process.once("SIGINT", () => {
    void exitAfterShutdown("SIGINT");
  });

  async function exitAfterShutdown(signal: NodeJS.Signals) {
    try {
      await shutdown(signal);
      process.exit(0);
    } catch (error) {
      const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      log(`Server shutdown failed: ${message}`);
      process.exit(1);
    }
  }

  return {
    signal: lifecycle.signal,
    attachServer(httpServer: Server) {
      server = httpServer;
    },
    shutdown,
  };
}

export function parseShutdownTimeout(value: string | undefined, variable: string, fallback = 10_000) {
  if (value === undefined) return fallback;
  const timeout = Number(value);
  if (!/^\d+$/.test(value) || !Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) {
    throw new Error(`${variable} must be an integer between 1 and 2147483647 milliseconds`);
  }
  return timeout;
}

async function logShutdownStage(
  stage: string,
  close: () => Promise<void>,
  log: (message: string) => void,
) {
  const start = performance.now();
  let outcome = "success";
  try {
    await close();
  } catch (error) {
    outcome = error instanceof ShutdownTimeoutError ? "timeout" : "error";
    if (stage === "http" && outcome === "timeout") return;
    throw error;
  } finally {
    log(JSON.stringify({ event: "shutdown_stage", stage, outcome, durationMs: Math.round(performance.now() - start) }));
  }
}

type ShutdownSignal = NodeJS.Signals;

function rejectAfterTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  resource: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new ShutdownTimeoutError(resource, timeoutMs));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
