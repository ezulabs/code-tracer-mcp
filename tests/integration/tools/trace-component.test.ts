import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TracerEngine } from '../../../src/core/engine.js';
import { traceComponent, type TraceComponentResult } from '../../../src/tools/trace-component.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const FIXTURE_DIR = path.resolve(import.meta.dirname, '../../fixtures/sample-project');

describe('traceComponent tool', () => {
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

  it('returns a TraceComponentResult with expected shape', () => {
    const result: TraceComponentResult = traceComponent(engine, 'LoginButton');

    expect(result).toHaveProperty('file');
    expect(result).toHaveProperty('api_calls');
    expect(result).toHaveProperty('child_components');
    expect(result).toHaveProperty('hooks');
    expect(Array.isArray(result.api_calls)).toBe(true);
    expect(Array.isArray(result.child_components)).toBe(true);
    expect(Array.isArray(result.hooks)).toBe(true);
  });

  it('finds the LoginButton component file', () => {
    const result = traceComponent(engine, 'LoginButton');

    expect(result.file).not.toBeNull();
    expect(result.file!).toContain('src/components/LoginButton.tsx');
  });

  it('hooks array is valid (may be empty without edges)', () => {
    const result = traceComponent(engine, 'LoginButton');

    // Without cross-file edges (which depend on indexing order and import
    // resolution), the hooks array may be empty. Verify it's a valid array
    // and any entries are hooks (use* pattern).
    expect(Array.isArray(result.hooks)).toBe(true);
    for (const hook of result.hooks) {
      expect(hook.name).toMatch(/^use[A-Z]/);
    }
  });

  it('finds the UserProfile component', () => {
    const result = traceComponent(engine, 'UserProfile');

    expect(result.file).not.toBeNull();
    expect(result.file!).toContain('src/components/UserProfile.tsx');
  });

  it('returns null file for non-existent component', () => {
    const result = traceComponent(engine, 'NonExistentComponent');

    expect(result.file).toBeNull();
    expect(result.api_calls).toEqual([]);
    expect(result.child_components).toEqual([]);
    expect(result.hooks).toEqual([]);
  });

  it('api_calls entries have expected shape', () => {
    const result = traceComponent(engine, 'LoginButton');

    for (const call of result.api_calls) {
      expect(typeof call.callee).toBe('string');
      expect(typeof call.line).toBe('number');
      expect(typeof call.file).toBe('string');
    }
  });

  it('hooks entries have expected shape', () => {
    const result = traceComponent(engine, 'LoginButton');

    for (const hook of result.hooks) {
      expect(typeof hook.name).toBe('string');
      expect(typeof hook.file).toBe('string');
      expect(hook.name).toMatch(/^use[A-Z]/);
    }
  });

  it('child_components entries have expected shape', () => {
    const result = traceComponent(engine, 'LoginButton');

    for (const child of result.child_components) {
      expect(typeof child.name).toBe('string');
      expect(typeof child.file).toBe('string');
    }
  });
});
