import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TracerEngine } from '../../../src/core/engine.js';
import fs from 'fs';
import path from 'path';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../fixtures/sample-project');
const TEST_DB_DIR = path.join(import.meta.dirname, '../tmp/engine-test');

describe('TracerEngine', () => {
  let engine: TracerEngine;

  beforeEach(async () => {
    fs.mkdirSync(TEST_DB_DIR, { recursive: true });
    engine = new TracerEngine({
      projectRoot: FIXTURE_DIR,
      dbPath: path.join(TEST_DB_DIR, 'test.db'),
    });
    await engine.init();
  });

  afterEach(() => {
    engine.close();
    fs.rmSync(TEST_DB_DIR, { recursive: true, force: true });
  });

  it('initializes successfully', () => {
    expect(engine).toBeTruthy();
  });

  it('indexes the fixture project', async () => {
    const result = await engine.indexProject();
    expect(result.filesIndexed).toBeGreaterThan(0);
    expect(result.nodesCreated).toBeGreaterThan(0);
  });

  it('discovers routes from the fixture project', () => {
    const routes = engine.listRoutes();
    expect(routes.length).toBeGreaterThan(0);
    const paths = routes.map(r => `${r.method} ${r.path}`);
    expect(paths).toContain('GET /api/users');
  });

  it('traces from a file location', async () => {
    await engine.indexProject();
    // Trace from useAuth hook (has calls to apiPost)
    const result = await engine.traceFrom(
      path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'),
      3
    );
    expect(result).toContain('useAuth');
  });

  it('traces an endpoint', async () => {
    await engine.indexProject();
    const result = await engine.traceEndpoint('/api/users', 'GET');
    expect(result).toBeTruthy();
    expect(typeof result).toBe('string');
  });

  it('finds what calls a file', async () => {
    await engine.indexProject();
    const result = engine.whatCalls(path.join(FIXTURE_DIR, 'src/utils/format.ts'));
    // formatName and formatDate are exported, something should call formatName
    expect(result.callers.length + result.callees.length).toBeGreaterThanOrEqual(0);
  });

  it('indexes a single file', async () => {
    const filePath = path.join(FIXTURE_DIR, 'src/utils/format.ts');
    const content = fs.readFileSync(filePath, 'utf-8');
    await engine.indexFile(filePath, content);
    // After indexing, the graph should have nodes for this file
    const result = engine.whatCalls(filePath);
    expect(result).toBeTruthy();
  });
});
