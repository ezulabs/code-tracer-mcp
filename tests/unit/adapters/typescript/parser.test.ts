import { describe, it, expect } from 'vitest';
import { TypeScriptParser } from '../../../../src/adapters/typescript/parser.js';
import fs from 'fs';
import path from 'path';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../../fixtures/sample-project');

describe('TypeScriptParser', () => {
  const parser = new TypeScriptParser();

  it('extracts imports from a file', () => {
    const content = fs.readFileSync(path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'), 'utf-8');
    const result = parser.parse('src/hooks/useAuth.ts', content);
    expect(result.imports).toHaveLength(1);
    expect(result.imports[0].specifier).toBe('../lib/api-client');
    expect(result.imports[0].names).toContain('apiPost');
    expect(result.imports[0].isExternal).toBe(false);
  });

  it('extracts call expressions', () => {
    const content = fs.readFileSync(path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts'), 'utf-8');
    const result = parser.parse('src/hooks/useAuth.ts', content);
    const callees = result.calls.map((c: { callee: string }) => c.callee);
    expect(callees).toContain('apiPost');
  });

  it('extracts exported definitions', () => {
    const content = fs.readFileSync(path.join(FIXTURE_DIR, 'src/services/auth-service.ts'), 'utf-8');
    const result = parser.parse('src/services/auth-service.ts', content);
    const exported = result.definitions.filter((d: { exported: boolean }) => d.exported);
    const names = exported.map((d: { name: string }) => d.name);
    expect(names).toContain('AuthService');
    expect(names).toContain('User');
  });

  it('identifies HTTP call candidates', () => {
    const content = fs.readFileSync(path.join(FIXTURE_DIR, 'src/lib/api-client.ts'), 'utf-8');
    const result = parser.parse('src/lib/api-client.ts', content);
    const httpCalls = result.calls.filter((c: { isHttpCandidate: boolean }) => c.isHttpCandidate);
    expect(httpCalls.length).toBeGreaterThan(0);
    expect(httpCalls.some((c: { callee: string }) => c.callee === 'fetch')).toBe(true);
  });

  it('extracts JSX elements from TSX files', () => {
    const content = fs.readFileSync(path.join(FIXTURE_DIR, 'src/components/LoginButton.tsx'), 'utf-8');
    const result = parser.parse('src/components/LoginButton.tsx', content);
    expect(result.jsxElements.some((j: { component: string }) => j.component === 'UserProfile')).toBe(true);
  });

  it('extracts function definitions', () => {
    const content = fs.readFileSync(path.join(FIXTURE_DIR, 'src/utils/format.ts'), 'utf-8');
    const result = parser.parse('src/utils/format.ts', content);
    const fnNames = result.definitions
      .filter((d: { kind: string }) => d.kind === 'function')
      .map((d: { name: string }) => d.name);
    expect(fnNames).toContain('formatName');
    expect(fnNames).toContain('formatDate');
  });

  it('marks bare module specifiers as external', () => {
    const result = parser.parse('file.ts', `import React from 'react';\nimport { useState } from 'react';`);
    expect(result.imports).toHaveLength(2);
    expect(result.imports[0].isExternal).toBe(true);
    expect(result.imports[1].isExternal).toBe(true);
  });

  it('marks relative imports as non-external', () => {
    const result = parser.parse('file.ts', `import { foo } from './foo';\nimport { bar } from '../bar';`);
    expect(result.imports[0].isExternal).toBe(false);
    expect(result.imports[1].isExternal).toBe(false);
  });

  it('detects PascalCase function returning JSX as component', () => {
    const content = fs.readFileSync(path.join(FIXTURE_DIR, 'src/components/LoginButton.tsx'), 'utf-8');
    const result = parser.parse('src/components/LoginButton.tsx', content);
    const componentDefs = result.definitions.filter((d: { kind: string }) => d.kind === 'component');
    expect(componentDefs.some((d: { name: string }) => d.name === 'LoginButton')).toBe(true);
  });

  it('detects arrow function components', () => {
    const code = `export const MyWidget = () => { return <div>Hello</div>; };`;
    const result = parser.parse('widget.tsx', code);
    const componentDefs = result.definitions.filter((d: { kind: string }) => d.kind === 'component');
    expect(componentDefs.some((d: { name: string }) => d.name === 'MyWidget')).toBe(true);
  });
});
