import type { Express } from "express";
import { storage } from "../storage";
import { insertMessageSchema, insertConversationSchema, insertSasIntegrationSchema, insertSasJobSchema, insertSasDocumentSchema, insertModelSchema, insertAnalysisDatasetSchema, insertEtlIntegrationSchema, insertPlatformModuleSchema, insertModuleApiLogSchema, insertModuleMetricSchema } from "@shared/schema";
import { analyzeQueryIntent, selectModelForIntent, extractDataEntities, generateStatisticalQuery } from "../analysis";
import * as fs from "fs";
import * as path from "path";
import { z } from "zod";
import { fileProcessor } from "../file-processor";
import { vectorStore } from "../vector-store";
import { generateChatStream, generateChat, getProviderStatus } from "../ai-client";
import { selfRAG } from "../self-rag";
import { extractCitations, injectCitationPrompt, type Citation } from "../citation-system";
import { graphRAGSearch, addDocumentToGraph, getGraphStats, getGraphData } from "../graph-rag";
import { analyzeDataStructure, recommendChartByRules, recommendChartWithAI, type ChartRecommendation } from "../chart-recommender";
import { executeSasStoredProcess, SAS_PREDEFINED_MODELS } from "../sas-client";
import { setPythonStatsApiAvailable } from "../python-stats-state";
import { validateAnalysisSlots, getDatasetMetadata, detectAnalysisTypeFromQuery, detectTemporalAggregation, extractDateRangeFromDataset, parseDateRangeFromQuery, generateDateRangePrompt } from "../slot-validator";
import {
  generateSchemaFromNaturalLanguage,
  extractStructuredData,
  detectDocumentTypeAndSchema,
  validateCustomSchema,
  extractMultiPass,
  PREDEFINED_SCHEMAS,
  MAX_DOCUMENT_LENGTH,
  MAX_REQUIREMENT_LENGTH,
  type DynamicSchema,
  type ExtractionResult,
} from "../knowledge-extraction";
import {
  upload, bulkUpload, requireAdmin, requireAdminAuth,
  uploadProgressEmitter, activeUploadJobs, emitUploadProgress,
  safeJsonStringify, cleanLLMResponse, activityLogs, addActivityLog,
  formatElapsedTime, calculateCpuUsage,
  safeEvaluate, extractColumnsFromFormula,
  transformColumnCategorizeSchema, transformColumnCalculateSchema,
  transformColumnExtractDateSchema, transformColumnCombineSchema,
  transformColumnConditionalSchema, transformColumnRequestSchema,
  uploadsDir, sanitizeFilename, execAsync,
} from "./shared";

