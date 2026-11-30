import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { installGracefulShutdown } from "./graceful-shutdown";
import {
  closeTrainingQueue,
  enqueueTrainingJob,
  getJobStatus,
  getTrainingQueueMode,
  initTrainingQueue,
  type TrainingJobData,
} from "./training-queue";

const scenario = process.argv[2];
const addedJobs: TrainingJobData[] = [];
const closeCalls: string[] = [];
let retryCleanupWorkerFailuresRemaining = 1;
let loadBullMQCalls = 0;

let releaseQueueReady: (() => void) | undefined;
let releaseWorkerReady: (() => void) | undefined;
class FakeQueue {
  async waitUntilReady() {
    if (scenario === "fallback") return new Promise(() => {});
    if (scenario === "startup-child-queue") {
      console.log("STARTUP_STAGE:queue-created");
      return new Promise<void>((resolve) => { releaseQueueReady = resolve; });
    }
  }

  async add(_name: string, data: TrainingJobData) {
    addedJobs.push(data);
  }

  async disconnect() {
    closeCalls.push("queue-disconnect");
    releaseQueueReady?.();
  }
  async close() {
    closeCalls.push("queue");
    if (scenario === "signal-child-queue-failure") {
      throw new Error("queue cleanup failed");
    }
    if (scenario === "signal-child-queue-timeout") {
      return new Promise(() => {});
    }
  }
}
class FakeWorker {
  constructor(..._args: unknown[]) {}

  async waitUntilReady() {
    if (scenario === "startup-child-worker") {
      console.log("STARTUP_STAGE:worker-created");
      return new Promise<void>((resolve) => { releaseWorkerReady = resolve; });
    }
  }

  on(..._args: unknown[]) {}

  async disconnect() {
    closeCalls.push("worker-disconnect");
    releaseWorkerReady?.();
  }

  async close() {
    closeCalls.push("worker");
    if (scenario === "signal-child-worker-failure") {
      throw new Error("worker cleanup failed");
    }
    if (scenario === "retry-cleanup" && retryCleanupWorkerFailuresRemaining-- > 0) {
      throw new Error("transient worker cleanup failure");
    }
    if (scenario === "signal-child-worker-timeout") {
      return new Promise(() => {});
    }
  }
}

const job: TrainingJobData = {
  jobId: `queue-test-${scenario}`,
  baseModel: "test-model",
  outputName: "test-output",
  trainingMethod: "lora",
  modelType: "classification",
  epochs: 1,
  batchSize: 1,
  learningRate: 0.001,
  loraRank: 4,
  loraAlpha: 8,
};

