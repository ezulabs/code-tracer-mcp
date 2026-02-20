import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'path';
import { TypeResolver } from '../../../../src/adapters/typescript/type-resolver.js';
import { GraphStore } from '../../../../src/graph/store.js';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../../fixtures/sample-project');

describe('TypeResolver', () => {
  let resolver: TypeResolver;

  beforeAll(() => {
    resolver = new TypeResolver(FIXTURE_DIR);
  });

  afterAll(() => {
    resolver.dispose();
  });

  describe('resolveCallTarget', () => {
    it('resolves a function call to its definition', async () => {
      // In useAuth.ts, line 5: `apiPost('/api/auth/login', { email, password })`
      // apiPost is imported from '../lib/api-client'
      const result = await resolver.resolveCallTarget(
        'src/hooks/useAuth.ts',
        5,
        11,
      );
      expect(result).not.toBeNull();
      expect(result!.symbol).toBe('apiPost');
      expect(result!.file).toContain('api-client');
      expect(result!.kind).toBe('function');
    });

    it('resolves a method call on a class', async () => {
      // In auth-service.ts, line 12: `formatName('John', 'Doe')`
      // formatName is imported from '../utils/format'
      const result = await resolver.resolveCallTarget(
        'src/services/auth-service.ts',
        12,
        38,
      );
      expect(result).not.toBeNull();
      expect(result!.symbol).toBe('formatName');
      expect(result!.file).toContain('format');
      expect(result!.kind).toBe('function');
    });

    it('returns null for external module calls', async () => {
      // In api-client.ts, line 2: `fetch(url)` - fetch is a global/external
      const result = await resolver.resolveCallTarget(
        'src/lib/api-client.ts',
        2,
        25,
      );
      expect(result).toBeNull();
    });

    it('returns null for invalid positions', async () => {
      const result = await resolver.resolveCallTarget(
        'src/hooks/useAuth.ts',
        999,
        0,
      );
      expect(result).toBeNull();
    });

    it('returns null for non-existent files', async () => {
      const result = await resolver.resolveCallTarget(
        'src/does-not-exist.ts',
        1,
        0,
      );
      expect(result).toBeNull();
    });

    it('resolves an identifier to its definition', async () => {
      // In useAuth.ts, line 1: `apiPost` in the import (just identifier resolution)
      // The import `apiPost` from '../lib/api-client' should resolve
      const result = await resolver.resolveCallTarget(
        'src/hooks/useAuth.ts',
        1,
        9,
      );
      expect(result).not.toBeNull();
      expect(result!.symbol).toBe('apiPost');
      expect(result!.file).toContain('api-client');
    });
  });

  describe('startPrecisionPass', () => {
    it('processes edges and returns stats', async () => {
      const graph = new GraphStore();

      // Add source and target nodes
      const sourceKey = graph.addNode({
        file: 'src/hooks/useAuth.ts',
        line: 5,
        col: 11,
        symbol: 'apiPost',
        kind: 'call',
      });

      const targetKey = graph.addNode({
        file: 'src/lib/api-client.ts',
        line: 6,
        col: 0,
        symbol: 'apiPost',
        kind: 'function',
      });

      // Add edge with ast resolution
      graph.addEdge(sourceKey, targetKey, {
        kind: 'call',
        resolution: 'ast',
      });

      // Add a second edge already at 'type' resolution (should be skipped)
      const source2Key = graph.addNode({
        file: 'src/services/auth-service.ts',
        line: 12,
        col: 38,
        symbol: 'formatName',
        kind: 'call',
      });
      const target2Key = graph.addNode({
        file: 'src/utils/format.ts',
        line: 1,
        col: 0,
        symbol: 'formatName',
        kind: 'function',
      });
      graph.addEdge(source2Key, target2Key, {
        kind: 'call',
        resolution: 'type',
      });

      const stats = await resolver.startPrecisionPass(graph, ['src/hooks/useAuth.ts', 'src/services/auth-service.ts']);

      // The 'type' resolution edge should be skipped
      expect(stats.skipped).toBeGreaterThanOrEqual(1);
      // Total processed should match the number of edges
      expect(stats.upgraded + stats.failed + stats.skipped).toBe(2);
    });

    it('returns all-zero stats for empty graph', async () => {
      const graph = new GraphStore();
      const stats = await resolver.startPrecisionPass(graph, []);
      expect(stats.upgraded).toBe(0);
      expect(stats.failed).toBe(0);
      expect(stats.skipped).toBe(0);
    });
  });

  describe('dispose', () => {
    it('cleans up properly and can be called multiple times', () => {
      const tempResolver = new TypeResolver(FIXTURE_DIR);
      // Force project initialization
      tempResolver.dispose();
      // Should not throw on second dispose
      tempResolver.dispose();
    });
  });
});
