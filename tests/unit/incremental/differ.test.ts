import { describe, it, expect } from 'vitest';
import { StructuralDiffer } from '../../../src/incremental/differ.js';

describe('StructuralDiffer', () => {
  const differ = new StructuralDiffer('typescript');

  it('returns none when only whitespace changes', () => {
    const old = 'function foo() {\n  return 1;\n}';
    const updated = 'function foo() {\n  return  1;\n}';
    expect(differ.classify(old, updated)).toBe('none');
  });

  it('returns body_only when function body changes', () => {
    const old = 'function foo() {\n  return 1;\n}';
    const updated = 'function foo() {\n  return 2;\n}';
    expect(differ.classify(old, updated)).toBe('body_only');
  });

  it('returns calls_changed when a call expression is added', () => {
    const old = 'function foo() {\n  return 1;\n}';
    const updated = 'function foo() {\n  bar();\n  return 1;\n}';
    expect(differ.classify(old, updated)).toBe('calls_changed');
  });

  it('returns exports_changed when an export is added', () => {
    const old = 'function foo() { return 1; }';
    const updated = 'export function foo() { return 1; }';
    expect(differ.classify(old, updated)).toBe('exports_changed');
  });

  it('returns imports_changed when an import is added', () => {
    const old = 'function foo() { return 1; }';
    const updated = "import { bar } from './bar';\nfunction foo() { return 1; }";
    expect(differ.classify(old, updated)).toBe('imports_changed');
  });
});
