import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { loadConfig } from '../../src/config.js';
import type { CodeTracerConfig } from '../../src/config.js';

const FIXTURES_DIR = path.join(import.meta.dirname, '..', 'fixtures', 'sample-project');
const TMP_DIR = path.join(import.meta.dirname, '..', 'tmp', 'config-test');

function makeTmpDir(name: string): string {
  const dir = path.join(TMP_DIR, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function cleanTmpDir(): void {
  try {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

describe('loadConfig', () => {
  beforeEach(() => {
    cleanTmpDir();
  });

  afterEach(() => {
    cleanTmpDir();
  });

  // ── Framework detection ────────────────────────────────────────────

  it('detects Next.js from next.config.js', () => {
    const dir = makeTmpDir('nextjs-js');
    fs.writeFileSync(path.join(dir, 'next.config.js'), 'module.exports = {};');

    const config = loadConfig(dir);
    expect(config.framework).toBe('nextjs');
  });

  it('detects Next.js from next.config.ts', () => {
    const dir = makeTmpDir('nextjs-ts');
    fs.writeFileSync(path.join(dir, 'next.config.ts'), 'export default {};');

    const config = loadConfig(dir);
    expect(config.framework).toBe('nextjs');
  });

  it('detects Next.js from next.config.mjs', () => {
    const dir = makeTmpDir('nextjs-mjs');
    fs.writeFileSync(path.join(dir, 'next.config.mjs'), 'export default {};');

    const config = loadConfig(dir);
    expect(config.framework).toBe('nextjs');
  });

  it('detects Express from package.json dependencies', () => {
    const dir = makeTmpDir('express');
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { express: '^4.18.0' } }),
    );

    const config = loadConfig(dir);
    expect(config.framework).toBe('express');
  });

  it('detects Hono from package.json dependencies', () => {
    const dir = makeTmpDir('hono');
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { hono: '^3.0.0' } }),
    );

    const config = loadConfig(dir);
    expect(config.framework).toBe('express');
  });

  it('detects Fastify from package.json dependencies', () => {
    const dir = makeTmpDir('fastify');
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { fastify: '^4.0.0' } }),
    );

    const config = loadConfig(dir);
    expect(config.framework).toBe('express');
  });

  it('detects Express from package.json devDependencies', () => {
    const dir = makeTmpDir('express-dev');
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ devDependencies: { express: '^4.18.0' } }),
    );

    const config = loadConfig(dir);
    expect(config.framework).toBe('express');
  });

  it('falls back to generic when no framework indicators', () => {
    const dir = makeTmpDir('generic');

    const config = loadConfig(dir);
    expect(config.framework).toBe('generic');
  });

  it('falls back to generic for sample-project fixture (no next.config, no package.json deps)', () => {
    const config = loadConfig(FIXTURES_DIR);
    expect(config.framework).toBe('generic');
  });

  // ── Source directory detection ─────────────────────────────────────

  it('auto-detects source directories that exist', () => {
    const config = loadConfig(FIXTURES_DIR);
    // sample-project has: src/, app/, pages/, server/
    expect(config.sourceDirs).toContain('src');
    expect(config.sourceDirs).toContain('app');
    expect(config.sourceDirs).toContain('pages');
    expect(config.sourceDirs).toContain('server');
  });

  it('includes root as fallback when no known dirs exist', () => {
    const dir = makeTmpDir('empty-project');

    const config = loadConfig(dir);
    expect(config.sourceDirs).toContain('.');
  });

  it('does not include root when known dirs are found', () => {
    const dir = makeTmpDir('has-src');
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });

    const config = loadConfig(dir);
    expect(config.sourceDirs).toContain('src');
    expect(config.sourceDirs).not.toContain('.');
  });

  // ── Defaults ───────────────────────────────────────────────────────

  it('uses sensible defaults when no config file exists', () => {
    const dir = makeTmpDir('defaults');

    const config = loadConfig(dir);

    expect(config.projectRoot).toBe(dir);
    expect(config.extensions).toEqual(['.ts', '.tsx', '.js', '.jsx']);
    expect(config.skipDirs).toContain('node_modules');
    expect(config.skipDirs).toContain('.git');
    expect(config.skipDirs).toContain('dist');
    expect(config.skipDirs).toContain('.next');
    expect(config.dbPath).toBe(path.join(dir, '.code-tracer', 'db.sqlite'));
    expect(config.maxDepth).toBe(20);
    expect(config.maxConcurrent).toBe(3);
  });

  it('sets anthropicApiKey from environment', () => {
    const dir = makeTmpDir('env-key');
    const original = process.env.ANTHROPIC_API_KEY;

    try {
      process.env.ANTHROPIC_API_KEY = 'test-key-123';
      const config = loadConfig(dir);
      expect(config.anthropicApiKey).toBe('test-key-123');
    } finally {
      if (original === undefined) {
        delete process.env.ANTHROPIC_API_KEY;
      } else {
        process.env.ANTHROPIC_API_KEY = original;
      }
    }
  });

  // ── Config file overrides ──────────────────────────────────────────

  it('loads .code-tracer.json overrides', () => {
    const dir = makeTmpDir('overrides');
    fs.writeFileSync(
      path.join(dir, '.code-tracer.json'),
      JSON.stringify({
        framework: 'nextjs',
        maxDepth: 50,
        extensions: ['.ts'],
      }),
    );

    const config = loadConfig(dir);
    expect(config.framework).toBe('nextjs');
    expect(config.maxDepth).toBe(50);
    expect(config.extensions).toEqual(['.ts']);
  });

  it('merges overrides on top of defaults (shallow merge)', () => {
    const dir = makeTmpDir('merge');
    fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(dir, '.code-tracer.json'),
      JSON.stringify({
        maxDepth: 10,
        dbPath: '/custom/db.sqlite',
      }),
    );

    const config = loadConfig(dir);

    // Overridden values
    expect(config.maxDepth).toBe(10);
    expect(config.dbPath).toBe('/custom/db.sqlite');

    // Non-overridden defaults remain
    expect(config.extensions).toEqual(['.ts', '.tsx', '.js', '.jsx']);
    expect(config.maxConcurrent).toBe(3);
    expect(config.skipDirs).toContain('node_modules');

    // Auto-detected values remain
    expect(config.sourceDirs).toContain('src');
  });

  it('ignores malformed .code-tracer.json and uses defaults', () => {
    const dir = makeTmpDir('malformed');
    fs.writeFileSync(path.join(dir, '.code-tracer.json'), '{ bad json }');

    // Should not throw
    const config = loadConfig(dir);
    expect(config.framework).toBe('generic');
    expect(config.maxDepth).toBe(20);
  });

  // ── Next.js takes precedence over Express in package.json ─────────

  it('next.config.* takes precedence over Express in package.json', () => {
    const dir = makeTmpDir('next-and-express');
    fs.writeFileSync(path.join(dir, 'next.config.js'), 'module.exports = {};');
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ dependencies: { express: '^4.18.0' } }),
    );

    const config = loadConfig(dir);
    expect(config.framework).toBe('nextjs');
  });
});
