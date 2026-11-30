import { createClient, RedisClientType } from 'redis';

class RedisCache {
  private client: RedisClientType | null = null;
  private connected: boolean = false;

  async connect(): Promise<void> {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    
    this.client = createClient({
      url: redisUrl,
      socket: {
        reconnectStrategy: (retries) => {
          if (retries > 10) {
            console.error('[Redis] Max reconnection attempts reached');
            return new Error('Max reconnection attempts reached');
          }
          return Math.min(retries * 100, 3000);
        },
      },
    });

    this.client.on('error', (err) => {
      console.error('[Redis] Client error:', err);
      this.connected = false;
    });

    this.client.on('connect', () => {
      console.log('[Redis] Connected successfully');
      this.connected = true;
    });

    this.client.on('reconnecting', () => {
      console.log('[Redis] Reconnecting...');
    });

    try {
      await this.client.connect();
    } catch (error) {
      console.error('[Redis] Connection failed:', error);
      this.connected = false;
    }
  }

  async get<T>(key: string): Promise<T | null> {
    if (!this.client || !this.connected) {
      console.warn('[Redis] Not connected, cache miss');
      return null;
    }

    try {
      const value = await this.client.get(key);
      if (!value) return null;
      
      return JSON.parse(value) as T;
    } catch (error) {
      console.error('[Redis] Get error:', error);
      return null;
    }
  }

  async set(key: string, value: any, ttlSeconds: number = 3600): Promise<boolean> {
    if (!this.client || !this.connected) {
      console.warn('[Redis] Not connected, skipping cache set');
      return false;
    }

    try {
      const serialized = JSON.stringify(value);
      await this.client.setEx(key, ttlSeconds, serialized);
      return true;
    } catch (error) {
      console.error('[Redis] Set error:', error);
      return false;
    }
  }

  async del(key: string): Promise<boolean> {
    if (!this.client || !this.connected) {
      return false;
    }

    try {
      await this.client.del(key);
      return true;
    } catch (error) {
      console.error('[Redis] Delete error:', error);
      return false;
    }
  }

  async invalidatePattern(pattern: string): Promise<number> {
    if (!this.client || !this.connected) {
      return 0;
    }

    try {
      const keys = await this.client.keys(pattern);
      if (keys.length === 0) return 0;
      
      await this.client.del(keys);
      return keys.length;
    } catch (error) {
      console.error('[Redis] Invalidate pattern error:', error);
      return 0;
    }
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.quit();
      this.connected = false;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  // 분석 결과 캐싱용 헬퍼
  generateAnalysisCacheKey(datasetId: string, analysisType: string, config: Record<string, any>): string {
    const configHash = JSON.stringify(config);
    return `analysis:${datasetId}:${analysisType}:${Buffer.from(configHash).toString('base64')}`;
  }

  // 데이터셋 캐싱용 헬퍼
  generateDatasetCacheKey(datasetId: string): string {
    return `dataset:${datasetId}`;
  }
}

export const redisCache = new RedisCache();
