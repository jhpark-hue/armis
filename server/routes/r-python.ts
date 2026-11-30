import { knowledgeTransportAllowed } from "../knowledge-access";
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
import { isPythonStatsApiAvailable } from "../python-stats-state";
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

export async function registerRPythonRoutes(app: Express): Promise<void> {
  app.get("/api/r/health", async (req, res) => {
    try {
      const { rStatsApi } = await import('../r-stats-api-client');
      const isAvailable = await rStatsApi.checkHealth();
      res.json({ 
        available: isAvailable,
        message: isAvailable ? 'R API server is running' : 'R API server is not available'
      });
    } catch (error: any) {
      res.json({ available: false, message: error.message });
    }
  });

  // R Time Series Analysis
  app.post("/api/r/timeseries/:method", async (req, res) => {
    try {
      const { method } = req.params;
      const { rStatsApi, validateRAnalysisRequest } = await import('../r-stats-api-client');
      
      // Input validation
      const validation = validateRAnalysisRequest(req.body, ['data', 'date_column', 'value_column']);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      
      let result;
      switch (method) {
        case 'arima':
          result = await rStatsApi.arimaAnalysis(req.body);
          break;
        case 'decomposition':
          result = await rStatsApi.decomposition(req.body);
          break;
        case 'forecast':
          result = await rStatsApi.forecast(req.body);
          break;
        case 'seasonal':
          result = await rStatsApi.seasonalAnalysis(req.body);
          break;
        default:
          return res.status(400).json({ error: `Unknown time series method: ${method}` });
      }
      
      if (!result.success) {
        return res.status(400).json(result);
      }
      res.json(result);
    } catch (error: any) {
      console.error('[R Time Series] Error:', error);
      res.status(500).json({ error: error.message || 'Time series analysis failed' });
    }
  });

  // R Bayesian Analysis
  app.post("/api/r/bayesian/:method", async (req, res) => {
    try {
      const { method } = req.params;
      const { rStatsApi, validateRAnalysisRequest } = await import('../r-stats-api-client');
      
      // Input validation based on method
      let validation;
      if (method === 'regression') {
        validation = validateRAnalysisRequest(req.body, ['data', 'target']);
      } else if (method === 'posterior') {
        validation = validateRAnalysisRequest(req.body, ['samples']);
      } else {
        validation = validateRAnalysisRequest(req.body, ['data']);
      }
      
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      
      let result;
      switch (method) {
        case 'regression':
          result = await rStatsApi.bayesianRegression(req.body);
          break;
        case 'inference':
          result = await rStatsApi.bayesianInference(req.body);
          break;
        case 'posterior':
          result = await rStatsApi.posteriorAnalysis(req.body);
          break;
        default:
          return res.status(400).json({ error: `Unknown Bayesian method: ${method}` });
      }
      
      if (!result.success) {
        return res.status(400).json(result);
      }
      res.json(result);
    } catch (error: any) {
      console.error('[R Bayesian] Error:', error);
      res.status(500).json({ error: error.message || 'Bayesian analysis failed' });
    }
  });

  // R Visualization (ggplot2)
  app.post("/api/r/viz/:type", async (req, res) => {
    try {
      const { type } = req.params;
      const { rStatsApi, validateRAnalysisRequest } = await import('../r-stats-api-client');
      
      // Input validation based on viz type
      let validation;
      if (type === 'plot') {
        validation = validateRAnalysisRequest(req.body, ['data', 'x', 'plot_type']);
      } else if (type === 'heatmap') {
        validation = validateRAnalysisRequest(req.body, ['data', 'x', 'y', 'fill']);
      } else if (type === 'distribution') {
        validation = validateRAnalysisRequest(req.body, ['data', 'variable']);
      } else {
        validation = validateRAnalysisRequest(req.body, ['data']);
      }
      
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      
      let result;
      switch (type) {
        case 'plot':
          result = await rStatsApi.createPlot(req.body);
          break;
        case 'heatmap':
          result = await rStatsApi.createHeatmap(req.body);
          break;
        case 'distribution':
          result = await rStatsApi.createDistributionPlot(req.body);
          break;
        case 'correlation':
          result = await rStatsApi.createCorrelationPlot(req.body);
          break;
        default:
          return res.status(400).json({ error: `Unknown visualization type: ${type}` });
      }
      
      if (!result.success) {
        return res.status(400).json(result);
      }
      res.json(result);
    } catch (error: any) {
      console.error('[R Visualization] Error:', error);
      res.status(500).json({ error: error.message || 'Visualization failed' });
    }
  });

  // R Machine Learning
  app.post("/api/r/ml/:method", async (req, res) => {
    try {
      const { method } = req.params;
      const { rStatsApi, validateRAnalysisRequest } = await import('../r-stats-api-client');
      
      // Input validation - all ML methods need data and target
      const validation = validateRAnalysisRequest(req.body, ['data', 'target']);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      
      let result;
      switch (method) {
        case 'random-forest':
          result = await rStatsApi.randomForest(req.body);
          break;
        case 'xgboost':
          result = await rStatsApi.xgboost(req.body);
          break;
        case 'feature-importance':
          result = await rStatsApi.featureImportance(req.body);
          break;
        default:
          return res.status(400).json({ error: `Unknown ML method: ${method}` });
      }
      
      if (!result.success) {
        return res.status(400).json(result);
      }
      res.json(result);
    } catch (error: any) {
      console.error('[R ML] Error:', error);
      res.status(500).json({ error: error.message || 'ML analysis failed' });
    }
  });

  // R Ensemble Analysis
  app.post("/api/r/ensemble/analyze", async (req, res) => {
    try {
      const { rStatsApi, validateRAnalysisRequest } = await import('../r-stats-api-client');
      
      // Input validation
      const validation = validateRAnalysisRequest(req.body, ['data', 'target']);
      if (!validation.valid) {
        return res.status(400).json({ error: validation.error });
      }
      
      const result = await rStatsApi.ensembleAnalysis(req.body);
      
      if (!result.success) {
        return res.status(400).json(result);
      }
      res.json(result);
    } catch (error: any) {
      console.error('[R Ensemble] Error:', error);
      res.status(500).json({ error: error.message || 'Ensemble analysis failed' });
    }
  });

  // R Analysis with Dataset ID (fetches data from database) - with Python fallback
  app.post("/api/r/analyze", async (req, res) => {
    try {
      const { datasetId, analysisType, options } = req.body;
      
      if (!datasetId || !analysisType) {
        return res.status(400).json({ error: "datasetId and analysisType are required" });
      }

      const dataset = await storage.getAnalysisDataset(datasetId);
      if (!dataset) {
        return res.status(404).json({ error: "Dataset not found" });
      }

      // Convert dataset to records format
      const columns = (dataset.columns as string[]) || [];
      const dataArray = (dataset.data as any[][]) || [];
      const data = dataArray.map(row => {
        const obj: any = {};
        columns.forEach((col, idx) => {
          obj[col] = row[idx];
        });
        return obj;
      });

      const { rStatsApi, analyzeWithFallback } = await import('../r-stats-api-client');
      
      // Check R API health first
      const rAvailable = await rStatsApi.checkHealth();
      
      // Prepare typed options for R analysis
      const lowerType = analysisType.toLowerCase();
      let result: any = null;
      
      // Try R analysis first if available
      if (rAvailable) {
        try {
          if (lowerType.includes('arima') || lowerType.includes('시계열')) {
            result = await rStatsApi.arimaAnalysis({
              data,
              date_column: options?.date_column || columns[0],
              value_column: options?.value_column || columns[1],
              forecast_periods: options?.forecast_periods || 12
            });
          } else if (lowerType.includes('forecast') || lowerType.includes('예측')) {
            result = await rStatsApi.forecast({
              data,
              date_column: options?.date_column || columns[0],
              value_column: options?.value_column || columns[1],
              method: options?.method || 'arima',
              periods: options?.periods || 12
            });
          } else if (lowerType.includes('decomposition') || lowerType.includes('분해')) {
            result = await rStatsApi.decomposition({
              data,
              date_column: options?.date_column || columns[0],
              value_column: options?.value_column || columns[1],
              frequency: options?.frequency || 12
            });
          } else if (lowerType.includes('bayesian') || lowerType.includes('베이지안')) {
            result = await rStatsApi.bayesianRegression({
              data,
              target: options?.target || columns[columns.length - 1],
              predictors: options?.predictors || columns.slice(0, -1)
            });
          } else if (lowerType.includes('random_forest') || lowerType.includes('랜덤') || lowerType.includes('포레스트')) {
            result = await rStatsApi.randomForest({
              data,
              target: options?.target || columns[columns.length - 1],
              predictors: options?.predictors,
              task: options?.task || 'classification'
            });
          } else if (lowerType.includes('xgboost') || lowerType.includes('xgb')) {
            result = await rStatsApi.xgboost({
              data,
              target: options?.target || columns[columns.length - 1],
              predictors: options?.predictors,
              task: options?.task || 'classification'
            });
          } else if (lowerType.includes('feature') || lowerType.includes('importance') || lowerType.includes('중요도')) {
            result = await rStatsApi.featureImportance({
              data,
              target: options?.target || columns[columns.length - 1]
            });
          } else if (lowerType.includes('correlation') || lowerType.includes('상관')) {
            result = await rStatsApi.createCorrelationPlot({
              data,
              method: options?.method || 'pearson',
              title: options?.title || 'Correlation Matrix'
            });
          } else if (lowerType.includes('distribution') || lowerType.includes('분포')) {
            result = await rStatsApi.createDistributionPlot({
              data,
              variable: options?.variable || columns[0],
              title: options?.title || 'Distribution'
            });
          }
        } catch (rError) {
          console.warn('[R Analysis] R analysis failed, will try Python fallback:', rError);
          result = null;
        }
      }
      
      // Fallback to Python if R failed or unavailable
      if (!result || !result.success) {
        console.log('[R Analysis] Attempting Python fallback for:', analysisType);
        
        try {
          const { runPythonAnalytics } = await import('../python-analytics-client');
          const pythonAvailable = isPythonStatsApiAvailable();
          
          if (!pythonAvailable) {
            return res.status(503).json({ 
              error: 'Both R and Python analysis services are unavailable',
              r_available: rAvailable,
              python_available: false
            });
          }
          
          // Map R analysis types to Python equivalents
          let pythonType: string | null = null;
          let pythonOptions: any = {};
          
          if (lowerType.includes('random_forest') || lowerType.includes('랜덤') || lowerType.includes('포레스트')) {
            pythonType = 'random_forest';
            pythonOptions = {
              type: 'random_forest',
              data,
              target_column: options?.target || columns[columns.length - 1],
              feature_columns: options?.predictors || columns.slice(0, -1),
              task: options?.task || 'classification'
            };
          } else if (lowerType.includes('xgboost') || lowerType.includes('xgb')) {
            pythonType = 'xgboost';
            pythonOptions = {
              type: 'xgboost',
              data,
              target_column: options?.target || columns[columns.length - 1],
              feature_columns: options?.predictors || columns.slice(0, -1),
              task: options?.task || 'classification'
            };
          } else if (lowerType.includes('arima') || lowerType.includes('forecast') || lowerType.includes('예측') || lowerType.includes('시계열')) {
            pythonType = 'timeseries';
            pythonOptions = {
              type: 'timeseries',
              data,
              dateColumn: options?.date_column || columns[0],
              valueColumns: [options?.value_column || columns[1]]
            };
          } else if (lowerType.includes('correlation') || lowerType.includes('상관')) {
            pythonType = 'correlation';
            pythonOptions = {
              type: 'correlation',
              data,
              features: columns.filter(c => typeof data[0]?.[c] === 'number')
            };
          } else if (lowerType.includes('clustering') || lowerType.includes('분류')) {
            pythonType = 'clustering';
            pythonOptions = {
              type: 'clustering',
              data,
              features: columns.filter(c => typeof data[0]?.[c] === 'number'),
              n_clusters: options?.n_clusters || 3
            };
          }
          
          if (pythonType) {
            result = await runPythonAnalytics(pythonOptions);
            if (result) {
              result.fallback_used = 'python';
            }
          } else {
            return res.status(400).json({ 
              error: `Unknown analysis type: ${analysisType}`,
              available_types: [
                'arima', 'forecast', 'decomposition', 'seasonal',
                'bayesian', 'random_forest', 'xgboost', 'feature_importance',
                'correlation', 'distribution'
              ]
            });
          }
        } catch (pythonError: any) {
          console.error('[R Analysis] Python fallback also failed:', pythonError);
          return res.status(500).json({ 
            error: 'Both R and Python analysis failed',
            details: pythonError.message
          });
        }
      }

      if (!result) {
        return res.status(400).json({ error: 'Analysis returned no result' });
      }
      
      if (!result.success && result.error) {
        return res.status(400).json(result);
      }
      
      res.json(result);
    } catch (error: any) {
      console.error('[R Analysis] Error:', error);
      res.status(500).json({ error: error.message || 'R analysis failed' });
    }
  });

  app.get("/api/graph-rag/stats", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (!knowledgeTransportAllowed(req)) return res.status(426).json({ error: "HTTPS 연결이 필요합니다." });
    try {
      const stats = await getGraphStats();
      res.json(stats);
    } catch (error: any) {
      console.error('[Graph RAG Stats] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get graph stats" });
    }
  });

  app.get("/api/graph-rag/data", requireAdmin, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (!knowledgeTransportAllowed(req)) return res.status(426).json({ error: "HTTPS 연결이 필요합니다." });
    try {
      const data = getGraphData();
      res.json(data);
    } catch (error: any) {
      console.error('[Graph RAG Data] Error:', error);
      res.status(500).json({ error: error.message || "Failed to get graph data" });
    }
  });

  // System Health Monitoring API
}
