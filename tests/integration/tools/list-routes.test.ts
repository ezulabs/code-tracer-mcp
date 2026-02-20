import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TracerEngine } from '../../../src/core/engine.js';
import { listRoutes, type ListRoutesResult } from '../../../src/tools/list-routes.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../fixtures/sample-project');

describe('listRoutes tool', () => {
  let engine: TracerEngine;
  let tmpDir: string;
  let results: ListRoutesResult[];

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-tracer-test-'));
    engine = new TracerEngine({
      projectRoot: FIXTURE_DIR,
      dbPath: path.join(tmpDir, 'db.sqlite'),
    });
    await engine.init();
    await engine.indexProject();
    results = listRoutes(engine);
  });

  afterAll(() => {
    engine.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns a non-empty array of routes', () => {
    expect(results.length).toBeGreaterThan(0);
  });

  it('each result has the expected shape', () => {
    for (const r of results) {
      expect(r).toHaveProperty('method');
      expect(r).toHaveProperty('path');
      expect(r).toHaveProperty('file');
      expect(r).toHaveProperty('line');
      expect(r).toHaveProperty('handler');
      expect(r).toHaveProperty('discovery');
      expect(r).toHaveProperty('caller_count');
      expect(typeof r.method).toBe('string');
      expect(typeof r.path).toBe('string');
      expect(typeof r.file).toBe('string');
      expect(typeof r.line).toBe('number');
      expect(typeof r.discovery).toBe('string');
      expect(typeof r.caller_count).toBe('number');
      expect(r.caller_count).toBeGreaterThanOrEqual(0);
    }
  });

  // ── Next.js App Router routes ───────────────────────────────────────

  it('discovers GET /api/users from App Router', () => {
    const route = results.find(r => r.method === 'GET' && r.path === '/api/users');
    expect(route).toBeDefined();
    expect(route!.file).toContain('app/api/users/route.ts');
    expect(route!.line).toBeGreaterThan(0);
    expect(route!.discovery).toBe('filesystem');
  });

  it('discovers POST /api/users from App Router', () => {
    const route = results.find(r => r.method === 'POST' && r.path === '/api/users');
    expect(route).toBeDefined();
    expect(route!.file).toContain('app/api/users/route.ts');
    expect(route!.discovery).toBe('filesystem');
  });

  it('discovers POST /api/auth/login from App Router', () => {
    const route = results.find(r => r.method === 'POST' && r.path === '/api/auth/login');
    expect(route).toBeDefined();
    expect(route!.file).toContain('app/api/auth/login/route.ts');
    expect(route!.discovery).toBe('filesystem');
  });

  it('discovers dynamic route GET /api/users/:id from App Router', () => {
    const route = results.find(r => r.method === 'GET' && r.path === '/api/users/:id');
    expect(route).toBeDefined();
    expect(route!.file).toContain('[id]/route.ts');
    expect(route!.discovery).toBe('filesystem');
  });

  it('discovers dynamic route DELETE /api/users/:id from App Router', () => {
    const route = results.find(r => r.method === 'DELETE' && r.path === '/api/users/:id');
    expect(route).toBeDefined();
    expect(route!.file).toContain('[id]/route.ts');
  });

  // ── Next.js Pages Router routes ─────────────────────────────────────

  it('discovers ALL /api/legacy from Pages Router', () => {
    const route = results.find(r => r.path === '/api/legacy');
    expect(route).toBeDefined();
    expect(route!.method).toBe('ALL');
    expect(route!.file).toContain('pages/api/legacy.ts');
    expect(route!.discovery).toBe('filesystem');
  });

  // ── Express routes ──────────────────────────────────────────────────

  it('discovers GET /api/health from Express', () => {
    const route = results.find(r => r.method === 'GET' && r.path === '/api/health');
    expect(route).toBeDefined();
    expect(route!.file).toContain('server/express-app.ts');
    expect(route!.line).toBeGreaterThan(0);
    expect(route!.discovery).toBe('code_pattern');
  });

  it('discovers POST /api/login from Express', () => {
    const route = results.find(r => r.method === 'POST' && r.path === '/api/login');
    expect(route).toBeDefined();
    expect(route!.file).toContain('server/express-app.ts');
    expect(route!.discovery).toBe('code_pattern');
  });

  // ── caller_count defaults ───────────────────────────────────────────

  it('caller_count defaults to 0 when no callers are found', () => {
    // Without the boundary resolver (no Haiku API key), caller_count
    // should be 0 for all routes since there are no HTTP edges yet.
    for (const r of results) {
      expect(r.caller_count).toBe(0);
    }
  });
});
