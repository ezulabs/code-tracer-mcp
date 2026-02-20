import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TracerEngine } from '../../../src/core/engine.js';
import { traceEndpoint, type TraceEndpointResult } from '../../../src/tools/trace-endpoint.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../fixtures/sample-project');

describe('traceEndpoint tool', () => {
  let engine: TracerEngine;
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-tracer-test-'));
    engine = new TracerEngine({
      projectRoot: FIXTURE_DIR,
      dbPath: path.join(tmpDir, 'db.sqlite'),
    });
    await engine.init();
    await engine.indexProject();
  });

  afterAll(() => {
    engine.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns a TraceEndpointResult with expected shape', async () => {
    const result: TraceEndpointResult = await traceEndpoint(engine, '/api/users', 'GET');

    expect(result).toHaveProperty('handler');
    expect(result).toHaveProperty('trace');
    expect(result).toHaveProperty('callers');
    expect(typeof result.trace).toBe('string');
    expect(Array.isArray(result.callers)).toBe(true);
  });

  it('finds the handler for GET /api/users', async () => {
    const result = await traceEndpoint(engine, '/api/users', 'GET');

    expect(result.handler).not.toBeNull();
    expect(result.handler!.file).toContain('app/api/users/route.ts');
    expect(result.handler!.line).toBeGreaterThan(0);
  });

  it('returns trace text for a matched endpoint', async () => {
    const result = await traceEndpoint(engine, '/api/users', 'GET');

    expect(result.trace.length).toBeGreaterThan(0);
    // The trace should not say "No route found"
    expect(result.trace).not.toContain('No route found');
  });

  it('finds handler for POST /api/auth/login', async () => {
    const result = await traceEndpoint(engine, '/api/auth/login', 'POST');

    expect(result.handler).not.toBeNull();
    expect(result.handler!.file).toContain('app/api/auth/login/route.ts');
  });

  it('finds handler for Express route GET /api/health', async () => {
    const result = await traceEndpoint(engine, '/api/health', 'GET');

    expect(result.handler).not.toBeNull();
    expect(result.handler!.file).toContain('server/express-app.ts');
  });

  it('returns null handler for non-existent route', async () => {
    const result = await traceEndpoint(engine, '/api/nonexistent');

    expect(result.handler).toBeNull();
    expect(result.trace).toContain('No route found');
    expect(result.callers).toEqual([]);
  });

  it('filters by HTTP method when specified', async () => {
    const getResult = await traceEndpoint(engine, '/api/users', 'GET');
    const postResult = await traceEndpoint(engine, '/api/users', 'POST');

    // Both should find handlers in the same file but potentially different functions
    expect(getResult.handler).not.toBeNull();
    expect(postResult.handler).not.toBeNull();
    expect(getResult.handler!.file).toBe(postResult.handler!.file);
  });

  it('callers array contains valid entries', async () => {
    const result = await traceEndpoint(engine, '/api/users', 'GET');

    // Without Haiku, callers may be empty, but should be valid array
    for (const caller of result.callers) {
      expect(typeof caller.file).toBe('string');
      expect(typeof caller.line).toBe('number');
      expect(typeof caller.symbol).toBe('string');
    }
  });
});