async function main() {
  assert.ok(
    scenario === "fallback"
      || scenario === "bullmq"
      || scenario === "signals"
      || scenario === "signal-child"
      || scenario === "signal-child-worker-failure"
      || scenario === "signal-child-queue-failure"
      || scenario === "signal-child-worker-timeout"
      || scenario === "signal-child-queue-timeout"
      || scenario === "retry-cleanup"
      || scenario === "startup-signals"
      || scenario === "redis-startup-signals"
      || scenario?.startsWith("startup-child-"),
    "unknown test scenario",
  );

  if (scenario === "signals") {
    await runSignalScenario("SIGTERM");
    await runSignalScenario("SIGINT");
    await runSignalScenario("SIGTERM", "worker");
    await runSignalScenario("SIGINT", "queue");
    await runSignalScenario("SIGTERM", "worker-timeout");
    await runSignalScenario("SIGINT", "queue-timeout");
    console.log("signal scenarios passed");
    return;
  }

  if (scenario === "redis-startup-signals") {
    const redisUrl = process.env.TRAINING_QUEUE_TEST_REDIS_URL;
    assert.ok(redisUrl, "Use a dedicated Redis instance via TRAINING_QUEUE_TEST_REDIS_URL");
    const { Queue } = await import("bullmq");
    const url = new URL(redisUrl);
    const observer = new Queue("startup-observer", { connection: { host: url.hostname, port: Number(url.port || 6379) } });
    try {
      const client = await observer.waitUntilReady();
      const clientCount = async () => String(await client.client("LIST")).trim().split("\n").length;
      const before = await clientCount();
      for (let run = 0; run < 3; run++) {
        for (const stage of ["queue", "worker"] as const) {
          await runStartupSignalScenario(stage, true);
          assert.equal(await clientCount(), before, `Redis connection leaked at ${stage}`);
        }
      }
    } finally {
      await observer.close();
    }
    console.log("real Redis startup signal scenarios passed");
    return;
  }

  if (scenario === "startup-signals") {
    for (const stage of ["queue", "worker", "routes"] as const) {
      await runStartupSignalScenario(stage);
    }
    console.log("startup signal scenarios passed");
    return;
  }

  if (scenario?.startsWith("startup-child-")) {
    await runStartupSignalChild();
    return;
  }

  if (scenario?.startsWith("signal-child")) {
    await runSignalChild();
    return;
  }

  await closeTrainingQueue();
  assert.equal(getTrainingQueueMode(), "uninitialized");

  const startedAt = Date.now();
  await initTrainingQueue({
    redisUrl: "redis://unavailable-for-test:6379",
    readyTimeoutMs: 50,
    loadBullMQ: async () => {
      loadBullMQCalls++;
      return ({ Queue: FakeQueue, Worker: FakeWorker }) as never;
    },
  });
  const elapsedMs = Date.now() - startedAt;

  if (scenario === "retry-cleanup") {
    assert.equal(getTrainingQueueMode(), "bullmq");
    await assert.rejects(closeTrainingQueue(), /Training queue cleanup failed/);
    assert.deepEqual(closeCalls, ["worker", "queue"]);
    assert.equal(getTrainingQueueMode(), "uninitialized");

    await assert.rejects(
      initTrainingQueue({
        redisUrl: "redis://available-for-test:6379",
        loadBullMQ: async () => {
          loadBullMQCalls++;
          return ({ Queue: FakeQueue, Worker: FakeWorker }) as never;
        },
      }),
      /cleanup is incomplete/,
    );
    assert.equal(loadBullMQCalls, 1, "reinitialization created new resources before cleanup retry");
    assert.deepEqual(closeCalls, ["worker", "queue"]);

    await Promise.all([closeTrainingQueue(), closeTrainingQueue()]);
    assert.deepEqual(closeCalls, ["worker", "queue", "worker"]);
  } else if (scenario === "fallback") {
    assert.ok(elapsedMs < 500, `fallback initialization took ${elapsedMs}ms`);
    assert.equal(getTrainingQueueMode(), "memory");
    assert.equal(await enqueueTrainingJob(job), job.jobId);
    assert.equal(getJobStatus(job.jobId)?.status, "queued");
    await Promise.all([closeTrainingQueue(), closeTrainingQueue()]);
    assert.deepEqual(closeCalls, ["queue-disconnect"]);
  } else {
    assert.equal(getTrainingQueueMode(), "bullmq");
    assert.equal(await enqueueTrainingJob(job), job.jobId);
    assert.deepEqual(addedJobs, [job]);
    await Promise.all([closeTrainingQueue(), closeTrainingQueue()]);
    assert.deepEqual(closeCalls, ["worker", "queue"]);
  }

  await closeTrainingQueue();
  assert.equal(getTrainingQueueMode(), "uninitialized");

  console.log(`${scenario} scenario passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

async function runSignalChild() {
  await initTrainingQueue({
    redisUrl: "redis://available-for-test:6379",
    loadBullMQ: async () => ({ Queue: FakeQueue, Worker: FakeWorker }) as never,
  });

  const server = createServer((_request, response) => response.end("ok"));
  installGracefulShutdown({
    server,
    closeQueue: async () => {
      try {
        await closeTrainingQueue();
      } finally {
        console.log(`CLOSE_CALLS:${closeCalls.join(",")}`);
      }
    },
    log: console.log,
    shutdownTimeoutMs: scenario?.endsWith("-timeout") ? 100 : 10_000,
  });

  server.listen(0, "127.0.0.1", () => {
    console.log("SERVER_READY");
  });
}

async function runStartupSignalChild() {
  const gracefulShutdown = installGracefulShutdown({
    closeQueue: async () => {
      await closeTrainingQueue();
      console.log(`CLOSE_CALLS:${closeCalls.join(",")}`);
    },
    log: console.log,
    shutdownTimeoutMs: 500,
  });

  const stage = scenario?.replace("startup-child-", "");
  const redisUrl = process.env.TRAINING_QUEUE_REAL_SIGNAL_CHILD === "1"
    ? process.env.TRAINING_QUEUE_TEST_REDIS_URL
    : undefined;
  await initTrainingQueue({
    redisUrl: redisUrl ?? "redis://available-for-test:6379",
    readyTimeoutMs: redisUrl ? 5_000 : 1_000,
    loadBullMQ: redisUrl ? async () => {
      const bullmq = await import("bullmq");
      const hold = async (name: string) => {
        if (stage !== name) return;
        console.log(`STARTUP_STAGE:${name}-created`);
        await new Promise(() => {});
      };
      class Queue extends bullmq.Queue {
        override async waitUntilReady() {
          const client = await super.waitUntilReady();
          await hold("queue");
          return client;
        }
        override async close() {
          await super.close();
          closeCalls.push("queue");
        }
      }
      class Worker extends bullmq.Worker {
        override async waitUntilReady() {
          const client = await super.waitUntilReady();
          await hold("worker");
          return client;
        }
        override async close(force?: boolean) {
          await super.close(force);
          closeCalls.push("worker");
        }
      }
      return { ...bullmq, Queue, Worker } as typeof bullmq;
    } : async () => ({ Queue: FakeQueue, Worker: FakeWorker }) as never,
  });

  if (stage === "routes") {
    console.log("STARTUP_STAGE:routes");
    await new Promise(() => {
      setInterval(() => {}, 1_000);
    });
  }

  const server = createServer();
  gracefulShutdown.attachServer(server);
}
async function runSignalScenario(
  signal: "SIGTERM" | "SIGINT",
  failure?: "worker" | "queue" | "worker-timeout" | "queue-timeout",
) {
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(import.meta.url),
      failure
        ? failure.endsWith("-timeout")
          ? `signal-child-${failure}`
          : `signal-child-${failure}-failure`
        : "signal-child",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  let stdout = "";
  let stderr = "";
  let shutdownSignalScheduled = false;
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
    if (!shutdownSignalScheduled && stdout.includes("SERVER_READY")) {
      shutdownSignalScheduled = true;
      setTimeout(() => child.kill(signal), 25);
    }
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (resolve, reject) => {
      const timeout = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error(`${signal} shutdown timed out\nstdout:\n${stdout}\nstderr:\n${stderr}`));
      }, 5_000);
      child.once("error", reject);
      child.once("exit", (code, exitSignal) => {
        clearTimeout(timeout);
        resolve({ code, signal: exitSignal });
      });
    },
  );

  assert.deepEqual(
    exit,
    { code: failure ? 1 : 0, signal: null },
    `${signal} exited with the wrong cleanup status\nstdout:\n${stdout}\nstderr:\n${stderr}`,
  );
  assert.match(stdout, new RegExp(`${signal} received, shutting down`));
  if (!failure?.endsWith("-timeout")) {
    assert.match(stdout, /CLOSE_CALLS:worker,queue/);
  }
  if (failure?.endsWith("-timeout")) {
    assert.match(stdout, /Server shutdown failed: ShutdownTimeoutError: Queue cleanup timed out after 100ms/);
    assert.doesNotMatch(stdout, /Server shutdown complete/);
  } else if (failure) {
    assert.match(stdout, /Server shutdown failed: TrainingQueueCleanupError: Training queue cleanup failed/);
    assert.doesNotMatch(stdout, /Server shutdown complete/);
    assert.match(stderr, new RegExp(`${failure} cleanup failed`));
  } else {
    assert.match(stdout, /Server shutdown complete/);
  }
}

async function runStartupSignalScenario(stage: "queue" | "worker" | "routes", realRedis = false) {
  const child = spawn(
    process.execPath,
    ["--import", "tsx", fileURLToPath(import.meta.url), `startup-child-${stage}`],
    { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TRAINING_QUEUE_REAL_SIGNAL_CHILD: realRedis ? "1" : "0" } },
  );
  let stdout = "";
  let stderr = "";
  let signalSent = false;
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
    if (!signalSent && stdout.includes(`STARTUP_STAGE:${stage === "queue" ? "queue-created" : stage === "worker" ? "worker-created" : "routes"}`)) {
      signalSent = true;
      child.kill("SIGTERM");
    }
  });
  child.stderr.on("data", (chunk) => { stderr += chunk; });

  const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`startup ${stage} shutdown timed out\nstdout:\n${stdout}\nstderr:\n${stderr}`));
    }, 3_000);
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      resolve({ code, signal });
    });
  });

  assert.deepEqual(exit, { code: 0, signal: null }, stdout + stderr);
  assert.match(stdout, /SIGTERM received, shutting down/);
  assert.match(stdout, /Server shutdown complete/);
  if (stage === "queue") assert.match(stdout, /CLOSE_CALLS:queue/);
  if (stage === "worker") assert.match(stdout, /CLOSE_CALLS:worker,queue/);
}
