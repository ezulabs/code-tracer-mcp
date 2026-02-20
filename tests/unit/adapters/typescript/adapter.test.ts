import { describe, it, expect } from 'vitest';
import { TypeScriptAdapter } from '../../../../src/adapters/typescript/adapter.js';
import fs from 'fs';
import path from 'path';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../../fixtures/sample-project');

describe('TypeScriptAdapter', () => {
  const adapter = new TypeScriptAdapter(FIXTURE_DIR);

  it('has correct id and extensions', () => {
    expect(adapter.id).toBe('typescript');
    expect(adapter.extensions).toContain('.ts');
    expect(adapter.extensions).toContain('.tsx');
  });

  it('parseFile returns FileIndex with resolved imports', () => {
    const filePath = path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts');
    const content = fs.readFileSync(filePath, 'utf-8');
    const result = adapter.parseFile(filePath, content);

    expect(result.imports).toHaveLength(1);
    expect(result.imports[0].specifier).toBe('../lib/api-client');
    // Import should be resolved to absolute path
    expect(result.imports[0].resolvedFile).not.toBeNull();
    expect(result.imports[0].resolvedFile!.endsWith('api-client.ts')).toBe(true);
    expect(result.imports[0].isExternal).toBe(false);
  });

  it('resolveImport returns resolved path', () => {
    const fromFile = path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts');
    const resolved = adapter.resolveImport('../lib/api-client', fromFile);
    expect(resolved).not.toBeNull();
    expect(resolved!.endsWith('api-client.ts')).toBe(true);
  });

  it('isHttpCallCandidate identifies HTTP patterns', () => {
    expect(adapter.isHttpCallCandidate('fetch')).toBe(true);
    expect(adapter.isHttpCallCandidate('axios.get')).toBe(true);
    expect(adapter.isHttpCallCandidate('apiClient.post')).toBe(true);
    expect(adapter.isHttpCallCandidate('console.log')).toBe(false);
  });

  it('classifyChange returns appropriate change kinds', () => {
    expect(adapter.classifyChange([])).toBe('none');
    expect(adapter.classifyChange(['function_body'])).toBe('body_only');
    expect(adapter.classifyChange(['import_statement'])).toBe('imports_changed');
    expect(adapter.classifyChange(['call_expression'])).toBe('calls_changed');
  });

  it('discovers all routes from sample project', () => {
    const routes = adapter.discoverRoutes(FIXTURE_DIR);
    const paths = routes.map((r: { method: string; path: string }) => `${r.method} ${r.path}`);
    expect(paths).toContain('GET /api/users');
    expect(paths).toContain('POST /api/auth/login');
    expect(paths).toContain('GET /api/health');
    expect(paths).toContain('POST /api/login');
    expect(paths).toContain('ALL /api/legacy');
  });
});
