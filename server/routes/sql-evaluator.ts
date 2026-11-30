import type { Express } from "express";
import { storage } from "../storage";
import { insertSqlEvalCaseSchema, insertSqlEvalRunSchema } from "@shared/schema";
import { z } from "zod";
import { sqlResultsMatch } from "../sql-result-contract";

type SqlGenerator = typeof import("../llm-query-generator").generateSQLFromQuestion;
type DuckDbQuery = typeof import("../duckdb-helper").queryDuckDB;
type SqlValidator = typeof import("../sql-validator").validateSQL;

export interface SqlEvaluatorRouteDependencies {
  getAnalysisDataset: typeof storage.getAnalysisDataset;
  generateSQLFromQuestion: SqlGenerator;
  queryDuckDB: DuckDbQuery;
  validateSQL: SqlValidator;
  getSqlEvalCases?: typeof storage.getSqlEvalCases;
  createSqlEvalRun?: typeof storage.createSqlEvalRun;
}

async function defaultDependencies(): Promise<SqlEvaluatorRouteDependencies> {
  const [{ generateSQLFromQuestion }, { queryDuckDB }, { validateSQL }] = await Promise.all([
    import("../llm-query-generator"),
    import("../duckdb-helper"),
    import("../sql-validator"),
  ]);
  return {
    getAnalysisDataset: storage.getAnalysisDataset.bind(storage),
    generateSQLFromQuestion,
    queryDuckDB,
    validateSQL,
  };
}

// ── 케이스 1건 평가 ──────────────────────────────────────────────────────
async function evaluateCase(
  caseItem: any,
  dataset: any,
  injectedDependencies?: SqlEvaluatorRouteDependencies,
): Promise<{
  caseId: string;
  question: string;
  generatedSql: string | null;
  goldSql: string;
  isValidSql: boolean;
  isPassed: boolean;
  responseMs: number;
  error: string | null;
  generatedRows: number;
  goldRows: number;
}> {
  const {
    queryDuckDB,
    generateSQLFromQuestion,
    validateSQL,
  } = injectedDependencies ?? await defaultDependencies();

  const tableName = (dataset.duckdbPath as string) || `dataset_${dataset.id.replace(/-/g, "_")}`;
  const columns: string[] = Array.isArray(dataset.columns) ? dataset.columns : [];
  const columnTypes = (dataset.columnTypes as Record<string, any>) || {};
  const columnMappings = (dataset.columnMappings as Record<string, string>) || {};
  const dataPreview: any[] = [];

  const start = Date.now();
  let generatedSql: string | null = null;
  let isValidSql = false;
  let isPassed = false;
  let error: string | null = null;
  let generatedRows = 0;
  let goldRows = 0;

  try {
    // SQL 생성
    const generated = await generateSQLFromQuestion(
      caseItem.question,
      tableName,
      columns,
      dataPreview,
      columnTypes,
      dataset.id,
      undefined,
      undefined,
      undefined,
      columnMappings,
    );

    if (!generated || !generated.sql || generated.sql === "NO_VALID_QUERY") {
      return { caseId: caseItem.id, question: caseItem.question, generatedSql: null, goldSql: caseItem.goldSql, isValidSql: false, isPassed: false, responseMs: Date.now() - start, error: "SQL 생성 실패 (NO_VALID_QUERY)", generatedRows: 0, goldRows: 0 };
    }

    generatedSql = generated.sql;

    // 유효성 검사
    const validation = validateSQL(generatedSql);
    isValidSql = validation.valid;

    if (!isValidSql) {
      error = validation.error || "SQL 유효성 검사 실패";
      return { caseId: caseItem.id, question: caseItem.question, generatedSql, goldSql: caseItem.goldSql, isValidSql, isPassed: false, responseMs: Date.now() - start, error, generatedRows: 0, goldRows: 0 };
    }

    // 생성된 SQL 실행
    let genResult: any[] = [];
    try {
      genResult = await queryDuckDB(generatedSql);
      generatedRows = genResult.length;
    } catch (e: any) {
      isValidSql = false;
      error = `실행 오류: ${e.message}`;
      return { caseId: caseItem.id, question: caseItem.question, generatedSql, goldSql: caseItem.goldSql, isValidSql: false, isPassed: false, responseMs: Date.now() - start, error, generatedRows: 0, goldRows: 0 };
    }

    // Gold SQL 실행
    let goldResult: any[] = [];
    try {
      goldResult = await queryDuckDB(caseItem.goldSql);
      goldRows = goldResult.length;
    } catch (e: any) {
      error = `Gold SQL 실행 오류: ${e.message}`;
      return { caseId: caseItem.id, question: caseItem.question, generatedSql, goldSql: caseItem.goldSql, isValidSql, isPassed: false, responseMs: Date.now() - start, error, generatedRows, goldRows: 0 };
    }

    // 결과 비교 (Execution Accuracy)
    isPassed = sqlResultsMatch(genResult, goldResult, generatedSql, caseItem.goldSql);

  } catch (e: any) {
    error = e.message || "평가 중 오류 발생";
  }

  return {
    caseId: caseItem.id,
    question: caseItem.question,
    generatedSql,
    goldSql: caseItem.goldSql,
    isValidSql,
    isPassed,
    responseMs: Date.now() - start,
    error,
    generatedRows,
    goldRows,
  };
}

