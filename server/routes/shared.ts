/**
 * server/routes/shared.ts
 * routes.ts에서 모든 도메인 라우터가 공유하는 상태, 헬퍼, 미들웨어
 * 개선제안서 2.1: routes.ts 모놀리식 분리를 위한 공유 모듈
 */
import multer from "multer";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { EventEmitter } from "events";
import { exec } from "child_process";
import { promisify } from "util";
import { z } from "zod";
import type { Request, Response, NextFunction } from "express";

export const execAsync = promisify(exec);

// ===== Admin 미들웨어 =====

export const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
  if (req.session?.isAdmin !== true) {
    res.status(403).json({ error: "관리자 권한이 필요합니다." });
    return;
  }
  next();
};

// requireAdminAuth: requireAdmin과 동일하지만 any 타입 (R 모듈 라우터용)
export const requireAdminAuth = (req: any, res: any, next: any) => {
  if (req.session?.isAdmin !== true) {
    return res.status(403).json({ error: "관리자 권한이 필요합니다." });
  }
  next();
};

// ===== 수식 평가 유틸 =====

function parseExpressionInternal(expr: string): number {
  let pos = 0;
  const parseTerm = (): number => {
    let result = parseFactor();
    while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/')) {
      const op = expr[pos++];
      const right = parseFactor();
      result = op === '*' ? result * right : result / right;
    }
    return result;
  };
  const parseFactor = (): number => {
    if (expr[pos] === '(') { pos++; const result = parseExprInternal(); pos++; return result; }
    if (expr[pos] === '-') { pos++; return -parseFactor(); }
    if (expr[pos] === '+') { pos++; return parseFactor(); }
    let num = '';
    while (pos < expr.length && (expr[pos].match(/\d/) || expr[pos] === '.')) num += expr[pos++];
    return parseFloat(num);
  };
  const parseExprInternal = (): number => {
    let result = parseTerm();
    while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
      const op = expr[pos++]; const right = parseTerm();
      result = op === '+' ? result + right : result - right;
    }
    return result;
  };
  return parseExprInternal();
}

export function parseExpression(expr: string): number {
  return parseExpressionInternal(expr);
}

export function safeEvaluate(expression: string, variables: Record<string, number>): number | null {
  try {
    let processed = expression;
    let hasInvalidVariable = false;
    for (const [varName, value] of Object.entries(variables)) {
      const escapedVarName = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (typeof value === 'number' && !isNaN(value)) {
        processed = processed.replace(new RegExp(`\\b${escapedVarName}\\b`, 'g'), `(${value})`);
      } else { hasInvalidVariable = true; }
    }
    const remainingIdentifiers = processed.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g);
    if (remainingIdentifiers && remainingIdentifiers.length > 0) return null;
    if (hasInvalidVariable) return null;
    if (!/^[\d\s+\-*/().]+$/.test(processed)) return null;
    let parenCount = 0;
    for (const char of processed) {
      if (char === '(') parenCount++;
      if (char === ')') parenCount--;
      if (parenCount < 0) return null;
    }
    if (parenCount !== 0) return null;
    const result = parseExpression(processed.replace(/\s/g, ''));
    return typeof result === 'number' && !isNaN(result) && isFinite(result) ? result : null;
  } catch { return null; }
}

export function extractColumnsFromFormula(formula: string, availableColumns: string[]): string[] {
  const identifiers = formula.match(/\b[a-zA-Z_][a-zA-Z0-9_]*\b/g) || [];
  return Array.from(new Set(identifiers)).filter(id => availableColumns.includes(id));
}

// ===== 칼럼 변환 Zod 스키마 =====

export const transformColumnCategorizeSchema = z.object({
  sourceColumn: z.string().min(1),
  bins: z.array(z.number()).min(2),
  labels: z.array(z.string()).min(1),
});

export const transformColumnCalculateSchema = z.object({
  formula: z.string().min(1),
});

export const transformColumnExtractDateSchema = z.object({
  sourceColumn: z.string().min(1),
  datePart: z.enum(['year', 'month', 'day', 'dayOfWeek', 'hour']),
});

export const transformColumnCombineSchema = z.object({
  sourceColumns: z.array(z.string()).min(2),
  separator: z.string().optional(),
});

export const transformColumnConditionalSchema = z.object({
  sourceColumn: z.string().min(1),
  conditions: z.array(z.object({
    operator: z.enum(['==', '!=', '>', '<', '>=', '<=']),
    value: z.union([z.string(), z.number()]),
    result: z.union([z.string(), z.number()]),
  })),
  defaultValue: z.union([z.string(), z.number()]).optional(),
});

export const transformColumnRequestSchema = z.object({
  newColumnName: z.string().min(1),
  transformType: z.enum(['categorize', 'calculate', 'extract_date', 'combine', 'conditional']),
  config: z.record(z.any()),
});

// ===== 파일 업로드 설정 =====

