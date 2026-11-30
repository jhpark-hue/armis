import { createServer as createHttpsServer, type Server as HttpsServer } from "node:https";
import { readFileSync } from "node:fs";
import express, { type Request, Response, NextFunction } from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { pool as sessionPool } from "./db";
import { registerRoutes } from "./routes";
import { closeTrainingQueue, initTrainingQueue } from "./training-queue";
import { installGracefulShutdown, parseShutdownTimeout } from "./graceful-shutdown";
import { setupVite, serveStatic, log } from "./vite";
import { seedDefaultModels, indexKnowledgeDocuments, seedPlatformModules } from "./seed";
import { detectProvider, getCurrentProvider } from "./ai-client";
import { spawn, ChildProcess } from "child_process";
import path from "path";
import { once } from "node:events";
import { Registry, Histogram, Counter, collectDefaultMetrics } from 'prom-client';

import { setPythonStatsApiAvailable, isPythonStatsApiAvailable } from "./python-stats-state";

let pythonStatsProcess: ChildProcess | null = null;

// Docker 환경 감지: PYTHON_STATS_URL이 외부 호스트를 가리키면 Docker 환경
const PYTHON_STATS_URL = process.env.PYTHON_STATS_URL || 'http://localhost:8000';
const isDockerEnvironment = PYTHON_STATS_URL.includes('python-stats') || process.env.DOCKER_ENV === 'true';

