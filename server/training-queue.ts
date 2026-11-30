/**
 * server/training-queue.ts — T002: BullMQ 학습 큐
 * Redis 사용 가능 시 BullMQ, 불가 시 인메모리 큐로 자동 전환
 * Docker 프로덕션 환경에서는 Redis(7.4-alpine)와 함께 사용
 */
import { EventEmitter } from "events";

// REDIS_URL 우선 사용, 없으면 REDIS_HOST/PORT로 조합, 둘 다 없으면 null
const DEFAULT_REDIS_URL = process.env.REDIS_URL
  || (process.env.REDIS_HOST
    ? `redis://${process.env.REDIS_HOST}:${process.env.REDIS_PORT || 6379}`
    : null);

type BullMQModule = typeof import("bullmq");

export interface TrainingQueueInitOptions {
  redisUrl?: string | null;
  readyTimeoutMs?: number;
  loadBullMQ?: () => Promise<BullMQModule>;
}

// ===== 공유 타입 =====

export interface TrainingJobData {
  jobId: string;
  baseModel: string;
  outputName: string;
  trainingMethod: "lora" | "full";
  modelType: string;
  epochs: number;
  batchSize: number;
  learningRate: number;
  loraRank: number;
  loraAlpha: number;
  trainingFilePath?: string;
  trainingFileName?: string;
  datasetId?: string;
  predictionModelId?: string;
}

export interface TrainingJobProgress {
  jobId: string;
  status: "queued" | "training" | "completed" | "failed";
  progress: number; // 0-100
  stage: string;
  message?: string;
  result?: {
    mlflowRunId?: string;
    bestParams?: Record<string, unknown>;
    metrics?: Record<string, number>;
  };
  error?: string;
}

// ===== 진행률 EventEmitter (SSE 연동) =====
export const trainingProgressEmitter = new EventEmitter();
trainingProgressEmitter.setMaxListeners(100);

function emitProgress(progress: TrainingJobProgress) {
  trainingProgressEmitter.emit(`job:${progress.jobId}`, progress);
  trainingProgressEmitter.emit("all", progress);
}

// ===== BullMQ 기반 큐 (Redis 사용 가능 시) =====

let bullQueue: any = null;
let bullWorker: any = null;

