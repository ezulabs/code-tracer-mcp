import { describe, it, expect } from 'vitest';
import { AdapterRegistry } from '../../../src/adapters/registry.js';
import type { LanguageAdapter } from '../../../src/adapters/interface.js';

function makeStubAdapter(id: string, extensions: string[]): LanguageAdapter {
  return {
    id,
    extensions,
    parseFile: () => ({ file: '', definitions: [], calls: [], imports: [], jsxElements: [] }),
    resolveImport: () => null,
    treeSitterLanguage: () => null as any,
    classifyChange: () => 'none',
    discoverRoutes: () => [],
    isHttpCallCandidate: () => false,
  };
}

describe('AdapterRegistry', () => {
  it('registers and retrieves adapters by id', () => {
    const registry = new AdapterRegistry();
    const adapter = makeStubAdapter('typescript', ['.ts', '.tsx']);
    registry.register(adapter);
    expect(registry.get('typescript')).toBe(adapter);
  });

  it('retrieves adapters by file extension', () => {
    const registry = new AdapterRegistry();
    const adapter = makeStubAdapter('typescript', ['.ts', '.tsx', '.js', '.jsx']);
    registry.register(adapter);
    expect(registry.getForFile('src/app.ts')).toBe(adapter);
    expect(registry.getForFile('src/app.tsx')).toBe(adapter);
    expect(registry.getForFile('src/app.py')).toBeNull();
  });

  it('lists all registered adapters', () => {
    const registry = new AdapterRegistry();
    registry.register(makeStubAdapter('typescript', ['.ts']));
    registry.register(makeStubAdapter('python', ['.py']));
    expect(registry.list()).toHaveLength(2);
  });

  it('returns supported extensions', () => {
    const registry = new AdapterRegistry();
    registry.register(makeStubAdapter('typescript', ['.ts', '.tsx']));
    expect(registry.supportedExtensions()).toEqual(['.ts', '.tsx']);
  });
});
