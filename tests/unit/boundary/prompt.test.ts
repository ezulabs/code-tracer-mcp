import { describe, it, expect } from 'vitest';
import { buildBoundaryPrompt } from '../../../src/boundary/prompt.js';

describe('buildBoundaryPrompt', () => {
  it('builds a prompt with file path, code snippet, and route list', () => {
    const prompt = buildBoundaryPrompt({
      filePath: 'src/lib/api-client.ts',
      codeSnippet: 'const response = await fetch("/api/users", { method: "POST" });',
      callLine: 5,
      routeList: [
        { method: 'GET', path: '/api/users', file: 'app/api/users/route.ts' },
        { method: 'POST', path: '/api/users', file: 'app/api/users/route.ts' },
      ],
    });

    expect(prompt).toContain('src/lib/api-client.ts');
    expect(prompt).toContain('fetch("/api/users"');
    expect(prompt).toContain('POST /api/users');
    expect(prompt).toContain('GET /api/users');
    expect(prompt).toContain('JSON');
  });

  it('handles empty route list', () => {
    const prompt = buildBoundaryPrompt({
      filePath: 'test.ts',
      codeSnippet: 'fetch("/api/test")',
      callLine: 1,
      routeList: [],
    });
    expect(prompt).toContain('No routes available');
  });
});