export const uploadsDir = path.join(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

export function sanitizeFilename(filename: string): string {
  try {
    if (filename.includes('%')) {
      const decoded = decodeURIComponent(filename);
      if (decoded !== filename) filename = decoded;
    }
  } catch { /* ignore */ }
  try {
    const hasCorruptedChars = /[\x80-\xff]/.test(filename) || filename.includes('\ufffd');
    if (hasCorruptedChars) {
      const restored = Buffer.from(filename, 'latin1').toString('utf-8');
      if (restored && !restored.includes('\ufffd') && /[\uAC00-\uD7AF]/.test(restored)) {
        filename = restored;
      }
    }
  } catch { /* ignore */ }
  filename = filename.replace(/[\x00-\x1f\x7f]/g, '');
  filename = filename.replace(/[<>:"/\\|?*]/g, '_');
  if (!filename || filename.trim() === '') filename = 'unnamed_file';
  console.log(`📁 Sanitized filename: ${filename}`);
  return filename;
}

const diskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => { cb(null, uploadsDir); },
  filename: (_req, file, cb) => {
    const safeOriginalName = sanitizeFilename(file.originalname);
    file.originalname = safeOriginalName;
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    const ext = path.extname(safeOriginalName);
    const basename = path.basename(safeOriginalName, ext);
    cb(null, `${uniqueSuffix}-${basename}${ext}`);
  },
});

export const upload = multer({
  storage: diskStorage,
  limits: { fileSize: 5 * 1024 * 1024 * 1024, files: 10 },
  preservePath: true,
  fileFilter: (_req, file, cb) => { file.originalname = sanitizeFilename(file.originalname); cb(null, true); },
});

export const bulkUpload = multer({
  storage: diskStorage,
  limits: { fileSize: 50 * 1024 * 1024, files: 150 },
  preservePath: true,
  fileFilter: (_req, file, cb) => {
    file.originalname = sanitizeFilename(file.originalname);
    if (!file.originalname.toLowerCase().endsWith('.pdf')) { cb(null, false); return; }
    cb(null, true);
  },
});

// ===== JSON 직렬화 유틸 =====

export function safeJsonStringify(obj: any): string {
  return JSON.stringify(obj, (_key, value) =>
    typeof value === 'bigint' ? value.toString() : value,
  );
}

// ===== LLM 응답 정리 =====

export function cleanLLMResponse(text: string): string {
  let cleaned = text;
  cleaned = cleaned.replace(/\*\*역할 지시\*\*:.*?(?=\n\n|\n###|$)/gs, '');
  cleaned = cleaned.replace(/\*\*엄격한 역할.*?\*\*:.*?(?=\n\n|\n###|$)/gs, '');
  cleaned = cleaned.replace(/###\s*자연스러운 답변\s*:\s*/g, '');
  cleaned = cleaned.replace(/\n\s*\n\s*\n/g, '\n\n');
  return cleaned.trim();
}

// ===== Activity Log =====

export let activityLogs: Array<{ message: string; type: string; timestamp: number }> = [];

export const addActivityLog = (message: string, type = 'info') => {
  activityLogs.unshift({ message, type, timestamp: Date.now() });
  if (activityLogs.length > 50) activityLogs = activityLogs.slice(0, 50);
};

// ===== CPU 사용률 =====

interface CpuMeasurement { idle: number; total: number; timestamp: number; }
let previousCpuMeasurement: CpuMeasurement | null = null;

export function calculateCpuUsage(): number {
  const cpus = os.cpus();
  let totalIdle = 0, totalTick = 0;
  cpus.forEach(cpu => {
    for (const type in cpu.times) totalTick += cpu.times[type as keyof typeof cpu.times];
    totalIdle += cpu.times.idle;
  });
  const current: CpuMeasurement = { idle: totalIdle, total: totalTick, timestamp: Date.now() };
  if (!previousCpuMeasurement || current.timestamp - previousCpuMeasurement.timestamp < 100) {
    previousCpuMeasurement = current;
    const loadAvg = os.loadavg()[0];
    return Math.min(100, Math.round((loadAvg / cpus.length) * 100));
  }
  const idleDiff = current.idle - previousCpuMeasurement.idle;
  const totalDiff = current.total - previousCpuMeasurement.total;
  if (totalDiff <= 0) {
    return Math.min(100, Math.round((os.loadavg()[0] / cpus.length) * 100));
  }
  previousCpuMeasurement = current;
  return Math.round(Math.max(0, Math.min(100, 100 - (idleDiff / totalDiff) * 100)));
}

export const formatElapsedTime = (timestamp: number): string => {
  const elapsedMs = Date.now() - timestamp;
  const elapsedMinutes = Math.floor(elapsedMs / 60000);
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  const elapsedDays = Math.floor(elapsedHours / 24);
  if (elapsedMinutes < 1) return '방금 전';
  if (elapsedMinutes < 60) return `${elapsedMinutes}분 전`;
  if (elapsedHours < 24) return `${elapsedHours}시간 전`;
  return `${elapsedDays}일 전`;
};

// ===== 업로드 진행률 =====

export interface UploadProgress {
  jobId: string;
  stage: string;
  percent: number;
  detail: string;
  completed: boolean;
  error?: string;
}

export const uploadProgressEmitter = new EventEmitter();
uploadProgressEmitter.setMaxListeners(50);
export const activeUploadJobs = new Map<string, UploadProgress>();

export function emitUploadProgress(
  jobId: string,
  stage: string,
  percent: number,
  detail: string,
  completed = false,
  error?: string,
) {
  const progress: UploadProgress = { jobId, stage, percent, detail, completed, error };
  activeUploadJobs.set(jobId, progress);
  uploadProgressEmitter.emit(`progress:${jobId}`, progress);
  if (completed) setTimeout(() => activeUploadJobs.delete(jobId), 30000);
}