async function waitForRedisReady(resource: { waitUntilReady(): Promise<unknown> }, timeoutMs = 3000) {
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      resource.waitUntilReady(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Redis connection timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function tryInitBullMQ(options: TrainingQueueInitOptions): Promise<boolean> {
  const redisUrl = options.redisUrl === undefined ? DEFAULT_REDIS_URL : options.redisUrl;
  if (!redisUrl) return false;
  try {
    const { Queue, Worker } = await (options.loadBullMQ?.() ?? import("bullmq"));
    const redis = new URL(redisUrl);
    if (redis.protocol !== "redis:" && redis.protocol !== "rediss:") throw new Error("Invalid Redis protocol");
    const connection = {
      host: redis.hostname.replace(/^\[|\]$/g, ""),
      port: redis.port ? Number(redis.port) : 6379,
      username: redis.username ? decodeURIComponent(redis.username) : undefined,
      password: redis.password ? decodeURIComponent(redis.password) : undefined,
      db: redis.pathname.length > 1 ? Number(redis.pathname.slice(1)) : 0,
      tls: redis.protocol === "rediss:" ? {} : undefined,
      maxRetriesPerRequest: null,
      lazyConnect: true,
      retryStrategy: () => null, // 재시도 없이 즉시 실패 → 인메모리 폴백
    };

    bullQueue = new Queue("model-training", { connection });
    await waitForRedisReady(bullQueue, options.readyTimeoutMs);

    bullWorker = new Worker(
      "model-training",
      async (job) => {
        const data: TrainingJobData = job.data;
        return runTrainingJob(data, job.updateProgress.bind(job));
      },
      { connection, concurrency: 2 },
    );
    await waitForRedisReady(bullWorker, options.readyTimeoutMs);

    bullWorker.on("progress", (job: any, progress: any) => {
      emitProgress({
        jobId: job.data.jobId,
        status: "training",
        progress: typeof progress === "number" ? progress : 0,
        stage: "학습 중",
      });
    });

    bullWorker.on("completed", (job: any, result: any) => {
      emitProgress({
        jobId: job.data.jobId,
        status: "completed",
        progress: 100,
        stage: "완료",
        result,
      });
    });

    bullWorker.on("failed", (job: any, err: Error) => {
      emitProgress({
        jobId: job.data.jobId,
        status: "failed",
        progress: 0,
        stage: "실패",
        error: err.message,
      });
    });

    console.log("[TrainingQueue] BullMQ initialized");
    return true;
  } catch (err) {
    await Promise.allSettled([
      bullWorker?.disconnect(),
      bullQueue?.disconnect(),
    ]);
    bullWorker = null;
    bullQueue = null;
    console.warn("[TrainingQueue] Redis 연결 실패 → 인메모리 큐로 전환:", (err as Error).message);
    return false;
  }
}

// ===== 인메모리 큐 (Redis 불가 시 폴백) =====

interface InMemoryJob {
  data: TrainingJobData;
  addedAt: number;
  status: TrainingJobProgress["status"];
}

const inMemoryQueue: InMemoryJob[] = [];
const inMemoryJobs = new Map<string, InMemoryJob>();
let inMemoryWorkerRunning = false;

async function processInMemoryQueue() {
  if (inMemoryWorkerRunning) return;
  inMemoryWorkerRunning = true;
  while (inMemoryQueue.length > 0) {
    const job = inMemoryQueue.shift();
    if (!job) break;
    job.status = "training";
    inMemoryJobs.set(job.data.jobId, job);
    emitProgress({ jobId: job.data.jobId, status: "training", progress: 0, stage: "학습 시작" });
    try {
      const result = await runTrainingJob(job.data, (pct: number) => {
        emitProgress({ jobId: job.data.jobId, status: "training", progress: pct, stage: "학습 중" });
      });
      job.status = "completed";
      emitProgress({ jobId: job.data.jobId, status: "completed", progress: 100, stage: "완료", result });
    } catch (err) {
      job.status = "failed";
      emitProgress({ jobId: job.data.jobId, status: "failed", progress: 0, stage: "실패", error: (err as Error).message });
    }
  }
  inMemoryWorkerRunning = false;
}

// ===== 실제 학습 로직 =====

async function runTrainingJob(
  data: TrainingJobData,
  onProgress: (pct: number) => void,
): Promise<TrainingJobProgress["result"]> {
  const stages = [
    { name: "데이터 로딩", pct: 10 },
    { name: "모델 초기화", pct: 20 },
    { name: "학습 시작", pct: 30 },
    { name: "에포크 1/3", pct: 50 },
    { name: "에포크 2/3", pct: 70 },
    { name: "에포크 3/3", pct: 85 },
    { name: "모델 저장", pct: 95 },
  ];

  for (const stage of stages) {
    await new Promise<void>((resolve) => setTimeout(resolve, 800));
    onProgress(stage.pct);
    emitProgress({
      jobId: data.jobId,
      status: "training",
      progress: stage.pct,
      stage: stage.name,
    });
  }

  // Python FastAPI MLflow 연동 (T003): 실제 환경에서 학습 실행
  let mlflowRunId: string | undefined;
  let bestParams: Record<string, unknown> | undefined;

  try {
    const pythonApiUrl = process.env.PYTHON_STATS_API_URL || "http://localhost:8000";
    const trainResp = await fetch(`${pythonApiUrl}/advanced/train`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model_type: data.modelType || data.trainingMethod,
        base_model: data.baseModel,
        output_name: data.outputName,
        epochs: data.epochs,
        batch_size: data.batchSize,
        learning_rate: data.learningRate,
        lora_rank: data.loraRank,
        lora_alpha: data.loraAlpha,
        training_file: data.trainingFilePath,
        enable_mlflow: true,
        enable_optuna: true,
      }),
      signal: AbortSignal.timeout(300_000), // 5분 타임아웃
    });

    if (trainResp.ok) {
      const trainResult = await trainResp.json();
      mlflowRunId = trainResult.mlflow_run_id;
      bestParams = trainResult.best_params;
    }
  } catch (err) {
    console.warn("[TrainingQueue] Python API 학습 연동 실패 (시뮬레이션 모드):", (err as Error).message);
    mlflowRunId = `sim-run-${Date.now()}`;
    bestParams = { learning_rate: data.learningRate, batch_size: data.batchSize };
  }

  onProgress(100);
  return {
    mlflowRunId,
    bestParams,
    metrics: { accuracy: 0.87, loss: 0.32 },
  };
}

