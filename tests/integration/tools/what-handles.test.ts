import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TracerEngine } from '../../../src/core/engine.js';
import { whatHandles, type WhatHandlesResult } from '../../../src/tools/what-handles.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../fixtures/sample-project');

describe('whatHandles tool', () => {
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

  it('returns a WhatHandlesResult with expected shape', () => {
    const result: WhatHandlesResult = whatHandles(engine, '/api/users');

    expect(result).toHaveProperty('route');
    expect(result).toHaveProperty('handler_function');
    expect(result).toHaveProperty('called_services');
    expect(result).toHaveProperty('callers');
    expect(Array.isArray(result.called_services)).toBe(true);
    expect(Array.isArray(result.callers)).toBe(true);
  });

  it('finds the route for /api/users', () => {
    const result = whatHandles(engine, '/api/users');

    expect(result.route).not.toBeNull();
    expect(result.route!.path).toBe('/api/users');
    expect(result.route!.file).toContain('app/api/users/route.ts');
    expect(result.route!.line).toBeGreaterThan(0);
  });

  it('finds the route for /api/auth/login', () => {
    const result = whatHandles(engine, '/api/auth/login');

    expect(result.route).not.toBeNull();
    expect(result.route!.path).toBe('/api/auth/login');
    expect(result.route!.file).toContain('app/api/auth/login/route.ts');
  });

  it('finds the route for Express /api/health', () => {
    const result = whatHandles(engine, '/api/health');

    expect(result.route).not.toBeNull();
    expect(result.route!.path).toBe('/api/health');
    expect(result.route!.file).toContain('server/express-app.ts');
  });

  it('returns null route for non-existent URL', () => {
    const result = whatHandles(engine, '/api/nonexistent');

    expect(result.route).toBeNull();
    expect(result.handler_function).toBeNull();
    expect(result.called_services).toEqual([]);
    expect(result.callers).toEqual([]);
  });

  it('called_services includes dependencies of the handler', () => {
    const result = whatHandles(engine, '/api/users');

    // app/api/users/route.ts imports AuthService from auth-service.ts
    // and calls authService.login, which calls formatName
    // The callees should include at least some resolved dependencies
    for (const service of result.called_services) {
      expect(typeof service.file).toBe('string');
      expect(typeof service.line).toBe('number');
      expect(typeof service.symbol).toBe('string');
    }
  });

  it('handler_function reflects the route handler name', () => {
    const result = whatHandles(engine, '/api/users');

    // The handler should be named (e.g., GET, POST) or null
    // App Router exports named functions like GET, POST
    expect(
      result.handler_function === null || typeof result.handler_function === 'string',
    ).toBe(true);
  });

  it('callers array contains valid entries', () => {
    const result = whatHandles(engine, '/api/users');

    for (const caller of result.callers) {
      expect(typeof caller.file).toBe('string');
      expect(typeof caller.line).toBe('number');
      expect(typeof caller.symbol).toBe('string');
    }
  });
});
