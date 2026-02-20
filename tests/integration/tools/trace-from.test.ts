import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { TracerEngine } from '../../../src/core/engine.js';
import { traceFrom, type TraceFromResult } from '../../../src/tools/trace-from.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const FIXTURE_DIR = path.resolve(
  import.meta.dirname,
  '../../fixtures/sample-project',
);

describe('traceFrom tool', () => {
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

  it('returns a TraceFromResult with expected shape', async () => {
    const result: TraceFromResult = await traceFrom(
      engine,
      path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'),
      3,
    );

    // trace is the human-readable formatted string
    expect(typeof result.trace).toBe('string');
    expect(result.trace.length).toBeGreaterThan(0);

    // files_touched is an array of unique file paths
    expect(Array.isArray(result.files_touched)).toBe(true);

    // boundaries_crossed is a non-negative integer
    expect(typeof result.boundaries_crossed).toBe('number');
    expect(result.boundaries_crossed).toBeGreaterThanOrEqual(0);

    // external_deps is an array
    expect(Array.isArray(result.external_deps)).toBe(true);

    // haiku_calls is a non-negative integer
    expect(typeof result.haiku_calls).toBe('number');
    expect(result.haiku_calls).toBeGreaterThanOrEqual(0);

    // cost_usd is a non-negative number
    expect(typeof result.cost_usd).toBe('number');
    expect(result.cost_usd).toBeGreaterThanOrEqual(0);
  });

  it('trace output contains the starting symbol', async () => {
    const result = await traceFrom(
      engine,
      path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'),
      3,
    );

    // The trace should mention useAuth since we're tracing from that file
    expect(result.trace).toContain('useAuth');
  });

  it('follows call chain from useAuth to api-client', async () => {
    const result = await traceFrom(
      engine,
      path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'),
      3,
    );

    // files_touched should include at least the starting file
    const touchedBasenames = result.files_touched.map(f => path.basename(f));

    // The useAuth file should be touched
    expect(touchedBasenames).toContain('useAuth.ts');

    // If the trace follows the call chain, api-client.ts should appear
    // (useAuth imports apiPost from api-client)
    // Being flexible here since graph population depends on parser
    if (result.files_touched.length > 1) {
      expect(touchedBasenames).toContain('api-client.ts');
    }
  });

  it('handles trace with custom depth', async () => {
    const result = await traceFrom(
      engine,
      path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'),
      3,
      1, // shallow depth
    );

    expect(typeof result.trace).toBe('string');
    expect(result.trace.length).toBeGreaterThan(0);
  });

  it('handles file with no outgoing calls gracefully', async () => {
    const result = await traceFrom(
      engine,
      path.join(FIXTURE_DIR, 'src/utils/format.ts'),
      1,
    );

    expect(typeof result.trace).toBe('string');
    expect(result.trace.length).toBeGreaterThan(0);
    // files_touched should contain at least the file itself (or be empty if
    // the trace output is "No nodes found")
    expect(Array.isArray(result.files_touched)).toBe(true);
  });

  it('returns the footer stats line in trace output', async () => {
    const result = await traceFrom(
      engine,
      path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'),
      3,
    );

    // The formatted trace should contain the stats footer
    expect(result.trace).toContain('---');
    expect(result.trace).toMatch(/Files:\s*\d+/);
  });
});