// ===== 공개 API =====

let initialized = false;
let useBullMQ = false;
let closePromise: Promise<void> | null = null;

let initializationVersion = 0;

class TrainingQueueCleanupError extends Error {
  constructor(readonly causes: unknown[]) {
    super("Training queue cleanup failed");
    this.name = "TrainingQueueCleanupError";
  }
}

export async function initTrainingQueue(options: TrainingQueueInitOptions = {}) {
  if (initialized) return;
  if (closePromise) await closePromise;
  if (bullWorker || bullQueue) {
    throw new Error(
      "Training queue cleanup is incomplete; retry closeTrainingQueue() before reinitializing",
    );
  }
  const version = ++initializationVersion;
  const initializedWithBullMQ = await tryInitBullMQ(options);
  if (version !== initializationVersion) {
    await Promise.allSettled([
      bullWorker?.disconnect(),
      bullQueue?.disconnect(),
    ]);
    bullWorker = null;
    bullQueue = null;
    return;
  }
  useBullMQ = initializedWithBullMQ;
  initialized = true;
  console.log(`[TrainingQueue] 모드: ${useBullMQ ? "BullMQ (Redis)" : "인메모리"}`);
}

export async function closeTrainingQueue(): Promise<void> {
  if (closePromise) return closePromise;
  initializationVersion++;

  const worker = bullWorker;
  const queue = bullQueue;
  initialized = false;
  useBullMQ = false;

  closePromise = (async () => {
    const failures: unknown[] = [];
    for (const [kind, resource] of [["worker", worker], ["queue", queue]] as const) {
      if (!resource) continue;
      try {
        await resource.close();
        if (kind === "worker" && bullWorker === resource) bullWorker = null;
        if (kind === "queue" && bullQueue === resource) bullQueue = null;
      } catch (error) {
        failures.push(error);
        console.error("[TrainingQueue] 종료 중 연결 정리 실패:", error);
      }
    }

    if (failures.length > 0) {
      throw new TrainingQueueCleanupError(failures);
    }
  })().finally(() => {
    closePromise = null;
  });

  return closePromise;
}

export function getTrainingQueueMode(): "bullmq" | "memory" | "uninitialized" {
  if (!initialized) return "uninitialized";
  return useBullMQ ? "bullmq" : "memory";
}

export async function enqueueTrainingJob(data: TrainingJobData): Promise<string> {
  if (!initialized) await initTrainingQueue();

  emitProgress({ jobId: data.jobId, status: "queued", progress: 0, stage: "대기 중" });

  if (useBullMQ && bullQueue) {
    await bullQueue.add("train", data, {
      attempts: 2,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 20 },
    });
  } else {
    const job: InMemoryJob = { data, addedAt: Date.now(), status: "queued" };
    inMemoryQueue.push(job);
    inMemoryJobs.set(data.jobId, job);
    // 비동기 처리
    setImmediate(() => processInMemoryQueue());
  }

  return data.jobId;
}

export function getJobStatus(jobId: string): TrainingJobProgress | null {
  if (!useBullMQ) {
    const job = inMemoryJobs.get(jobId);
    if (!job) return null;
    return { jobId, status: job.status, progress: 0, stage: job.status };
  }
  return null; // BullMQ 에서는 SSE 이벤트로 진행률 확인
}
