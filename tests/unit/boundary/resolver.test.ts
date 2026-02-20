import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { BoundaryResolver } from '../../../src/boundary/resolver.js';
import { HaikuCache } from '../../../src/boundary/cache.js';
import { Database } from '../../../src/db.js';
import fs from 'fs';
import path from 'path';

const TEST_DB = path.join(import.meta.dirname, '..', 'tmp', 'boundary-test.db');

describe('BoundaryResolver', () => {
  let db: Database;
  let cache: HaikuCache;

  beforeEach(() => {
    fs.mkdirSync(path.dirname(TEST_DB), { recursive: true });
    db = new Database(TEST_DB);
    cache = new HaikuCache(db);
  });

  afterEach(() => {
    db.close();
    for (const ext of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(TEST_DB + ext); } catch {}
    }
  });

  it('returns empty result when no API key', async () => {
    const resolver = new BoundaryResolver(null, cache, [
      { method: 'GET', path: '/api/users', file: 'route.ts', line: 1, handler: 'GET', discovery: 'filesystem' as const },
    ]);

    const result = await resolver.resolve('test.ts', 'fetch("/api/users")', 1);
    expect(result.matchedRoute).toBeNull();
    expect(result.confidence).toBe(0);
    expect(result.cached).toBe(false);
  });

  it('cache stores and retrieves results', async () => {
    const hash = await cache.computeHash('test-context');
    cache.set(hash, 'route-hash', {
      matchedRoute: 'GET /api/users',
      confidence: 0.95,
      response: '{"matchedRoute": "GET /api/users", "confidence": 0.95}',
    });

    const cached = cache.get(hash);
    expect(cached).not.toBeNull();
    expect(cached!.matchedRoute).toBe('GET /api/users');
    expect(cached!.confidence).toBe(0.95);
  });

  it('cache returns null for unknown hash', () => {
    const result = cache.get('unknown-hash');
    expect(result).toBeNull();
  });
});
