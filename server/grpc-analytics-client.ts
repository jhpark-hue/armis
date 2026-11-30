import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import path from 'path';

const PROTO_PATH = path.join(process.cwd(), 'proto', 'analytics.proto');

const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
});

const analyticsProto = grpc.loadPackageDefinition(packageDefinition).analytics as any;

export interface AnalyticsResponse {
  success: boolean;
  analysis_type: string;
  result_json: string;
  summary: string;
  execution_time_ms: number;
  error?: string;
}

export interface AnalysisProgress {
  progress: number;
  message: string;
  stage: string;
  partial_result?: string;
}

class GRPCAnalyticsClient {
  private client: any;
  private connected: boolean = false;

  constructor(serverAddress: string = process.env.PYTHON_ANALYTICS_GRPC_URL || 'localhost:50051') {
    this.client = new analyticsProto.AnalyticsService(
      serverAddress,
      grpc.credentials.createInsecure()
    );
  }

  async analyzeDataset(
    datasetId: string,
    analysisType: string,
    config: Record<string, string> = {}
  ): Promise<AnalyticsResponse> {
    return new Promise((resolve, reject) => {
      this.client.AnalyzeDataset(
        {
          dataset_id: datasetId,
          analysis_type: analysisType,
          config,
        },
        (error: Error | null, response: AnalyticsResponse) => {
          if (error) {
            reject(error);
          } else {
            resolve(response);
          }
        }
      );
    });
  }

  analyzeDatasetStream(
    datasetId: string,
    analysisType: string,
    config: Record<string, string> = {}
  ): grpc.ClientReadableStream<AnalysisProgress> {
    const call = this.client.AnalyzeDatasetStream({
      dataset_id: datasetId,
      analysis_type: analysisType,
      config,
    });

    return call;
  }

  async healthAnalysis(
    datasetId: string,
    subModule: string,
    params: Record<string, string> = {}
  ): Promise<AnalyticsResponse> {
    return new Promise((resolve, reject) => {
      this.client.HealthAnalysis(
        {
          dataset_id: datasetId,
          sub_module: subModule,
          params,
        },
        (error: Error | null, response: AnalyticsResponse) => {
          if (error) {
            reject(error);
          } else {
            resolve(response);
          }
        }
      );
    });
  }

  async purchasePatternAnalysis(
    datasetId: string,
    analysisModule: string,
    params: Record<string, string> = {}
  ): Promise<AnalyticsResponse> {
    return new Promise((resolve, reject) => {
      this.client.PurchasePatternAnalysis(
        {
          dataset_id: datasetId,
          analysis_module: analysisModule,
          params,
        },
        (error: Error | null, response: AnalyticsResponse) => {
          if (error) {
            reject(error);
          } else {
            resolve(response);
          }
        }
      );
    });
  }

  async mlAnalysis(
    datasetId: string,
    algorithm: string,
    params: Record<string, string> = {}
  ): Promise<AnalyticsResponse> {
    return new Promise((resolve, reject) => {
      this.client.MLAnalysis(
        {
          dataset_id: datasetId,
          algorithm,
          params,
        },
        (error: Error | null, response: AnalyticsResponse) => {
          if (error) {
            reject(error);
          } else {
            resolve(response);
          }
        }
      );
    });
  }

  async nlpAnalysis(
    datasetId: string,
    textColumn: string,
    analysisTypes: string[] = ['pos', 'ner', 'keywords'],
    batchSize: number = 100
  ): Promise<AnalyticsResponse> {
    return new Promise((resolve, reject) => {
      this.client.NLPAnalysis(
        {
          dataset_id: datasetId,
          text_column: textColumn,
          analysis_types: analysisTypes,
          batch_size: batchSize,
        },
        (error: Error | null, response: AnalyticsResponse) => {
          if (error) {
            reject(error);
          } else {
            resolve(response);
          }
        }
      );
    });
  }

  async healthCheck(): Promise<boolean> {
    return new Promise((resolve) => {
      this.client.HealthCheck({}, (error: Error | null, response: any) => {
        if (error) {
          console.error('[gRPC] Health check failed:', error.message);
          resolve(false);
        } else {
          this.connected = response.healthy;
          resolve(response.healthy);
        }
      });
    });
  }

  isConnected(): boolean {
    return this.connected;
  }

  close(): void {
    grpc.closeClient(this.client);
  }
}

// Singleton instance
export const grpcAnalyticsClient = new GRPCAnalyticsClient();
