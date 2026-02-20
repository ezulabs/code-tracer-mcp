import { describe, it, expect } from 'vitest';
import { TypeScriptResolver } from '../../../../src/adapters/typescript/resolver.js';
import path from 'path';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../../fixtures/sample-project');

describe('TypeScriptResolver', () => {
  const resolver = new TypeScriptResolver(FIXTURE_DIR);

  it('resolves relative imports', () => {
    const result = resolver.resolve('../lib/api-client', path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'));
    expect(result.path).not.toBeNull();
    expect(result.path!.endsWith('src/lib/api-client.ts')).toBe(true);
    expect(result.isExternal).toBe(false);
  });

  it('resolves tsconfig paths', () => {
    const result = resolver.resolve('@/services/auth-service', path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'));
    expect(result.path).not.toBeNull();
    expect(result.path!.endsWith('src/services/auth-service.ts')).toBe(true);
    expect(result.isExternal).toBe(false);
  });

  it('marks external imports as external', () => {
    const result = resolver.resolve('react', path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'));
    expect(result.isExternal).toBe(true);
    expect(result.path).toBeNull();
  });

  it('returns null path for non-existent modules', () => {
    const result = resolver.resolve('./nonexistent', path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'));
    expect(result.path).toBeNull();
  });
});