async function checkExternalPythonStatsAPI(): Promise<boolean> {
  try {
    const response = await fetch(`${PYTHON_STATS_URL}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(5000)
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForExternalPythonStats(maxRetries: number = 30, interval: number = 2000): Promise<boolean> {
  log(`[Python Stats API] Waiting for external service at ${PYTHON_STATS_URL}...`);
  
  for (let i = 0; i < maxRetries; i++) {
    const available = await checkExternalPythonStatsAPI();
    if (available) {
      setPythonStatsApiAvailable(true);
      log('[Python Stats API] ✅ External service connected');
      return true;
    }
    await new Promise(resolve => setTimeout(resolve, interval));
  }
  
  log('[Python Stats API] ⚠️ External service not available after retries');
  return false;
}

function startPythonStatsAPI() {
  // Docker 환경에서는 외부 서비스 사용
  if (isDockerEnvironment) {
    log(`[Python Stats API] Docker mode detected, using external service: ${PYTHON_STATS_URL}`);
    waitForExternalPythonStats().catch(err => {
      log(`[Python Stats API] Error waiting for external service: ${err.message}`);
    });
    return;
  }
  
  // 로컬 환경에서만 Python 프로세스 시작
  const projectRoot = process.cwd();
  const pythonStatsApiPath = path.join(projectRoot, 'server', 'python-stats-api');
  
  // Use system Python with PYTHONPATH pointing to site-packages
  const pythonPackages = path.join(projectRoot, '.pythonlibs', 'lib', 'python3.12', 'site-packages');
  
  // Run uvicorn directly with main.py path
  pythonStatsProcess = spawn('python3', [
    '-c',
    `import sys; sys.path.insert(0, '${pythonPackages}'); sys.path.insert(0, '${pythonStatsApiPath}'); import uvicorn; from main import app; uvicorn.run(app, host='0.0.0.0', port=8000)`
  ], {
    cwd: projectRoot,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== "win32",
    env: { ...process.env }
  });
  
  pythonStatsProcess.stdout?.on('data', (data) => {
    const message = data.toString().trim();
    if (message) {
      log(`[Python Stats API] ${message}`);
      // Check if uvicorn started successfully
      if (message.includes('Uvicorn running') || message.includes('Application startup complete')) {
        setPythonStatsApiAvailable(true);
        log('[Python Stats API] ✅ Successfully started');
      }
    }
  });
  
  pythonStatsProcess.stderr?.on('data', (data) => {
    const message = data.toString().trim();
    if (message && !message.includes('[Warning]')) {
      log(`[Python Stats API] ${message}`);
      if (message.includes('Uvicorn running') || message.includes('Application startup complete')) {
        setPythonStatsApiAvailable(true);
        log('[Python Stats API] ✅ Successfully started');
      }
    }
  });
  
  pythonStatsProcess.on('error', (error) => {
    log(`[Python Stats API] Failed to start: ${error.message}`);
    setPythonStatsApiAvailable(false);
  });
  
  pythonStatsProcess.on('exit', (code) => {
    log(`[Python Stats API] Process exited with code ${code}`);
    pythonStatsProcess = null;
    setPythonStatsApiAvailable(false);
  });
  
  log('[Python Stats API] Starting on port 8000...');

  setTimeout(async () => {
    const { isPythonStatsApiAvailable: checkAvailable } = await import('./python-stats-state');
    if (!checkAvailable()) {
      log('[Python Stats API] Checking via health endpoint fallback...');
      for (let i = 0; i < 10; i++) {
        try {
          const resp = await fetch('http://localhost:8000/health', { signal: AbortSignal.timeout(3000) });
          if (resp.ok) {
            setPythonStatsApiAvailable(true);
            log('[Python Stats API] ✅ Health check fallback: available');
            return;
          }
        } catch {}
        await new Promise(r => setTimeout(r, 2000));
      }
      log('[Python Stats API] ⚠️ Health check fallback: still unavailable');
    }
  }, 10000);
}

async function stopPythonStatsAPI() {
  const child = pythonStatsProcess;
  if (!child?.pid) return;
  const pid = child.pid;
  const exited = once(child, "exit").catch(() => {});
  function signalChild(signal: NodeJS.Signals) {
    try {
      if (process.platform === "win32") child?.kill(signal);
      else process.kill(-pid, signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  }
  signalChild("SIGTERM");
  const forceKill = setTimeout(() => signalChild("SIGKILL"), 2_000);
  try {
    await exited;
  } finally {
    clearTimeout(forceKill);
    // A child of the Python process may outlive its parent on Unix.
    if (process.platform !== "win32") signalChild("SIGKILL");
  }
}

// PDF 라이브러리(pdfjs-dist)에서 발생하는 비동기 오류 처리
// 손상된 PDF의 XRef 테이블 등에서 지연된 Promise rejection이 발생할 수 있음
process.on('unhandledRejection', (reason: any, promise) => {
  // PDF 관련 오류는 로그만 남기고 프로세스 중단하지 않음
  const errorMessage = reason?.message || String(reason);
  if (errorMessage.includes('FormatError') || 
      errorMessage.includes('XRef') || 
      errorMessage.includes('PDF') ||
      errorMessage.includes('pdfjs')) {
    console.warn('[PDF Warning] Non-critical PDF parsing error (ignored):', errorMessage);
    return;
  }
  // 다른 unhandled rejection은 로그로 기록
  console.error('[UnhandledRejection]', reason);
});

// ---------- ADMIN_PASSWORD 보안 검증 ----------
// 설치 환경: 첫 로그인 후 비밀번호 변경 안내
// Replit 환경: Secrets에서 ADMIN_PASSWORD 직접 관리
import { isReplitEnvironment } from "./admin-config";

const ADMIN_PASSWORD_ENV = process.env.ADMIN_PASSWORD || process.env.ADMIN_INITIAL_PASSWORD;
const ADMIN_PASSWORD_STRICT = process.env.ADMIN_PASSWORD_STRICT !== 'false';
const isProduction = process.env.NODE_ENV === 'production';
const isReplit = isReplitEnvironment();

if (!ADMIN_PASSWORD_ENV) {
  if (isReplit) {
    console.warn('⚠️ [SECURITY] ADMIN_PASSWORD Replit Secret이 미설정입니다.');
  } else {
    console.warn('[Admin] 관리자 로그인에 ADMIN_PASSWORD 설정이 필요합니다.');
  }
} else if (ADMIN_PASSWORD_ENV === 'admin') {
  // 구버전 기본값 사용 차단
  if (isProduction && ADMIN_PASSWORD_STRICT) {
    console.error('❌ [SECURITY] ADMIN_PASSWORD가 구버전 기본값(admin)입니다. 변경하세요.');
    process.exit(1);
  } else {
    console.warn('⚠️ [SECURITY] ADMIN_PASSWORD가 구버전 기본값(admin)입니다. 변경을 권장합니다.');
  }
} else if (ADMIN_PASSWORD_ENV.length < 8) {
  if (isProduction && ADMIN_PASSWORD_STRICT) {
    console.error('❌ [SECURITY] ADMIN_PASSWORD가 8자 미만입니다. 최소 8자 이상으로 설정하세요.');
    process.exit(1);
  } else {
    console.warn(`⚠️ [SECURITY] ADMIN_PASSWORD가 ${ADMIN_PASSWORD_ENV.length}자입니다. 8자 이상을 권장합니다.`);
  }
} else {
  console.log('[Admin] ADMIN_PASSWORD 환경변수 설정 확인됨.');
}

// ---------- Prometheus 관측가능성 설정 ----------
// 개선제안서 2.2: HTTP 지연 시간 / 오류율 수집
const metricsRegistry = new Registry();
metricsRegistry.setDefaultLabels({ service: 'bigdata-platform' });
collectDefaultMetrics({ register: metricsRegistry, prefix: 'bigdata_' });

const httpRequestDuration = new Histogram({
  name: 'bigdata_http_request_duration_seconds',
  help: 'HTTP 요청 처리 시간 (초)',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.05, 0.1, 0.3, 0.5, 1, 2, 5, 10, 30],
  registers: [metricsRegistry],
});

const httpRequestTotal = new Counter({
  name: 'bigdata_http_requests_total',
  help: 'HTTP 요청 총 건수',
  labelNames: ['method', 'route', 'status_code'],
  registers: [metricsRegistry],
});

const app = express();
// JSON/URL 인코딩 요청 크기 제한 (대용량 데이터셋 CSV 업로드 지원: 최대 200MB)
app.use(express.json({ limit: '200mb' }));
app.use(express.urlencoded({ extended: false, limit: '200mb' }));

// Session middleware for admin authentication
const sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  log('⚠️ SESSION_SECRET is not set. Admin authentication will use a temporary secret.');
}
if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);

const SessionStore = connectPgSimple(session);
const signingSecret = sessionSecret || require("crypto").randomBytes(32).toString("hex");
const createSession = (secure: boolean) => session({
  name: secure ? "armis.https.sid" : "armis.http.sid",
  store: new SessionStore({
    pool: sessionPool,
    tableName: "armis_sessions",
    createTableIfMissing: true,
    pruneSessionInterval: secure ? 15 * 60 : false,
  }),
  secret: signingSecret,
  resave: false,
  saveUninitialized: false,
  cookie: { secure, httpOnly: true, sameSite: "lax", maxAge: 24 * 60 * 60 * 1000 },
});
const httpsSession = createSession(true);
const httpSession = createSession(false);
app.use((req, res, next) => (req.secure ? httpsSession : httpSession)(req, res, next));
// Admin authorization middleware for /api/admin/* routes (except auth endpoints)
app.use('/api/admin', (req, res, next) => {
  // Skip auth endpoints
  const authPaths = ['/login', '/me', '/logout'];
  if (authPaths.includes(req.path)) {
    return next();
  }
  
  // Require admin session for all other /api/admin/* routes
  if (req.session?.isAdmin !== true) {
    return res.status(403).json({ error: "관리자 권한이 필요합니다." });
  }
  next();
});

// /metrics 엔드포인트 - 관리자 IP 또는 내부 요청만 허용 (Prometheus scrape 대상)
app.get('/metrics', async (req, res) => {
  const allowedOrigins = ['127.0.0.1', '::1', '::ffff:127.0.0.1'];
  // 프로덕션에서는 내부 접근만 허용; 개발 환경에서는 전체 허용
  if (process.env.NODE_ENV === 'production' && !allowedOrigins.includes(req.ip || '')) {
    return res.status(403).json({ error: 'Metrics endpoint is restricted to internal access' });
  }
  res.set('Content-Type', metricsRegistry.contentType);
  res.end(await metricsRegistry.metrics());
});

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    const durationSec = duration / 1000;

    // Prometheus 메트릭 수집 (API 요청만)
    if (path.startsWith("/api")) {
      // 경로 파라미터를 정규화하여 카디널리티 폭발 방지 (:id, :name 등)
      const normalizedRoute = path
        .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:id')
        .replace(/\/\d+/g, '/:id')
        .replace(/\/(upload-progress|download-progress)\/[^/]+/, '/$1/:jobId');
      const labels = { method: req.method, route: normalizedRoute, status_code: String(res.statusCode) };
      httpRequestDuration.observe(labels, durationSec);
      httpRequestTotal.inc(labels);

      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse && !path.startsWith("/api/knowledge") && !path.startsWith("/api/admin/knowledge-organizations") && !path.startsWith("/api/sas/documents") && !path.startsWith("/api/graph-rag")) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

const shutdownTimeoutMs = parseShutdownTimeout(process.env.HTTP_SHUTDOWN_TIMEOUT_MS, "HTTP_SHUTDOWN_TIMEOUT_MS");
const queueShutdownTimeoutMs = parseShutdownTimeout(process.env.QUEUE_SHUTDOWN_TIMEOUT_MS, "QUEUE_SHUTDOWN_TIMEOUT_MS");

(async () => {
  // Install signal handlers before any asynchronous startup work. Queue cleanup is
  // safe even when initialization has only created some BullMQ resources.
  let secureServer: HttpsServer | undefined;
  let batchScheduler: (typeof import("./batch-scheduler"))["batchScheduler"] | undefined;
  const gracefulShutdown = installGracefulShutdown({
    closeQueue: closeTrainingQueue,
    log,
    shutdownTimeoutMs,
    queueShutdownTimeoutMs,
    closeBackground: async () => {
      batchScheduler?.stop();
      const closing = secureServer?.listening ? new Promise<void>((resolve, reject) => {
        const server = secureServer!;
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      }) : Promise.resolve();
      await Promise.all([stopPythonStatsAPI(), closing]);
    },
  });

  // Verify database connection before proceeding
  try {
    const { pool } = await import('./db');
    const maxRetries = 5;
    let connected = false;
    for (let i = 1; i <= maxRetries; i++) {
      try {
        const client = await pool.connect();
        await client.query('SELECT 1');
        client.release();
        log(`✅ Database connection verified`);
        connected = true;
        break;
      } catch (err: any) {
        const msg = err.message || '';
        if (err.code === '28P01' || msg.includes('password authentication failed')) {
          log(`❌ DB password mismatch! .env PGPASSWORD does not match PostgreSQL.`);
          log(`   Fix: docker compose down -v && docker compose up -d --build`);
          log(`   Or: docker exec bigdata-postgres psql -U admin -d bigdata_analysis -c "ALTER USER admin WITH PASSWORD '<your .env PGPASSWORD>';"`);
        }
        if (i < maxRetries) {
          log(`⚠️ DB connection attempt ${i}/${maxRetries} failed, retrying in 3s...`);
          await new Promise(r => setTimeout(r, 3000));
        } else {
          log(`❌ DB connection failed after ${maxRetries} attempts: ${msg}`);
        }
      }
    }
    if (!connected) {
      log('⚠️ Continuing without DB verification. Some features may not work.');
    }
  } catch (err) {
    log(`⚠️ DB verification skipped: ${err instanceof Error ? err.message : 'Unknown error'}`);
  }

  // Detect AI provider on startup
  try {
    const provider = await detectProvider();
    log(`AI Provider initialized: ${provider}`);
  } catch (error) {
    log(`⚠️ AI Provider detection failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    log('AI 기능이 제한될 수 있습니다. 관리자 페이지에서 AI 설정을 확인하세요.');
  }
  
  // Seed default models on startup
  await seedDefaultModels();
  
  // Seed platform modules on startup
  await seedPlatformModules();
  
  // Start batch scheduler
  if (gracefulShutdown.signal.aborted) return;
  ({ batchScheduler } = await import('./batch-scheduler'));
  if (gracefulShutdown.signal.aborted) return;
  batchScheduler.start();
  log('Batch scheduler started');
  
  // Start Python Stats API
  startPythonStatsAPI();
  
  // Check SAS server availability on startup (auto-detection)
  const { checkSasAvailability, isSasIntegrationEnabled } = await import('./sas-client');
  if (isSasIntegrationEnabled()) {
    checkSasAvailability().catch(err => {
      log(`SAS auto-detection failed: ${err.message}`);
    });
  } else {
    log('SAS integration disabled, skipping auto-detection');
  }
  
  // T002: BullMQ 학습 큐 초기화 (Redis 가용 시 BullMQ, 불가 시 인메모리)
  await initTrainingQueue();

  if (gracefulShutdown.signal.aborted) return;
  const server = await registerRoutes(app);
  if (gracefulShutdown.signal.aborted) return;
  gracefulShutdown.attachServer(server);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  if (gracefulShutdown.signal.aborted) return;

  if (process.env.HTTPS_CERT_FILE && process.env.HTTPS_KEY_FILE) {
    const httpsPort = parseInt(process.env.HTTPS_PORT || "5443", 10);
    secureServer = createHttpsServer({
      cert: readFileSync(process.env.HTTPS_CERT_FILE),
      key: readFileSync(process.env.HTTPS_KEY_FILE),
      minVersion: "TLSv1.2",
    }, app);
    secureServer.listen(httpsPort, "0.0.0.0", () => log(`serving HTTPS on port ${httpsPort}`));
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
    
    // Background tasks after server starts (knowledge indexing + intent embedding pre-init)
    setImmediate(async () => {
      // 지식 문서 인덱싱
      try {
        await indexKnowledgeDocuments({ onlyMissing: true });
      } catch (error) {
        log(`⚠️ Background knowledge indexing failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }

      // Intent 임베딩 사전 초기화: 첫 채팅 요청에서 Ollama 독점 방지
      // Ollama가 없으면 빠르게 실패하고 키워드 모드로 폴백
      try {
        const { initializeIntentEmbeddings } = await import('./intent-classifier');
        log('[IntentClassifier] Background pre-initialization started...');
        await initializeIntentEmbeddings();
      } catch (error) {
        log(`ℹ️ [IntentClassifier] Pre-initialization skipped: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    });
  });
})();