// ── 라우트 등록 ──────────────────────────────────────────────────────────
export function registerSqlEvaluatorRoutes(
  app: Express,
  dependencies?: SqlEvaluatorRouteDependencies,
) {

  // ── 평가 케이스 CRUD ─────────────────────────────────────────────────
  app.get("/api/sql-eval/cases", async (req, res) => {
    try {
      const datasetId = req.query.datasetId as string | undefined;
      const cases = await storage.getSqlEvalCases(datasetId);
      res.json(cases);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/sql-eval/cases", async (req, res) => {
    try {
      const data = insertSqlEvalCaseSchema.parse(req.body);
      const created = await storage.createSqlEvalCase(data);
      res.json(created);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  app.put("/api/sql-eval/cases/:id", async (req, res) => {
    try {
      const update = insertSqlEvalCaseSchema.partial().parse(req.body);
      const updated = await storage.updateSqlEvalCase(req.params.id, update);
      if (!updated) return res.status(404).json({ error: "케이스를 찾을 수 없습니다." });
      res.json(updated);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  app.delete("/api/sql-eval/cases/:id", async (req, res) => {
    try {
      const ok = await storage.deleteSqlEvalCase(req.params.id);
      res.json({ success: ok });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── 평가 실행 ────────────────────────────────────────────────────────
  app.post("/api/sql-eval/run", async (req, res) => {
    try {
      const { name, notes, caseIds } = req.body as { name: string; notes?: string; caseIds?: string[] };
      if (!name) return res.status(400).json({ error: "실행 이름(name)이 필요합니다." });

      // 케이스 목록 조회
      let cases = await (dependencies?.getSqlEvalCases ?? storage.getSqlEvalCases.bind(storage))();
      cases = cases.filter(c => c.isActive);
      if (caseIds && caseIds.length > 0) {
        cases = cases.filter(c => caseIds.includes(c.id));
      }
      if (cases.length === 0) {
        return res.status(400).json({ error: "평가할 활성 케이스가 없습니다." });
      }

      console.log(`[SqlEval] 평가 시작: ${name} (${cases.length}개 케이스)`);

      // 데이터셋 캐싱
      const datasetCache: Record<string, any> = {};
      for (const c of cases) {
        if (!datasetCache[c.datasetId]) {
          const ds = await (dependencies?.getAnalysisDataset ?? storage.getAnalysisDataset.bind(storage))(c.datasetId);
          if (ds) datasetCache[c.datasetId] = ds;
        }
      }

      // 순차 평가 (LLM 부하 관리)
      const caseResults: any[] = [];
      for (const c of cases) {
        const ds = datasetCache[c.datasetId];
        if (!ds) {
          caseResults.push({ caseId: c.id, question: c.question, isValidSql: false, isPassed: false, error: "데이터셋을 찾을 수 없습니다.", responseMs: 0 });
          continue;
        }
        const result = await evaluateCase(c, ds, dependencies);
        caseResults.push({ ...result, difficulty: c.difficulty, category: c.category });
        console.log(`[SqlEval] ${c.question.slice(0, 40)}... → ${result.isPassed ? "✅" : "❌"} (${result.responseMs}ms)`);
      }

      // 집계 지표 계산
      const totalCases = caseResults.length;
      const passedCases = caseResults.filter(r => r.isPassed).length;
      const validSqlCases = caseResults.filter(r => r.isValidSql).length;
      const exScore = totalCases > 0 ? Math.round((passedCases / totalCases) * 100) : 0;
      const validSqlPct = totalCases > 0 ? Math.round((validSqlCases / totalCases) * 100) : 0;
      const avgResponseMs = totalCases > 0
        ? Math.round(caseResults.reduce((s, r) => s + (r.responseMs || 0), 0) / totalCases)
        : 0;

      // 모델명 가져오기 (선택)
      let modelName: string | undefined;
      modelName = undefined;

      const run = await (dependencies?.createSqlEvalRun ?? storage.createSqlEvalRun.bind(storage))({
        name,
        notes,
        totalCases,
        passedCases,
        validSqlCases,
        exScore,
        validSqlPct,
        avgResponseMs,
        caseResults,
        modelName,
      });

      console.log(`[SqlEval] 완료: EX=${exScore}%, Valid SQL=${validSqlPct}%, 평균 ${avgResponseMs}ms`);
      res.json(run);
    } catch (e: any) {
      console.error("[SqlEval] 평가 실행 오류:", e);
      res.status(500).json({ error: e.message });
    }
  });

  // ── 실행 결과 이력 ───────────────────────────────────────────────────
  app.get("/api/sql-eval/runs", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 20;
      const runs = await storage.getSqlEvalRuns(limit);
      res.json(runs);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/api/sql-eval/runs/:id", async (req, res) => {
    try {
      const run = await storage.getSqlEvalRun(req.params.id);
      if (!run) return res.status(404).json({ error: "실행 결과를 찾을 수 없습니다." });
      res.json(run);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.delete("/api/sql-eval/runs/:id", async (req, res) => {
    try {
      const ok = await storage.deleteSqlEvalRun(req.params.id);
      res.json({ success: ok });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── 단일 케이스 미리 실행(테스트용) ─────────────────────────────────
  app.post("/api/sql-eval/test-case", async (req, res) => {
    try {
      const { question, goldSql, datasetId } = req.body as { question: string; goldSql: string; datasetId: string };
      if (!question || !goldSql || !datasetId) {
        return res.status(400).json({ error: "question, goldSql, datasetId가 필요합니다." });
      }
      const dataset = await (dependencies?.getAnalysisDataset ?? storage.getAnalysisDataset.bind(storage))(datasetId);
      if (!dataset) return res.status(404).json({ error: "데이터셋을 찾을 수 없습니다." });

      const mockCase = { id: "test", question, goldSql };
      const result = await evaluateCase(mockCase, dataset, dependencies);
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });
}
