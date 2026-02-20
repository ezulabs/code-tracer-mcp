import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TracerEngine } from '../../../src/core/engine.js';
import { listUnmatched, type ListUnmatchedResult } from '../../../src/tools/list-unmatched.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../fixtures/sample-project');

describe('listUnmatched tool', () => {
  let engine: TracerEngine;
  let tmpDir: string;
  let result: ListUnmatchedResult;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-tracer-test-'));
    engine = new TracerEngine({
      projectRoot: FIXTURE_DIR,
      dbPath: path.join(tmpDir, 'db.sqlite'),
    });
    await engine.init();
    await engine.indexProject();
    result = listUnmatched(engine);
  });

  afterAll(() => {
    engine.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns a ListUnmatchedResult with expected shape', () => {
    expect(result).toHaveProperty('orphan_calls');
    expect(result).toHaveProperty('uncalled_routes');
    expect(result).toHaveProperty('ambiguous');
    expect(Array.isArray(result.orphan_calls)).toBe(true);
    expect(Array.isArray(result.uncalled_routes)).toBe(true);
    expect(Array.isArray(result.ambiguous)).toBe(true);
  });

  it('orphan_calls entries have expected shape', () => {
    for (const call of result.orphan_calls) {
      expect(typeof call.file).toBe('string');
      expect(typeof call.line).toBe('number');
      expect(typeof call.callee).toBe('string');
    }
  });

  it('uncalled_routes entries have expected shape', () => {
    for (const route of result.uncalled_routes) {
      expect(typeof route.file).toBe('string');
      expect(typeof route.line).toBe('number');
      expect(typeof route.method).toBe('string');
      expect(typeof route.path).toBe('string');
    }
  });

  it('reports uncalled routes (routes with no external callers)', () => {
    // Without HTTP boundary edges, most routes should have no external callers
    // unless some project file directly imports the route handler
    // The [id]/route.ts file has no imports from other project files
    const dynamicRoute = result.uncalled_routes.find(r => r.path === '/api/users/:id');
    // Dynamic route files are unlikely to have callers
    if (dynamicRoute) {
      expect(dynamicRoute.file).toContain('[id]/route.ts');
    }
  });

  it('ambiguous array is empty without Haiku', () => {
    // Without HTTP boundary resolution, no ambiguous matches can be detected
    expect(result.ambiguous).toEqual([]);
  });

  it('orphan_calls contain HTTP call candidates if they exist in the graph', () => {
    // The fixture has fetch calls in api-client.ts
    // If the parser creates nodes for fetch/apiGet/apiPost, they may show up
    for (const call of result.orphan_calls) {
      expect(call.line).toBeGreaterThan(0);
      expect(call.file.length).toBeGreaterThan(0);
    }
  });

  it('all uncalled_routes reference valid route paths', () => {
    const allRoutes = engine.listRoutes();
    const allRoutePaths = new Set(allRoutes.map(r => `${r.method}:${r.path}`));

    for (const uncalled of result.uncalled_routes) {
      expect(allRoutePaths.has(`${uncalled.method}:${uncalled.path}`)).toBe(true);
    }
  });
});
