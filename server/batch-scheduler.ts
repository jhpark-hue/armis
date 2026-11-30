import cron, { type ScheduledTask } from 'node-cron';
import { storage } from './storage';
import { analyzeDatasetMetadataAsync } from './dataset-analyzer';

interface BatchJob {
  name: string;
  schedule: string;
  enabled: boolean;
  lastRun?: Date;
  nextRun?: Date;
}

class BatchScheduler {
  private jobs: Map<string, ScheduledTask> = new Map();
  private jobConfigs: Map<string, BatchJob> = new Map();
  private jobHandlers: Map<string, () => Promise<void>> = new Map();

  constructor() {
    this.registerDefaultJobs();
  }

  private registerDefaultJobs() {
    this.registerJob({
      name: 'analyze_all_datasets',
      schedule: '0 2 * * *', // 매일 새벽 2시 실행
      enabled: true
    }, this.analyzeAllDatasetsMetadata.bind(this));
  }

  registerJob(config: BatchJob, handler: () => Promise<void>) {
    if (this.jobs.has(config.name)) {
      console.log(`[BatchScheduler] Job ${config.name} already registered, skipping`);
      return;
    }

    this.jobConfigs.set(config.name, config);
    this.jobHandlers.set(config.name, handler);

    if (!config.enabled) {
      console.log(`[BatchScheduler] Job ${config.name} is disabled, skipping registration`);
      return;
    }

    const task = cron.schedule(config.schedule, async () => {
      console.log(`[BatchScheduler] Running job: ${config.name}`);
      const startTime = Date.now();

      try {
        await handler();
        const duration = Date.now() - startTime;
        console.log(`[BatchScheduler] Job ${config.name} completed in ${duration}ms`);

        const jobConfig = this.jobConfigs.get(config.name);
        if (jobConfig) {
          jobConfig.lastRun = new Date();
          this.jobConfigs.set(config.name, jobConfig);
        }
      } catch (error) {
        console.error(`[BatchScheduler] Job ${config.name} failed:`, error);
      }
    });

    this.jobs.set(config.name, task);
    console.log(`[BatchScheduler] Registered job: ${config.name} with schedule: ${config.schedule}`);
  }

  start() {
    console.log('[BatchScheduler] Starting all jobs...');
    for (const [name, task] of this.jobs.entries()) {
      task.start();
      console.log(`[BatchScheduler] Started job: ${name}`);
    }
  }

  stop() {
    console.log('[BatchScheduler] Stopping all jobs...');
    for (const [name, task] of this.jobs.entries()) {
      task.stop();
      console.log(`[BatchScheduler] Stopped job: ${name}`);
    }
  }

  async runJobManually(jobName: string): Promise<void> {
    const handler = this.jobHandlers.get(jobName);
    if (!handler) {
      throw new Error(`Job ${jobName} not found`);
    }

    console.log(`[BatchScheduler] Manually running job: ${jobName}`);
    const startTime = Date.now();

    try {
      await handler();
      const duration = Date.now() - startTime;
      console.log(`[BatchScheduler] Manual job ${jobName} completed in ${duration}ms`);

      const jobConfig = this.jobConfigs.get(jobName);
      if (jobConfig) {
        jobConfig.lastRun = new Date();
        this.jobConfigs.set(jobName, jobConfig);
      }
    } catch (error) {
      console.error(`[BatchScheduler] Manual job ${jobName} failed:`, error);
      throw error;
    }
  }

  getJobStatus(): Array<BatchJob & { status: string }> {
    const statuses: Array<BatchJob & { status: string }> = [];

    for (const [name, config] of this.jobConfigs.entries()) {
      const task = this.jobs.get(name);
      statuses.push({
        ...config,
        status: task ? 'running' : 'stopped'
      });
    }

    return statuses;
  }

  private async analyzeAllDatasetsMetadata(): Promise<void> {
    console.log('[BatchScheduler] Analyzing metadata for all datasets...');

    try {
      const datasets = await storage.getAnalysisDatasets();
      console.log(`[BatchScheduler] Found ${datasets.length} datasets to analyze`);

      for (const dataset of datasets) {
        try {
          console.log(`[BatchScheduler] Analyzing dataset: ${dataset.name} (${dataset.id})`);

          // 데이터 형식 변환: 배열의 배열 또는 객체 배열 → dict의 list
          const columns = Array.isArray(dataset.columns) ? dataset.columns : [];
          const rawData = Array.isArray(dataset.data) ? dataset.data : [];
          
          let formattedData: Record<string, any>[] = [];
          
          if (rawData.length > 0) {
            if (typeof rawData[0] === 'object' && !Array.isArray(rawData[0])) {
              // 이미 객체의 배열
              formattedData = rawData;
            } else {
              // 배열의 배열 → 객체의 배열로 변환
              formattedData = rawData.map((row: any) => {
                const obj: Record<string, any> = {};
                columns.forEach((col, idx) => {
                  obj[col] = row[idx];
                });
                return obj;
              });
            }
          }

          // 데이터셋 메타데이터 분석
          const metadata = await analyzeDatasetMetadataAsync(formattedData);

          // 데이터셋 업데이트
          await storage.updateAnalysisDataset(dataset.id, {
            columnTypes: metadata.column_types,
            recommendedModels: metadata.recommended_models,
            analysisMetadata: metadata.summary,
            lastAnalyzedAt: new Date()
          });

          console.log(`[BatchScheduler] Updated dataset ${dataset.name} with ${metadata.recommended_models.length} recommended models`);
        } catch (error) {
          console.error(`[BatchScheduler] Failed to analyze dataset ${dataset.name}:`, error);
        }
      }

      console.log('[BatchScheduler] Completed metadata analysis for all datasets');
    } catch (error) {
      console.error('[BatchScheduler] Failed to analyze datasets:', error);
      throw error;
    }
  }
}

export const batchScheduler = new BatchScheduler();
