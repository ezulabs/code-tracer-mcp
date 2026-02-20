import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Database } from '../../src/db.js';
import fs from 'fs';
import path from 'path';

const TEST_DB = path.join(import.meta.dirname, '..', 'tmp', 'test.db');

describe('Database', () => {
  let db: Database;

  beforeEach(() => {
    fs.mkdirSync(path.dirname(TEST_DB), { recursive: true });
    db = new Database(TEST_DB);
  });

  afterEach(() => {
    db.close();
    for (const ext of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(TEST_DB + ext); } catch {}
    }
  });

  it('creates all tables on init', () => {
    const tables = db.listTables();
    expect(tables).toContain('files');
    expect(tables).toContain('nodes');
    expect(tables).toContain('edges');
    expect(tables).toContain('edge_provenance');
    expect(tables).toContain('routes');
    expect(tables).toContain('haiku_cache');
  });

  it('uses WAL journal mode', () => {
    expect(db.getJournalMode()).toBe('wal');
  });

  it('inserts and retrieves a file record', () => {
    db.upsertFile({ path: '/src/a.ts', contentHash: 'abc123', mtimeMs: 1000, indexData: Buffer.from('{}'), parsedAt: Date.now() });
    const file = db.getFile('/src/a.ts');
    expect(file).toBeTruthy();
    expect(file!.contentHash).toBe('abc123');
  });

  it('inserts and retrieves nodes', () => {
    const id = db.upsertNode({ file: '/src/a.ts', line: 10, col: 5, symbol: 'foo', kind: 'function' });
    expect(id).toBeGreaterThan(0);
    const nodes = db.getNodesByFile('/src/a.ts');
    expect(nodes).toHaveLength(1);
    expect(nodes[0].symbol).toBe('foo');
  });

  it('inserts and retrieves edges with provenance', () => {
    const srcId = db.upsertNode({ file: '/src/a.ts', line: 10, col: 5, symbol: 'foo', kind: 'function' });
    const tgtId = db.upsertNode({ file: '/src/b.ts', line: 20, col: 3, symbol: 'bar', kind: 'function' });
    const edgeId = db.upsertEdge({ sourceId: srcId, targetId: tgtId, kind: 'calls', resolution: 'ast', confidence: 1.0 });
    db.addEdgeProvenance(edgeId, '/src/a.ts');

    const edges = db.getEdgesFromNode(srcId);
    expect(edges).toHaveLength(1);
    expect(edges[0].kind).toBe('calls');

    const provenance = db.getEdgeProvenance(edgeId);
    expect(provenance).toContain('/src/a.ts');
  });

  it('invalidates edges by file', () => {
    const srcId = db.upsertNode({ file: '/src/a.ts', line: 10, col: 5, symbol: 'foo', kind: 'function' });
    const tgtId = db.upsertNode({ file: '/src/b.ts', line: 20, col: 3, symbol: 'bar', kind: 'function' });
    const edgeId = db.upsertEdge({ sourceId: srcId, targetId: tgtId, kind: 'calls', resolution: 'ast', confidence: 1.0 });
    db.addEdgeProvenance(edgeId, '/src/a.ts');

    const deleted = db.invalidateByFile('/src/a.ts');
    expect(deleted.edgeIds).toContain(edgeId);

    const edges = db.getEdgesFromNode(srcId);
    expect(edges).toHaveLength(0);
  });

  it('inserts and retrieves routes', () => {
    db.upsertRoute({ method: 'GET', path: '/api/users', file: '/app/api/users/route.ts', line: 5, handler: 'GET', discovery: 'filesystem' });
    const routes = db.getAllRoutes();
    expect(routes).toHaveLength(1);
    expect(routes[0].path).toBe('/api/users');
  });

  it('inserts and retrieves haiku cache', () => {
    db.upsertHaikuCache({ contextHash: 'ctx1', routeHash: 'rt1', response: '{"urls":["/api/users"]}', createdAt: Date.now() });
    const cached = db.getHaikuCache('ctx1');
    expect(cached).toBeTruthy();
    expect(cached!.response).toContain('/api/users');
  });
});