export async function registerPredictionRoutes(app: Express): Promise<void> {
  app.get("/api/dashboards", async (req, res) => {
    try {
      const dashboards = await storage.getDashboards();
      res.json(dashboards);
    } catch (error: any) {
      console.error('[Dashboards] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get dashboards" });
    }
  });

  // 대시보드 생성
  app.post("/api/dashboards", async (req, res) => {
    try {
      const { name, layout } = req.body;
      const dashboard = await storage.createDashboard({
        name,
        layout: layout || { widgets: [] },
      });
      res.status(201).json(dashboard);
    } catch (error: any) {
      console.error('[Dashboards] Create error:', error);
      res.status(500).json({ error: error.message || "Failed to create dashboard" });
    }
  });

  // 대시보드 수정
  app.patch("/api/dashboards/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const dashboard = await storage.updateDashboard(id, updates);
      res.json(dashboard);
    } catch (error: any) {
      console.error('[Dashboards] Update error:', error);
      res.status(500).json({ error: error.message || "Failed to update dashboard" });
    }
  });

  // 대시보드 삭제
  app.delete("/api/dashboards/:id", async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteDashboard(id);
      res.json({ success: true });
    } catch (error: any) {
      console.error('[Dashboards] Delete error:', error);
      res.status(500).json({ error: error.message || "Failed to delete dashboard" });
    }
  });

  // ==================== 워크플로우 API ====================
  
  // 워크플로우 목록 조회
  app.get("/api/workflows", async (req, res) => {
    try {
      const workflows = await storage.getWorkflows();
      res.json(workflows);
    } catch (error: any) {
      console.error('[Workflows] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get workflows" });
    }
  });

  // 워크플로우 생성
  app.post("/api/workflows", async (req, res) => {
    try {
      const { name, description, datasetId, steps, schedule } = req.body;
      const workflow = await storage.createWorkflow({
        name,
        description,
        datasetId,
        steps: steps || [],
        schedule,
      });
      res.status(201).json(workflow);
    } catch (error: any) {
      console.error('[Workflows] Create error:', error);
      res.status(500).json({ error: error.message || "Failed to create workflow" });
    }
  });

  // 워크플로우 수정
  app.patch("/api/workflows/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const updates = req.body;
      const workflow = await storage.updateWorkflow(id, updates);
      res.json(workflow);
    } catch (error: any) {
      console.error('[Workflows] Update error:', error);
      res.status(500).json({ error: error.message || "Failed to update workflow" });
    }
  });

  // 워크플로우 삭제
  app.delete("/api/workflows/:id", async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteWorkflow(id);
      res.json({ success: true });
    } catch (error: any) {
      console.error('[Workflows] Delete error:', error);
      res.status(500).json({ error: error.message || "Failed to delete workflow" });
    }
  });

  // 워크플로우 실행
  app.post("/api/workflows/:id/run", async (req, res) => {
    try {
      const { id } = req.params;
      const workflow = await storage.getWorkflow(id);
      if (!workflow) {
        return res.status(404).json({ error: "Workflow not found" });
      }

      // 실행 상태 업데이트
      await storage.updateWorkflow(id, {
        lastRunAt: new Date(),
        lastRunStatus: "running",
      });

      // 비동기로 워크플로우 실행 (실제 구현에서는 큐 시스템 사용 권장)
      setTimeout(async () => {
        try {
          // 간단한 시뮬레이션 - 실제 구현에서는 각 단계 실행
          await storage.updateWorkflow(id, {
            lastRunStatus: "success",
            lastRunResult: { message: "워크플로우 실행 완료", timestamp: new Date() },
          });
        } catch (error) {
          await storage.updateWorkflow(id, {
            lastRunStatus: "failed",
            lastRunResult: { error: "실행 중 오류 발생" },
          });
        }
      }, 3000);

      res.json({ success: true, message: "워크플로우 실행 시작" });
    } catch (error: any) {
      console.error('[Workflows] Run error:', error);
      res.status(500).json({ error: error.message || "Failed to run workflow" });
    }
  });

  // ==================== 예측 모델 API ====================
  
  // 예측 모델 목록 조회
  app.get("/api/prediction-models", async (req, res) => {
    try {
      const models = await storage.getPredictionModels();
      res.json(models);
    } catch (error: any) {
      console.error('[Prediction Models] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get prediction models" });
    }
  });

  // 예측 모델 생성
  app.post("/api/prediction-models", async (req, res) => {
    try {
      const { name, datasetId, modelType, targetColumn, featureColumns, isEnsemble, ensembleModels, ensembleStrategy, ensembleWeights } = req.body;
      const model = await storage.createPredictionModel({
        name,
        datasetId,
        modelType,
        targetColumn,
        featureColumns,
        isEnsemble: isEnsemble || false,
        ensembleModels: ensembleModels || null,
        ensembleStrategy: ensembleStrategy || null,
        ensembleWeights: ensembleWeights || null,
      });
      res.status(201).json(model);
    } catch (error: any) {
      console.error('[Prediction Models] Create error:', error);
      res.status(500).json({ error: error.message || "Failed to create prediction model" });
    }
  });

  // 예측 모델 학습
  app.post("/api/prediction-models/:id/train", async (req, res) => {
    try {
      const { id } = req.params;
      
      const model = await storage.getPredictionModel(id);
      if (!model) {
        return res.status(404).json({ error: "Prediction model not found" });
      }

      const pythonStatsUrl = (process.env.PYTHON_STATS_URL || "http://localhost:8000").replace(/\/+$/, "");
      const healthy = await fetch(`${pythonStatsUrl}/health`, { signal: AbortSignal.timeout(3_000) })
        .then((health) => health.ok, () => false);
      setPythonStatsApiAvailable(healthy);
      if (!healthy) {
        return res.status(503).json({
          error: "예측 분석 서비스에 연결할 수 없습니다. Docker의 python-stats 상태를 확인해 주세요.",
          code: "PYTHON_STATS_UNAVAILABLE",
        });
      }

      // 학습 상태 업데이트
      await storage.updatePredictionModel(id, {
        status: "training",
        errorMessage: null,
      });

      // Python Stats API로 예측 모델 학습 요청 (비동기)
      setTimeout(async () => {
        try {
          const dataset = await storage.getAnalysisDataset(model.datasetId!);
          if (!dataset) {
            throw new Error("Dataset not found");
          }

          const modelType = model.modelType || 'arima';
          
          // 모델 카테고리별 API 엔드포인트 및 파라미터 설정
          // Python Stats API의 실제 엔드포인트와 알고리즘 매핑
          const anomalyModels = ['isolation_forest', 'lof', 'one_class_svm', 'dbscan_anomaly', 'autoencoder'];
          const clusteringModels = ['kmeans', 'dbscan', 'hierarchical'];
          const timeseriesModels = ["arima", "sarima", "prophet"];
          let forecastRows: Promise<Record<string, unknown>[]> | undefined;
          const forecastRequest = async (type: string) => {
            const valueColumn = model.targetColumn;
            const dateColumn = model.featureColumns?.[0] || null;
            if (!dataset.columns.includes(valueColumn) || (dateColumn && !dataset.columns.includes(dateColumn))) {
              throw new Error("예측에 선택한 컬럼이 데이터셋에 없습니다.");
            }
            if (dataset.rowCount > 10_000) throw new Error("시계열 데이터가 너무 큽니다 (최대 10,000행)");
            if (!forecastRows && dataset.duckdbPath && Array.isArray(dataset.data) && dataset.data.length === 0) {
              const storedTable = dataset.duckdbPath;
              const assignedTable = `dataset_${dataset.id.replace(/-/g, "_")}`;
              if (storedTable !== assignedTable && storedTable !== `dataset_${dataset.id}`) {
                throw new Error("데이터셋에 연결된 예측 테이블을 확인할 수 없습니다.");
              }
              const { queryDuckDB } = await import("../duckdb-helper");
              const identifier = (name: string) => '"' + name.replace(/"/g, '""') + '"';
              const selected = [...new Set(dateColumn ? [valueColumn, dateColumn] : [valueColumn])];
              const projection = selected.map((column) => `CAST(${identifier(column)} AS VARCHAR) AS ${identifier(column)}`).join(", ");
              forecastRows = queryDuckDB(`SELECT ${projection} FROM ${identifier(storedTable)} LIMIT 10001`);
            }
            return {
              endpoint: `${pythonStatsUrl}/advanced/${type === "prophet" ? "prophet" : "arima"}`,
              body: {
                type,
                dataset_id: model.datasetId,
                ...(forecastRows ? { data: await forecastRows } : {}),
                params: {
                  value_col: valueColumn,
                  date_col: dateColumn,
                  seasonal: type === "sarima",
                  forecast_periods: 12,
                },
              },
            };
          };
          const customerModels = ['rfm', 'customer_patterns', 'customer_lead_time', 'did', 'customer_chi_square'];
          const survivalModels = ['kaplan_meier', 'cox_ph', 'weibull', 'weibull_aft', 'churn_risk', 'next_purchase', 'customer_transition', 'time_to_event', 'hazard_curves'];
          const deeplearningModels = ['cnn_pattern', 'feature_importance'];
          
          // Python API의 이상치 탐지 알고리즘 매핑 (isolation_forest → iforest 등)
          const anomalyMethodMap: Record<string, string> = {
            'isolation_forest': 'iforest',
            'lof': 'lof',
            'one_class_svm': 'ocsvm',
            'dbscan_anomaly': 'lof', // DBSCAN 기반 이상치는 LOF로 대체
            'autoencoder': 'iforest', // AutoEncoder는 iforest로 대체 (현재 미지원)
          };
          
          // 고객 분석 엔드포인트 매핑
          const customerEndpointMap: Record<string, string> = {
            'rfm': '/customer/rfm',
            'customer_patterns': '/customer/patterns',
            'customer_lead_time': '/customer/lead-time',
            'did': '/customer/did',
            'customer_chi_square': '/customer/chi_square',
          };
          
          let endpoint: string;
          let requestBody: Record<string, unknown>;
          
          // 앙상블 모델 처리
          if (modelType === 'ensemble' && model.isEnsemble && model.ensembleModels?.length) {
            console.log(`[Prediction] Training ensemble model with models: ${model.ensembleModels.join(', ')}`);
            
            // 앙상블 모델 학습: 각 모델을 개별적으로 학습 후 조합
            const ensembleResults: Record<string, unknown> = {};
            const individualMetrics: Record<string, Record<string, number>> = {};
            const individualPredictions: Record<string, unknown[]> = {};
            
            for (const subModelType of model.ensembleModels) {
              try {
                let subEndpoint = `${pythonStatsUrl}/advanced/xgboost`;
                let subRequestBody: Record<string, unknown> = {
                  type: subModelType,
                  dataset_id: model.datasetId,
                  params: {
                    target_col: model.targetColumn,
                    feature_cols: model.featureColumns?.length ? model.featureColumns : null,
                    task: 'regression',
                    test_size: 0.2,
                  },
                };
                
                // 시계열 모델인 경우
                if (timeseriesModels.includes(subModelType)) {
                  const forecast = await forecastRequest(subModelType);
                  subEndpoint = forecast.endpoint;
                  subRequestBody = forecast.body;
                }
                
                const subResponse = await fetch(subEndpoint, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(subRequestBody),
                  signal: AbortSignal.timeout(180_000),
                });
                
                if (subResponse.ok) {
                  const subResult = await subResponse.json();
                  console.log(`[Ensemble] ${subModelType} result keys:`, Object.keys(subResult));
                  
                  if (subResult.success === false || subResult.error) {
                    console.error(`[Ensemble] ${subModelType} API error:`, subResult.error);
                    ensembleResults[subModelType] = { status: 'failed', error: subResult.error };
                    continue;
                  }
                  
                  const rawM = subResult.metrics || subResult.performance || {};
                  individualMetrics[subModelType] = {
                    rmse: rawM.rmse ?? rawM.test_rmse ?? 0,
                    mae: rawM.mae ?? rawM.test_mae ?? 0,
                    r2: rawM.r2 ?? rawM.test_r2 ?? rawM.r2_score ?? 0,
                    mape: rawM.mape ?? 0,
                    accuracy: rawM.accuracy ?? rawM.test_accuracy ?? undefined as any,
                  };
                  Object.keys(individualMetrics[subModelType]).forEach(k => { 
                    if (individualMetrics[subModelType][k] === undefined) delete individualMetrics[subModelType][k]; 
                  });
                  individualPredictions[subModelType] = subResult.forecast || subResult.predictions || [];
                  ensembleResults[subModelType] = {
                    status: 'success',
                    metrics: individualMetrics[subModelType],
                  };
                } else {
                  ensembleResults[subModelType] = { status: 'failed', error: await subResponse.text() };
                }
              } catch (subError: any) {
                console.error(`[Ensemble] Error training ${subModelType}:`, subError);
                ensembleResults[subModelType] = { status: 'failed', error: subError.message };
              }
            }
            
            // 앙상블 예측 조합 (가중 평균)
            const weights = model.ensembleWeights as Record<string, number> || {};
            const successfulModels = Object.entries(ensembleResults).filter(([, r]: [string, any]) => r.status === 'success');
            
            if (successfulModels.length > 0) {
              const allMetricKeys = new Set<string>();
              for (const [mType] of successfulModels) {
                Object.keys(individualMetrics[mType] || {}).forEach(k => allMetricKeys.add(k));
              }
              
              let ensembleMetrics: Record<string, number> = {};
              for (const key of allMetricKeys) {
                ensembleMetrics[key] = 0;
              }
              
              let weightSum = 0;
              for (const [mType] of successfulModels) {
                const w = weights[mType] || (1 / successfulModels.length);
                weightSum += w;
                const m = individualMetrics[mType] || {};
                for (const key of allMetricKeys) {
                  ensembleMetrics[key] += (m[key] || 0) * w;
                }
              }
              
              if (weightSum > 0) {
                for (const key of allMetricKeys) {
                  ensembleMetrics[key] /= weightSum;
                }
              }
              
              console.log(`[Ensemble] Combined metrics:`, JSON.stringify(ensembleMetrics));
              
              // 가중 평균 예측 생성
              const maxLen = Math.max(...Object.values(individualPredictions).map(p => p.length));
              const ensemblePredictions: unknown[] = [];
              
              for (let i = 0; i < maxLen; i++) {
                let weightedSum = 0;
                let wSum = 0;
                for (const [mType] of successfulModels) {
                  const preds = individualPredictions[mType];
                  if (preds && preds[i] !== undefined) {
                    const w = weights[mType] || (1 / successfulModels.length);
                    const point = preds[i];
                    const val = point && typeof point === "object"
                      ? (point as any).forecast ?? (point as any).predicted ?? (point as any).value ?? (point as any).yhat
                      : point;
                    if (typeof val === 'number' && Number.isFinite(val)) {
                      weightedSum += val * w;
                      wSum += w;
                    }
                  }
                }
                if (wSum > 0) {
                  ensemblePredictions.push({
                    index: i,
                    predicted: weightedSum / wSum,
                    ensemble: true,
                  });
                }
              }
              
              await storage.updatePredictionModel(id, {
                status: "ready",
                trainedAt: new Date(),
                metrics: ensembleMetrics,
                predictions: ensemblePredictions,
                ensembleResults: {
                  individual: ensembleResults,
                  strategy: model.ensembleStrategy,
                  weights: weights,
                  modelCount: successfulModels.length,
                },
              });
            } else {
              throw new Error("All ensemble models failed to train");
            }
            return; // 앙상블 처리 완료
          }
          
          if (anomalyModels.includes(modelType)) {
            // 이상치 탐지 모델 - /advanced/anomaly-detection 사용
            endpoint = `${pythonStatsUrl}/advanced/anomaly-detection`;
            const mappedMethod = anomalyMethodMap[modelType] || 'iforest';
            requestBody = {
              type: modelType,
              dataset_id: model.datasetId,
              params: {
                method: mappedMethod,
                contamination: 0.1,
                feature_cols: model.featureColumns?.length ? model.featureColumns : null,
              },
            };
          } else if (clusteringModels.includes(modelType)) {
            // 클러스터링 모델 - /customer/segments 사용
            endpoint = `${pythonStatsUrl}/customer/segments`;
            requestBody = {
              data: dataset.data,
              feature_columns: model.featureColumns?.length ? model.featureColumns : [model.targetColumn],
              method: modelType,
              n_clusters: modelType === 'kmeans' ? 3 : 4,
            };
          } else if (customerModels.includes(modelType)) {
            // 고객 분석 모델
            endpoint = `${pythonStatsUrl}${customerEndpointMap[modelType]}`;
            if (modelType === 'rfm') {
              requestBody = {
                dataset_id: model.datasetId,
                customer_id_col: model.targetColumn,
                purchase_date_col: model.featureColumns?.[0] || 'purchase_date',
                amount_col: model.featureColumns?.[1] || 'amount',
                n_clusters: 6,
                find_optimal: true,
              };
            } else if (modelType === 'did') {
              requestBody = {
                dataset_id: model.datasetId,
                params: {
                  treatment_col: model.targetColumn,
                  time_col: model.featureColumns?.[0] || 'period',
                  outcome_col: model.featureColumns?.[1] || 'outcome',
                },
              };
            } else {
              requestBody = {
                dataset_id: model.datasetId,
              };
            }
          } else if (survivalModels.includes(modelType)) {
            // 생존 분석 모델 (Time-to-Event)
            const survivalEndpointMap: Record<string, string> = {
              'kaplan_meier': '/survival/kaplan-meier',
              'cox_ph': '/survival/cox',
              'weibull': '/survival/weibull',
              'weibull_aft': '/survival/weibull-aft',
              'churn_risk': '/survival/churn-risk',
              'next_purchase': '/survival/next-purchase-probability',
              'customer_transition': '/survival/customer-transition',
              'time_to_event': '/survival/predict',
              'hazard_curves': '/survival/hazard-curves',
            };
            
            endpoint = `${pythonStatsUrl}${survivalEndpointMap[modelType]}`;
            
            // 분석 유형별 요청 본문 구성
            if (modelType === 'customer_transition') {
              requestBody = {
                data: dataset.data,
                customer_col: model.targetColumn,
                segment_col: model.featureColumns?.[0] || 'segment',
                period_col: model.featureColumns?.[1] || 'period',
                from_period: String(model.featureColumns?.[2] || '202301'),
                to_period: String(model.featureColumns?.[3] || '202312'),
              };
            } else if (modelType === 'hazard_curves' || modelType === 'time_to_event') {
              requestBody = {
                data: dataset.data,
                duration_col: model.targetColumn,
                event_col: model.featureColumns?.[0] || 'event',
                model_type: 'weibull',
                max_time: 365,
                n_points: 100,
              };
            } else {
              // 기본 생존 분석 요청 (Kaplan-Meier, Cox, Weibull, etc.)
              const groupCol = model.featureColumns?.find(col => 
                col.toLowerCase().includes('group') || col.toLowerCase().includes('segment')
              );
              requestBody = {
                data: dataset.data,
                duration_col: model.targetColumn,
                event_col: model.featureColumns?.[0] || 'event',
                covariate_cols: model.featureColumns?.slice(1)?.filter(c => c !== groupCol) || [],
                group_col: groupCol || null,
                confidence_interval: 0.95,
              };
            }
          } else if (deeplearningModels.includes(modelType)) {
            // 딥러닝 모델
            if (modelType === 'cnn_pattern') {
              endpoint = `${pythonStatsUrl}/advanced/cnn-pattern`;
              requestBody = {
                type: modelType,
                dataset_id: model.datasetId,
                params: {
                  value_col: model.targetColumn,
                  target_col: model.featureColumns?.[0] || null,
                  task: 'classification',
                  sequence_length: 10,
                  epochs: 20,
                },
              };
            } else {
              // feature_importance
              endpoint = `${pythonStatsUrl}/advanced/feature-importance`;
              requestBody = {
                type: modelType,
                dataset_id: model.datasetId,
                params: {
                  target_col: model.targetColumn,
                  feature_cols: model.featureColumns || [],
                },
              };
            }
          } else if (timeseriesModels.includes(modelType)) {
            // 시계열 예측 모델 - 각 알고리즘에 맞는 엔드포인트 사용
            const forecast = await forecastRequest(modelType);
            endpoint = forecast.endpoint;
            requestBody = forecast.body;
          } else {
            // ML 회귀/분류 모델 - /advanced/xgboost 사용 (XGBoost 기반 통합 엔드포인트)
            // 지원: xgboost, lightgbm, random_forest, gradient_boosting, linear, ridge, lasso, elasticnet, svr, mlp
            endpoint = `${pythonStatsUrl}/advanced/xgboost`;
            requestBody = {
              type: modelType,
              dataset_id: model.datasetId,
              params: {
                target_col: model.targetColumn,
                feature_cols: model.featureColumns?.length ? model.featureColumns : null,
                task: 'regression',
                test_size: 0.2,
              },
            };
          }

          console.log(`[Prediction] Training ${modelType} model via ${endpoint}`);
          
          const response = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(requestBody),
            signal: AbortSignal.timeout(180_000),
          });

          if (response.ok) {
            const result = await response.json();
            console.log(`[Prediction] ${modelType} result keys:`, Object.keys(result));
            if (result.metrics) console.log(`[Prediction] metrics:`, JSON.stringify(result.metrics));
            if (result.performance) console.log(`[Prediction] performance:`, JSON.stringify(result.performance));
            if (result.predictions) console.log(`[Prediction] predictions count:`, Array.isArray(result.predictions) ? result.predictions.length : 'not array');
            if (result.forecast) console.log(`[Prediction] forecast count:`, Array.isArray(result.forecast) ? result.forecast.length : 'not array');
            
            if (result.success === false || result.error) {
              console.error(`[Prediction] API returned error for ${modelType}:`, result.error);
              throw new Error(result.error || 'Python Stats API returned failure');
            }
            
            // 모델 유형에 따른 결과 파싱
            let metrics: Record<string, number> = {};
            let predictions: unknown[] = [];
            
            if (anomalyModels.includes(modelType)) {
              metrics = {
                threshold: result.threshold || 0,
                anomaly_count: result.anomaly_count || 0,
                contamination: result.contamination || 0.05,
              };
              predictions = result.predictions || result.results || [];
            } else if (clusteringModels.includes(modelType)) {
              metrics = {
                n_clusters: result.n_clusters || 0,
                silhouette: result.silhouette_score || 0,
                inertia: result.inertia || 0,
              };
              predictions = result.cluster_assignments || result.results || [];
            } else if (customerModels.includes(modelType)) {
              if (modelType === 'rfm') {
                metrics = {
                  n_customers: result.rfm_analysis?.n_customers || 0,
                  n_clusters: result.clustering?.n_clusters || 0,
                  silhouette: result.clustering?.silhouette_score || 0,
                };
                predictions = result.clustering?.cluster_profiles || result.rfm_analysis?.rfm_data || [];
              } else if (modelType === 'customer_patterns') {
                metrics = {
                  total_patterns: Object.keys(result).filter(k => k.includes('patterns')).length,
                };
                predictions = [result];
              } else if (modelType === 'did') {
                metrics = {
                  did_effect: result.did_effect || 0,
                  p_value: result.p_value || 0,
                };
                predictions = result.results || [];
              } else {
                metrics = {};
                predictions = [result];
              }
            } else if (deeplearningModels.includes(modelType)) {
              if (modelType === 'cnn_pattern') {
                metrics = {
                  accuracy: result.accuracy || 0,
                  loss: result.loss || 0,
                  epochs: result.epochs || 0,
                };
                predictions = result.predictions || [];
              } else {
                metrics = {
                  n_features: result.feature_importance?.length || 0,
                };
                predictions = result.feature_importance || [];
              }
            } else if (timeseriesModels.includes(modelType)) {
              const perf = result.performance || {};
              metrics = {
                rmse: perf.rmse ?? undefined,
                mae: perf.mae ?? undefined,
                mape: perf.mape ?? undefined,
                aic: perf.aic ?? undefined,
                bic: perf.bic ?? undefined,
              };
              Object.keys(metrics).forEach(k => { if (metrics[k] === undefined) delete metrics[k]; });
              const rawForecast = result.forecast || result.predictions || [];
              if (!Array.isArray(rawForecast) || rawForecast.length === 0) throw new Error("예측 결과가 비어 있습니다.");
              predictions = rawForecast.map((f: any, idx: number) => ({
                index: f.date ?? f.ds ?? f.period ?? idx,
                predicted: f.forecast ?? f.yhat ?? f.predicted ?? f.value,
                upper: f.upper_bound ?? f.yhat_upper ?? f.upper ?? undefined,
                lower: f.lower_bound ?? f.yhat_lower ?? f.lower ?? undefined,
              }));
              if (predictions.some((point) => !Number.isFinite((point as { predicted: number }).predicted))) throw new Error("예측 결과에 유효하지 않은 수치가 있습니다.");
            } else {
              const rawMetrics = result.metrics || result.performance || {};
              metrics = {};
              if (rawMetrics.rmse !== undefined || rawMetrics.test_rmse !== undefined)
                metrics.rmse = rawMetrics.rmse ?? rawMetrics.test_rmse;
              if (rawMetrics.mae !== undefined || rawMetrics.test_mae !== undefined)
                metrics.mae = rawMetrics.mae ?? rawMetrics.test_mae;
              if (rawMetrics.r2 !== undefined || rawMetrics.test_r2 !== undefined || rawMetrics.r2_score !== undefined)
                metrics.r2 = rawMetrics.r2 ?? rawMetrics.test_r2 ?? rawMetrics.r2_score;
              if (rawMetrics.mape !== undefined) metrics.mape = rawMetrics.mape;
              if (rawMetrics.mse !== undefined) metrics.mse = rawMetrics.mse;
              if (rawMetrics.accuracy !== undefined || rawMetrics.test_accuracy !== undefined)
                metrics.accuracy = rawMetrics.accuracy ?? rawMetrics.test_accuracy;
              if (rawMetrics.train_r2 !== undefined) metrics.train_r2 = rawMetrics.train_r2;
              if (rawMetrics.train_accuracy !== undefined) metrics.train_accuracy = rawMetrics.train_accuracy;
              if (rawMetrics.f1_score !== undefined) metrics.f1_score = rawMetrics.f1_score;
              if (rawMetrics.precision !== undefined) metrics.precision = rawMetrics.precision;
              if (rawMetrics.recall !== undefined) metrics.recall = rawMetrics.recall;
              predictions = result.forecast || result.predictions || [];
            }
            
            console.log(`[Prediction] Saving ${modelType} - metrics:`, JSON.stringify(metrics), `predictions count:`, Array.isArray(predictions) ? predictions.length : 0);
            
            await storage.updatePredictionModel(id, {
              status: "ready",
              trainedAt: new Date(),
              metrics,
              predictions,
            });
          } else {
            const errorText = await response.text();
            throw new Error(`Training failed: ${errorText}`);
          }
        } catch (error: any) {
          console.error('[Prediction] Training error:', error);
          // 학습 실패 시 실패 상태로 업데이트
          await storage.updatePredictionModel(id, {
            status: "failed",
            trainedAt: null,
            metrics: null,
            predictions: null,
            errorMessage: error.message || "모델 학습에 실패했습니다. Python Stats API가 실행 중인지 확인해주세요.",
          });
        }
      }, 3000);

      res.json({ success: true, message: "모델 학습 시작" });
    } catch (error: any) {
      console.error('[Prediction Models] Train error:', error);
      res.status(500).json({ error: error.message || "Failed to train prediction model" });
    }
  });

  // 예측 모델 삭제
  app.delete("/api/prediction-models/:id", async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deletePredictionModel(id);
      res.json({ success: true });
    } catch (error: any) {
      console.error('[Prediction Models] Delete error:', error);
      res.status(500).json({ error: error.message || "Failed to delete prediction model" });
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // T003: 시계열 RAG 컨텍스트 — 예측 전 유사 과거 패턴 검색
  // 공식: finalScore = α·유사도 + β·최신성 + γ·계절성
  // ═══════════════════════════════════════════════════════════════════════════
  app.post("/api/prediction-models/timeseries-rag-context", async (req, res) => {
    try {
      const { query, datasetId, targetMonth, topK = 5 } = req.body;
      if (!query) return res.status(400).json({ error: "query 필드가 필요합니다" });

      // 1. 시간 인식 검색 (α·유사도 + β·최신성 + γ·계절성)
      const patterns = await vectorStore.searchTimeSeriesPatterns(
        query,
        Number(topK),
        targetMonth ? Number(targetMonth) : undefined,
        datasetId || undefined,
      );

      if (patterns.length === 0) {
        return res.json({ patterns: [], llmContext: null, message: "인덱싱된 시계열 패턴이 없습니다." });
      }

      // 2. 유사 패턴 요약을 LLM 컨텍스트로 조합
      const patternSummary = patterns
        .map((p, i) =>
          `[패턴 ${i + 1}] 기간: ${(p.metadata as any).temporalStart ?? '?'} ~ ${(p.metadata as any).temporalEnd ?? '?'}\n` +
          `점수: ${(p.similarity ?? 0).toFixed(3)} | 추세: ${(p.metadata as any).trendDirection ?? '알 수 없음'}\n` +
          `${p.content}`
        )
        .join('\n\n');

      // 3. LLM 해석 생성
      let llmContext: string | null = null;
      try {
        const { generateChat } = await import('../ai-client');
        const { getReasoningModel } = await import('../model-selector');
        const model = await getReasoningModel();
        llmContext = await generateChat({
          model,
          messages: [
            {
              role: 'system' as const,
              content: '당신은 시계열 데이터 분석 전문가입니다. 유사한 과거 패턴을 분석하여 현재 예측에 도움이 되는 통찰을 3~5문장으로 한국어로 제공하세요.',
            },
            {
              role: 'user' as const,
              content: `현재 예측 쿼리: "${query}"\n\n유사 과거 패턴:\n${patternSummary}\n\n이 과거 패턴들이 현재 예측에 어떤 시사점을 주는지 분석해 주세요.`,
            },
          ],
          temperature: 0.4,
          max_tokens: 300,
        });
      } catch (llmErr) {
        console.warn('[TS-RAG] LLM 해석 생성 실패 (패턴 검색 결과만 반환):', llmErr);
      }

      res.json({
        patterns: patterns.map(p => ({
          content: p.content,
          similarity: p.similarity,
          temporalStart: (p.metadata as any).temporalStart,
          temporalEnd: (p.metadata as any).temporalEnd,
          trendDirection: (p.metadata as any).trendDirection,
          valueColumn: (p.metadata as any).valueColumn,
          seasonalPeriod: (p.metadata as any).seasonalPeriod,
        })),
        llmContext,
        weights: { alpha: process.env.TS_RAG_ALPHA || '0.5', beta: process.env.TS_RAG_BETA || '0.3', gamma: process.env.TS_RAG_GAMMA || '0.2' },
      });
    } catch (error: any) {
      console.error('[TS-RAG Context] Error:', error);
      res.status(500).json({ error: error.message || "시계열 RAG 컨텍스트 검색 실패" });
    }
  });

  // 데이터 특성 분석 및 앙상블 조합 추천 API
  app.post("/api/prediction-models/recommend-ensemble", async (req, res) => {
    try {
      const { datasetId, targetColumn } = req.body;
      
      if (!datasetId) {
        return res.status(400).json({ error: "Dataset ID is required" });
      }
      
      const dataset = await storage.getAnalysisDataset(datasetId);
      if (!dataset || !dataset.data) {
        return res.status(404).json({ error: "Dataset not found" });
      }
      
      const data = dataset.data as Record<string, unknown>[];
      if (data.length === 0) {
        return res.status(400).json({ error: "Dataset is empty" });
      }
      
      // 데이터 특성 분석
      const columns = Object.keys(data[0]);
      const numericColumns: string[] = [];
      const categoricalColumns: string[] = [];
      const dateColumns: string[] = [];
      
      for (const col of columns) {
        const sample = data.slice(0, 100).map(row => row[col]).filter(v => v !== null && v !== undefined);
        if (sample.length === 0) continue;
        
        const numericCount = sample.filter(v => typeof v === 'number' || (!isNaN(Number(v)) && v !== '')).length;
        const datePatterns = sample.filter(v => {
          if (typeof v !== 'string') return false;
          return /^\d{4}[-/]\d{2}[-/]\d{2}/.test(v) || /^\d{2}[-/]\d{2}[-/]\d{4}/.test(v);
        }).length;
        
        if (datePatterns > sample.length * 0.5) {
          dateColumns.push(col);
        } else if (numericCount > sample.length * 0.8) {
          numericColumns.push(col);
        } else {
          categoricalColumns.push(col);
        }
      }
      
      // 데이터 특성 계산
      const rowCount = data.length;
      const hasTimeSeries = dateColumns.length > 0;
      const numericRatio = numericColumns.length / columns.length;
      const categoricalRatio = categoricalColumns.length / columns.length;
      
      // 타겟 컬럼 특성 분석
      let targetType = 'numeric';
      if (targetColumn) {
        const targetSample = data.slice(0, 100).map(row => row[targetColumn]).filter(v => v !== null && v !== undefined);
        const uniqueValues = new Set(targetSample);
        if (uniqueValues.size < 10 && targetSample.length > 50) {
          targetType = 'categorical';
        }
      }
      
      // 앙상블 조합 추천 로직
      const recommendations: Array<{
        name: string;
        models: string[];
        strategy: string;
        weights: Record<string, number>;
        confidence: number;
        reason: string;
      }> = [];
      
      // 시계열 데이터인 경우
      if (hasTimeSeries && rowCount > 50) {
        recommendations.push({
          name: "시계열 하이브리드 (ARIMA + Prophet)",
          models: ["arima", "prophet"],
          strategy: "weighted",
          weights: { arima: 0.5, prophet: 0.5 },
          confidence: 0.85,
          reason: "날짜 컬럼이 감지되어 시계열 특화 모델 조합을 추천합니다. ARIMA는 추세/계절성, Prophet은 이벤트/휴일 효과를 잘 포착합니다."
        });
        
        recommendations.push({
          name: "계절성 시계열 앙상블 (SARIMA + Prophet)",
          models: ["sarima", "prophet"],
          strategy: "weighted",
          weights: { sarima: 0.55, prophet: 0.45 },
          confidence: 0.87,
          reason: "SARIMA는 주기적 계절 패턴을 명시적으로 모델링하여 월별/분기별 반복 패턴 예측에 탁월합니다."
        });
        
        if (rowCount > 200) {
          recommendations.push({
            name: "딥러닝 시계열 앙상블 (ARIMA + LSTM)",
            models: ["arima", "lstm"],
            strategy: "weighted",
            weights: { arima: 0.4, lstm: 0.6 },
            confidence: 0.82,
            reason: "충분한 데이터(200+ rows)로 LSTM 딥러닝 모델과 ARIMA를 조합하면 복잡한 패턴을 더 잘 학습합니다."
          });
          
          recommendations.push({
            name: "CNN-LSTM 하이브리드 시계열",
            models: ["cnn", "lstm"],
            strategy: "weighted",
            weights: { cnn: 0.5, lstm: 0.5 },
            confidence: 0.80,
            reason: "CNN이 지역 패턴을 추출하고 LSTM이 장기 의존성을 학습합니다. 복잡한 시계열에 효과적입니다."
          });
        }
        
        if (rowCount > 500) {
          recommendations.push({
            name: "멀티 딥러닝 앙상블 (LSTM + GRU + TCN)",
            models: ["lstm", "gru", "tcn"],
            strategy: "stacking",
            weights: { lstm: 0.35, gru: 0.35, tcn: 0.30 },
            confidence: 0.85,
            reason: "대용량 시계열 데이터(500+ rows)에 다양한 딥러닝 아키텍처를 스태킹하여 최고 성능을 달성합니다."
          });
          
          recommendations.push({
            name: "Transformer 기반 시계열 앙상블",
            models: ["transformer", "lstm"],
            strategy: "weighted",
            weights: { transformer: 0.6, lstm: 0.4 },
            confidence: 0.83,
            reason: "Self-Attention 메커니즘으로 장거리 의존성을 효과적으로 모델링합니다."
          });
        }
      }
      
      // 숫자형 변수가 많은 경우
      if (numericRatio > 0.6 && rowCount > 100) {
        recommendations.push({
          name: "부스팅 앙상블 (XGBoost + LightGBM)",
          models: ["xgboost", "lightgbm"],
          strategy: "average",
          weights: { xgboost: 0.5, lightgbm: 0.5 },
          confidence: 0.88,
          reason: "수치형 데이터가 풍부하여 그래디언트 부스팅 앙상블이 효과적입니다. XGBoost와 LightGBM의 상호 보완적 특성을 활용합니다."
        });
        
        recommendations.push({
          name: "스태킹 앙상블 (XGBoost + RF + Ridge)",
          models: ["xgboost", "random_forest", "ridge"],
          strategy: "stacking",
          weights: { xgboost: 0.4, random_forest: 0.35, ridge: 0.25 },
          confidence: 0.90,
          reason: "다양한 모델 유형(부스팅, 배깅, 선형)을 스태킹하여 과적합을 방지하고 일반화 성능을 높입니다."
        });
        
        if (rowCount > 300) {
          recommendations.push({
            name: "DNN 기반 회귀 앙상블 (DNN + XGBoost)",
            models: ["dnn", "xgboost"],
            strategy: "weighted",
            weights: { dnn: 0.55, xgboost: 0.45 },
            confidence: 0.84,
            reason: "Deep Neural Network가 복잡한 비선형 관계를 학습하고 XGBoost가 안정성을 보완합니다."
          });
          
          recommendations.push({
            name: "멀티 신경망 앙상블 (DNN + MLP + Ridge)",
            models: ["dnn", "mlp", "ridge"],
            strategy: "stacking",
            weights: { dnn: 0.45, mlp: 0.35, ridge: 0.20 },
            confidence: 0.82,
            reason: "다양한 신경망 아키텍처와 선형 모델을 조합하여 견고한 예측을 제공합니다."
          });
        }
      }
      
      // 범주형 변수가 많은 경우
      if (categoricalRatio > 0.4) {
        recommendations.push({
          name: "트리 기반 앙상블 (RF + GBM)",
          models: ["random_forest", "gradient_boosting"],
          strategy: "weighted",
          weights: { random_forest: 0.55, gradient_boosting: 0.45 },
          confidence: 0.83,
          reason: "범주형 변수가 많아 트리 기반 모델이 적합합니다. Random Forest의 안정성과 GBM의 정확도를 결합합니다."
        });
      }
      
      // 데이터가 적은 경우
      if (rowCount < 100) {
        recommendations.push({
          name: "정규화 앙상블 (Ridge + Lasso + ElasticNet)",
          models: ["ridge", "lasso", "elasticnet"],
          strategy: "average",
          weights: { ridge: 0.4, lasso: 0.3, elasticnet: 0.3 },
          confidence: 0.75,
          reason: "데이터가 적어 과적합 방지가 중요합니다. 정규화 모델 조합으로 안정적인 예측을 제공합니다."
        });
      }
      
      // 범용 추천
      recommendations.push({
        name: "AutoML 앙상블 (Auto + XGBoost)",
        models: ["auto", "xgboost"],
        strategy: "blending",
        weights: { auto: 0.5, xgboost: 0.5 },
        confidence: 0.80,
        reason: "AutoML이 최적 모델을 탐색하고 XGBoost로 보완하는 범용적인 조합입니다."
      });
      
      // 음성/신호 처리에 적합한 TDNN 추천
      if (hasTimeSeries && rowCount > 300) {
        recommendations.push({
          name: "TDNN 기반 시계열 앙상블 (TDNN + CNN)",
          models: ["tdnn", "cnn"],
          strategy: "weighted",
          weights: { tdnn: 0.55, cnn: 0.45 },
          confidence: 0.78,
          reason: "Time Delay Neural Network는 시간 지연 패턴 인식에 특화되어 신호/음성 데이터 분석에 효과적입니다."
        });
      }
      
      // 신뢰도 순으로 정렬
      recommendations.sort((a, b) => b.confidence - a.confidence);
      
      res.json({
        datasetAnalysis: {
          rowCount,
          columnCount: columns.length,
          numericColumns: numericColumns.length,
          categoricalColumns: categoricalColumns.length,
          dateColumns: dateColumns.length,
          hasTimeSeries,
          targetType,
          features: {
            numeric: numericColumns.slice(0, 10),
            categorical: categoricalColumns.slice(0, 10),
            date: dateColumns
          }
        },
        recommendations: recommendations.slice(0, 5)
      });
    } catch (error: any) {
      console.error('[Ensemble Recommendation] Error:', error);
      res.status(500).json({ error: error.message || "Failed to analyze dataset" });
    }
  });

  // ==================== 리포트 내보내기 API ====================
  
  // Excel 내보내기
  app.post("/api/export/excel", async (req, res) => {
    try {
      const { datasetId, query, columns } = req.body;
      
      let data: Record<string, unknown>[] = [];
      
      if (datasetId) {
        const dataset = await storage.getAnalysisDataset(datasetId);
        if (dataset) {
          data = dataset.data as Record<string, unknown>[];
        }
      }

      // CSV 형식으로 변환 (Excel 호환)
      if (data.length === 0) {
        return res.status(400).json({ error: "No data to export" });
      }

      const headers = columns || Object.keys(data[0]);
      const csvRows = [headers.join(",")];
      
      for (const row of data) {
        const values = headers.map((h: string) => {
          const val = row[h];
          if (val === null || val === undefined) return "";
          if (typeof val === "string" && val.includes(",")) return `"${val}"`;
          return String(val);
        });
        csvRows.push(values.join(","));
      }

      const csv = csvRows.join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename=export_${Date.now()}.csv`);
      res.send("\uFEFF" + csv); // BOM for Excel Korean support
    } catch (error: any) {
      console.error('[Export Excel] Error:', error);
      res.status(500).json({ error: error.message || "Failed to export" });
    }
  });

  // PDF 리포트 내보내기 (HTML로 대체)
  app.post("/api/export/pdf", async (req, res) => {
    try {
      const { title, content, charts } = req.body;

      // HTML 리포트 생성 (브라우저에서 PDF로 인쇄 가능)
      const html = `
<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <title>${title || "분석 리포트"}</title>
  <style>
    body { font-family: 'Malgun Gothic', sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; }
    h1 { color: #333; border-bottom: 2px solid #333; padding-bottom: 10px; }
    .section { margin: 20px 0; }
    .chart { margin: 20px 0; padding: 10px; border: 1px solid #ddd; background: #f9f9f9; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th, td { border: 1px solid #ddd; padding: 8px; text-align: left; }
    th { background: #f5f5f5; }
    @media print { body { max-width: 100%; } }
  </style>
</head>
<body>
  <h1>${title || "분석 리포트"}</h1>
  <div class="section">
    <p>생성일: ${new Date().toLocaleDateString("ko-KR")}</p>
    ${content || ""}
  </div>
</body>
</html>`;

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename=report_${Date.now()}.html`);
      res.send(html);
    } catch (error: any) {
      console.error('[Export PDF] Error:', error);
      res.status(500).json({ error: error.message || "Failed to export" });
    }
  });

  // ==================== 실시간 분석 API (SSE) ====================
  
  // 실시간 데이터셋 모니터링
  app.get("/api/realtime/dataset/:id", async (req, res) => {
    const { id } = req.params;
    
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("Access-Control-Allow-Origin", "*");
    
    const sendUpdate = async () => {
      try {
        const dataset = await storage.getAnalysisDataset(id);
        if (dataset) {
          const data = dataset.data as Record<string, unknown>[];
          const summary = {
            rowCount: data.length,
            updatedAt: new Date().toISOString(),
            // 간단한 집계
            stats: {} as Record<string, { sum: number; avg: number; count: number }>,
          };
          
          // 숫자형 컬럼 집계
          for (const col of dataset.columns) {
            const values = data.map(r => Number(r[col])).filter(v => !isNaN(v));
            if (values.length > 0) {
              const sum = values.reduce((a, b) => a + b, 0);
              summary.stats[col] = {
                sum: Math.round(sum * 100) / 100,
                avg: Math.round((sum / values.length) * 100) / 100,
                count: values.length,
              };
            }
          }
          
          res.write(`data: ${JSON.stringify(summary)}\n\n`);
        }
      } catch (error) {
        console.error('[Realtime] Error:', error);
      }
    };

    // 초기 데이터 전송
    await sendUpdate();

    // 5초마다 업데이트 전송
    const interval = setInterval(sendUpdate, 5000);

    req.on("close", () => {
      clearInterval(interval);
    });
  });

  // 실시간 시스템 상태 모니터링
}
