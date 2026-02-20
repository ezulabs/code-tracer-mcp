import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GraphPersistence } from '../../../src/graph/persistence.js';
import { GraphStore } from '../../../src/graph/store.js';
import { Database } from '../../../src/db.js';
import type { FileIndex } from '../../../src/adapters/interface.js';
import fs from 'fs';
import path from 'path';

const TEST_DB = path.join(import.meta.dirname, '..', 'tmp', 'persistence-test.db');

describe('GraphPersistence', () => {
  let db: Database;
  let persistence: GraphPersistence;

  beforeEach(() => {
    fs.mkdirSync(path.dirname(TEST_DB), { recursive: true });
    db = new Database(TEST_DB);
    persistence = new GraphPersistence(db);
  });

  afterEach(() => {
    db.close();
    for (const ext of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(TEST_DB + ext); } catch {}
    }
  });

  it('saves and loads a graph with nodes and edges', () => {
    const store = new GraphStore();
    store.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    store.addNode({ file: '/b.ts', line: 2, col: 0, symbol: 'b', kind: 'function' });
    store.addEdge('/a.ts:1:0:a', '/b.ts:2:0:b', { kind: 'calls', resolution: 'ast' });

    persistence.save(store);

    const loaded = persistence.load();
    expect(loaded.nodeCount()).toBe(2);
    expect(loaded.edgeCount()).toBe(1);

    const outgoing = loaded.getOutgoingEdges('/a.ts:1:0:a');
    expect(outgoing).toHaveLength(1);
    expect(outgoing[0].target).toBe('/b.ts:2:0:b');
    expect(outgoing[0].kind).toBe('calls');
  });

  it('saves and loads a file index', () => {
    const index: FileIndex = {
      file: '/src/test.ts',
      definitions: [{ name: 'foo', kind: 'function', line: 1, exported: true }],
      calls: [{ callee: 'bar', line: 5, col: 2, isHttpCandidate: false }],
      imports: [{ names: ['bar'], specifier: './bar', resolvedFile: '/src/bar.ts', isExternal: false }],
      jsxElements: [],
    };

    persistence.saveFileIndex('/src/test.ts', index, 'hash123', 1000);

    const loaded = persistence.loadFileIndex('/src/test.ts');
    expect(loaded).toBeTruthy();
    expect(loaded!.definitions).toHaveLength(1);
    expect(loaded!.definitions[0].name).toBe('foo');
    expect(loaded!.calls).toHaveLength(1);
    expect(loaded!.imports).toHaveLength(1);
  });

  it('returns null for non-existent file index', () => {
    expect(persistence.loadFileIndex('/nonexistent.ts')).toBeNull();
  });

  it('preserves edge attributes through round-trip', () => {
    const store = new GraphStore();
    store.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'x', kind: 'function' });
    store.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'y', kind: 'class' });
    store.addEdge('/a.ts:1:0:x', '/b.ts:1:0:y', {
      kind: 'http',
      resolution: 'haiku',
      confidence: 0.95,
      metadata: JSON.stringify({ url: '/api/users' }),
    });

    persistence.save(store);
    const loaded = persistence.load();

    const edges = loaded.getOutgoingEdges('/a.ts:1:0:x');
    expect(edges[0].kind).toBe('http');
    expect(edges[0].resolution).toBe('haiku');
    expect(edges[0].confidence).toBe(0.95);
  });
});
