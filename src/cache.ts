import { CacheStore, PermissionRule } from './types';
import { ZenEngine } from './engine';

/**
 * Built-in High Performance In-Memory Cache Store with TTL.
 * Zero external dependencies. Works out-of-the-box if Redis is not configured.
 */
export class MemoryCacheStore implements CacheStore {
  private cache = new Map<string, { value: string; expiresAt: number }>();

  public get(key: string): string | null {
    const entry = this.cache.get(key);
    if (!entry) return null;

    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }

    return entry.value;
  }

  public set(key: string, value: string, ttlSeconds: number = 300): void {
    const expiresAt = Date.now() + ttlSeconds * 1000;
    this.cache.set(key, { value, expiresAt });
  }

  public del(key: string): void {
    this.cache.delete(key);
  }

  public clear(): void {
    this.cache.clear();
  }
}

export interface CachedRuleResolverOptions {
  /**
   * Function to load rules from Database or remote source when cache misses.
   */
  loadRules: (userId: string | number, tenantId?: string | number) => Promise<{
    rules: Array<PermissionRule | string>;
    isSuperAdmin?: boolean;
  }>;

  /**
   * Optional custom cache store (e.g. ioredis / node-redis wrapper).
   * If not provided, MemoryCacheStore is used automatically.
   */
  cacheStore?: CacheStore;

  /**
   * Cache time-to-live in seconds (default: 300 seconds / 5 mins).
   */
  ttlSeconds?: number;

  /**
   * Cache key prefix (default: 'zenrbac:user:').
   */
  keyPrefix?: string;
}

/**
 * Enterprise Caching Adapter:
 * Automatically caches ZenEngine permissions with TTL.
 * Uses In-Memory Map by default, or connects cleanly to Redis if provided.
 */
export class CachedZenEngineResolver {
  private cache: CacheStore;
  private loadRules: CachedRuleResolverOptions['loadRules'];
  private ttlSeconds: number;
  private keyPrefix: string;
  private namespaceVersion = '0';
  private namespaceLoaded = false;
  private readonly namespaceKey: string;

  constructor(options: CachedRuleResolverOptions) {
    this.loadRules = options.loadRules;
    this.cache = options.cacheStore || new MemoryCacheStore();
    this.ttlSeconds = options.ttlSeconds ?? 300;
    this.keyPrefix = options.keyPrefix ?? 'zenrbac:user:';
    this.namespaceKey = `${this.keyPrefix}namespace-version`;
  }

  public async getEngine(userId: string | number, tenantId?: string | number): Promise<ZenEngine> {
    await this.refreshNamespaceVersion();
    const key = this.buildKey(userId, tenantId);

    try {
      const cached = await this.cache.get(key);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && Array.isArray(parsed.rules)) {
          return new ZenEngine(parsed.rules, Boolean(parsed.isSuperAdmin));
        }
      }
    } catch {
      // In case of cache decode error, fallback cleanly to loader
    }

    // Cache miss: load from database
    const data = await this.loadRules(userId, tenantId);
    const engine = new ZenEngine(data.rules, Boolean(data.isSuperAdmin));

    // Function-based conditions cannot be safely serialized to JSON. Do not cache
    // them rather than silently dropping executable authorization logic.
    if (isJsonRoundTrippable(data.rules)) {
      try {
        await this.cache.set(
          key,
          JSON.stringify({ rules: data.rules, isSuperAdmin: Boolean(data.isSuperAdmin) }),
          this.ttlSeconds
        );
      } catch {
        // Cache write failure shouldn't break authorization
      }
    }

    return engine;
  }

  /**
   * Invalidate cached user permissions (e.g. when role is changed in Admin Panel).
   */
  public async invalidate(userId: string | number, tenantId?: string | number): Promise<void> {
    await this.cache.del(this.buildKey(userId, tenantId));
  }

  /**
   * Invalidates every cached user engine by updating a shared namespace key.
   * This propagates across resolver instances that use the same shared cache
   * backend and key prefix. Existing entries expire naturally according to TTL.
   */
  public async invalidateAll(): Promise<void> {
    // Shared cache stores (e.g. Redis) propagate this version to every app
    // instance. Keep the namespace key effectively permanent without relying
    // on backend-specific interpretations of a zero TTL.
    this.namespaceVersion = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    this.namespaceLoaded = true;
    await this.cache.set(this.namespaceKey, this.namespaceVersion, 2147483647);
  }

  private async refreshNamespaceVersion(): Promise<void> {
    try {
      const sharedVersion = await this.cache.get(this.namespaceKey);
      this.namespaceVersion = sharedVersion || '0';
      this.namespaceLoaded = true;
    } catch {
      // Cache outages must not break authorization; retain this instance's version.
      if (!this.namespaceLoaded) this.namespaceVersion = '0';
    }
  }

  private buildKey(userId: string | number, tenantId?: string | number): string {
    const tenantKey = tenantId == null
      ? 'tenant:none'
      : `tenant:${typeof tenantId}:${encodeURIComponent(String(tenantId))}`;
    const userKey = `user:${typeof userId}:${encodeURIComponent(String(userId))}`;
    return `${this.keyPrefix}v${this.namespaceVersion}:${tenantKey}:${userKey}`;
  }
}

function isJsonRoundTrippable(value: unknown, seen = new Set<object>()): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  if (seen.has(value as object)) return false;
  seen.add(value as object);

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) return false;
      if (!isJsonRoundTrippable(value[index], seen)) return false;
    }
    return true;
  }

  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  if (Object.getOwnPropertySymbols(value).length > 0) return false;

  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const descriptor of Object.values(descriptors)) {
    if (!('value' in descriptor) || !isJsonRoundTrippable(descriptor.value, seen)) return false;
  }
  return true;
}
