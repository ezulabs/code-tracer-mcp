import xxhash from 'xxhash-wasm';
import type { Database } from '../db.js';

export interface CachedResult {
  matchedRoute: string | null;
  confidence: number;
  response: string;
}

let xxhashInstance: Awaited<ReturnType<typeof xxhash>> | null = null;

async function getXxhash() {
  if (!xxhashInstance) {
    xxhashInstance = await xxhash();
  }
  return xxhashInstance;
}

export class HaikuCache {
  constructor(private db: Database) {}

  async computeHash(content: string): Promise<string> {
    const h = await getXxhash();
    return h.h64ToString(content);
  }

  get(contextHash: string): CachedResult | null {
    const record = this.db.getHaikuCache(contextHash);
    if (!record) return null;

    try {
      const parsed = JSON.parse(record.response) as {
        matchedRoute?: string | null;
        confidence?: number;
      };
      return {
        matchedRoute: parsed.matchedRoute ?? null,
        confidence: parsed.confidence ?? 0,
        response: record.response,
      };
    } catch {
      return null;
    }
  }

  set(contextHash: string, routeHash: string, result: CachedResult): void {
    this.db.upsertHaikuCache({
      contextHash,
      routeHash,
      response: result.response,
      createdAt: Date.now(),
    });
  }

  invalidateByFile(filePath: string): void {
    this.db.invalidateHaikuCacheByFile(filePath);
  }
}
