import assert from "node:assert/strict";
import { createServer, request, type IncomingMessage } from "node:http";
import test from "node:test";
import { createGracefulShutdown, installGracefulShutdown, parseShutdownTimeout } from "../server/graceful-shutdown";

const delay = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

test("a hanging HTTP request is force-closed after the shutdown grace period", async (t) => {
  const shutdownTimeoutMs = 100;
  const logs: string[] = [];
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/plain" });
    response.write("request remains open");
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => server.closeAllConnections());

  const address = server.address();
  assert(address && typeof address !== "string");

  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const pendingRequest = request({
      host: "127.0.0.1",
      port: address.port,
      path: "/hang",
    }, resolve);
    pendingRequest.on("error", reject);
    pendingRequest.end();
  });

  let connectionClosed = false;
  const connectionClosedPromise = new Promise<void>((resolve) => {
    response.once("close", () => {
      connectionClosed = true;
      resolve();
    });
  });

  const shutdown = createGracefulShutdown({
    server,
    closeResources: async () => undefined,
    log: (message) => logs.push(message),
    timeoutMs: shutdownTimeoutMs,
  });
  let shutdownComplete = false;
  const shutdownPromise = shutdown("SIGTERM").then(() => {
    shutdownComplete = true;
  });

  await delay(30);
  assert.equal(connectionClosed, false, "connection should remain open during the grace period");
  assert.equal(shutdownComplete, false, "server shutdown should wait for the hanging request");

  await Promise.race([
    Promise.all([connectionClosedPromise, shutdownPromise]),
    delay(1_000).then(() => {
      throw new Error("forced shutdown did not complete");
    }),
  ]);

  assert.equal(connectionClosed, true);
  assert.equal(shutdownComplete, true);
  assert(logs.includes(
    `Shutdown timeout reached after ${shutdownTimeoutMs}ms, closing remaining connections`,
  ));
  assert(logs.includes("Server shutdown complete"));
});
test("queue deadline and shutdown stage logs are independent of HTTP shutdown", async () => {
  const logs: string[] = [];
  const shutdown = installGracefulShutdown({
    closeQueue: () => new Promise(() => {}),
    log: (message) => logs.push(message),
    shutdownTimeoutMs: 1_000,
    queueShutdownTimeoutMs: 20,
  });
  await assert.rejects(shutdown.shutdown("SIGTERM"), /Queue cleanup timed out after 20ms/);
  assert.equal(shutdown.signal.aborted, true);
  const stages = logs.filter((entry) => entry.startsWith("{")).map((entry) => JSON.parse(entry));
  assert.equal(stages.find(({ stage }) => stage === "http").outcome, "success");
  assert.equal(stages.find(({ stage }) => stage === "queue").outcome, "timeout");
  assert.ok(stages.every(({ durationMs }) => Number.isInteger(durationMs) && durationMs >= 0));
  assert.equal(parseShutdownTimeout(undefined, "HTTP_SHUTDOWN_TIMEOUT_MS"), 10_000);
  for (const value of ["0", "-1", "1.5", "abc", "2147483648"]) {
    assert.throws(() => parseShutdownTimeout(value, "QUEUE_SHUTDOWN_TIMEOUT_MS"), /QUEUE_SHUTDOWN_TIMEOUT_MS/);
  }
});
