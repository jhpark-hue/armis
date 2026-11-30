/**
 * Search Cache - LRU 기반 RAG 검색 결과 캐싱
 * 
 * Medium 기사 참조:
 * - 10,000 QPS 달성을 위한 캐싱 전략
 * - 동일 질문 반복 시 빠른 응답
 */

import crypto from 'crypto';

interface CacheEntry<T> {
  value: T;
  timestamp: number;
  hits: number;
  queryHash: string;
}

interface CacheStats {
  hits: number;
  misses: number;
  size: number;
  maxSize: number;
  hitRate: number;
  avgHitsPerEntry: number;
}

export class LRUSearchCache<T> {
  private cache: Map<string, CacheEntry<T>> = new Map();
  private maxSize: number;
  private ttlMs: number;
  private hits: number = 0;
  private misses: number = 0;

  constructor(maxSize: number = 1000, ttlMs: number = 300000) {
    this.maxSize = maxSize;
    this.ttlMs = ttlMs;
  }

  private generateKey(query: string, conversationId?: string, params?: Record<string, any>): string {
    const normalized = query.toLowerCase().trim().replace(/\s+/g, ' ');
    let combined = conversationId ? `${conversationId}:${normalized}` : normalized;
    if (params) {
      combined += ':' + JSON.stringify(params);
    }
    return crypto.createHash('md5').update(combined).digest('hex');
  }

  get(query: string, conversationId?: string, params?: Record<string, any>): T | null {
    const key = this.generateKey(query, conversationId, params);
    const entry = this.cache.get(key);

    if (!entry) {
      this.misses++;
      return null;
    }

    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.cache.delete(key);
      this.misses++;
      return null;
    }

    entry.hits++;
    entry.timestamp = Date.now();
    this.cache.delete(key);
    this.cache.set(key, entry);
    this.hits++;

    console.log(`🔄 Cache HIT for query (hits: ${entry.hits}): "${query.substring(0, 50)}..."`);
    return entry.value;
  }

  set(query: string, value: T, conversationId?: string, params?: Record<string, any>): void {
    const key = this.generateKey(query, conversationId, params);

    if (this.cache.size >= this.maxSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) {
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(key, {
      value,
      timestamp: Date.now(),
      hits: 1,
      queryHash: key,
    });

    console.log(`💾 Cache SET for query: "${query.substring(0, 50)}..."`);
  }

  has(query: string, conversationId?: string, params?: Record<string, any>): boolean {
    const key = this.generateKey(query, conversationId, params);
    const entry = this.cache.get(key);

    if (!entry) return false;
    if (Date.now() - entry.timestamp > this.ttlMs) {
      this.cache.delete(key);
      return false;
    }

    return true;
  }

  invalidate(query: string, conversationId?: string): boolean {
    const key = this.generateKey(query, conversationId);
    return this.cache.delete(key);
  }

  invalidateByConversation(conversationId: string): number {
    let count = 0;
    const prefix = conversationId + ':';
    
    for (const [key, entry] of this.cache.entries()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
        count++;
      }
    }
    
    return count;
  }

  clear(): void {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
    console.log('🧹 Cache cleared');
  }

  getStats(): CacheStats {
    const totalEntryHits = Array.from(this.cache.values())
      .reduce((sum, entry) => sum + entry.hits, 0);
    
    return {
      hits: this.hits,
      misses: this.misses,
      size: this.cache.size,
      maxSize: this.maxSize,
      hitRate: this.hits + this.misses > 0 
        ? this.hits / (this.hits + this.misses) 
        : 0,
      avgHitsPerEntry: this.cache.size > 0 
        ? totalEntryHits / this.cache.size 
        : 0,
    };
  }

  prune(): number {
    const now = Date.now();
    let pruned = 0;
    
    for (const [key, entry] of this.cache.entries()) {
      if (now - entry.timestamp > this.ttlMs) {
        this.cache.delete(key);
        pruned++;
      }
    }
    
    if (pruned > 0) {
      console.log(`🧹 Pruned ${pruned} expired cache entries`);
    }
    
    return pruned;
  }
}

export interface SearchCacheEntry {
  documents: Array<{
    id: string;
    content: string;
    similarity: number;
    metadata: any;
    embedding?: number[];
  }>;
  citations?: any;
  timestamp: number;
}

export const searchCache = new LRUSearchCache<SearchCacheEntry>(500, 300000);

export const knowledgeBaseCache = new LRUSearchCache<SearchCacheEntry>(200, 600000);

setInterval(() => {
  searchCache.prune();
  knowledgeBaseCache.prune();
}, 60000);
