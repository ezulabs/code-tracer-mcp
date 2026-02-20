import { describe, it, expect } from 'vitest';
import { formatTrace } from '../../../src/core/formatter.js';

describe('formatTrace', () => {
  it('formats a simple call chain', () => {
    const result = {
      steps: [
        { node: { file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' }, edge: null, depth: 0 },
        { node: { file: '/b.ts', line: 5, col: 0, symbol: 'b', kind: 'function' }, edge: { source: '/a.ts:1:0:a', target: '/b.ts:5:0:b', kind: 'calls', resolution: 'ast' }, depth: 1 },
        { node: { file: '/c.ts', line: 10, col: 0, symbol: 'c', kind: 'function' }, edge: { source: '/b.ts:5:0:b', target: '/c.ts:10:0:c', kind: 'calls', resolution: 'ast' }, depth: 2 },
      ],
      cycles: [],
      externalDeps: [],
      stats: { nodesVisited: 3, edgesTraversed: 2, filesTraversed: new Set(['/a.ts', '/b.ts', '/c.ts']), haikuCalls: 0, haikuCached: 0, maxDepthReached: 2 },
    };

    const output = formatTrace(result);
    expect(output).toContain('a()');
    expect(output).toContain('→ calls b()');
    expect(output).toContain('→ calls c()');
    expect(output).toContain('Files: 3');
  });

  it('formats HTTP boundary crossings', () => {
    const result = {
      steps: [
        { node: { file: '/api.ts', line: 1, col: 0, symbol: 'fetchUsers', kind: 'function' }, edge: null, depth: 0 },
        { node: { file: '/route.ts', line: 5, col: 0, symbol: 'GET', kind: 'function' }, edge: { source: '/api.ts:1:0:fetchUsers', target: '/route.ts:5:0:GET', kind: 'http', resolution: 'haiku', metadata: 'GET /api/users' }, depth: 1, boundary: { matchedRoute: 'GET /api/users', targetFile: '/route.ts', confidence: 0.95, cached: false } },
      ],
      cycles: [],
      externalDeps: [],
      stats: { nodesVisited: 2, edgesTraversed: 1, filesTraversed: new Set(['/api.ts', '/route.ts']), haikuCalls: 1, haikuCached: 0, maxDepthReached: 1 },
    };

    const output = formatTrace(result);
    expect(output).toContain('HTTP BOUNDARY');
    expect(output).toContain('Boundaries: 1');
    expect(output).toContain('Haiku calls: 1');
  });

  it('formats cycles', () => {
    const result = {
      steps: [
        { node: { file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' }, edge: null, depth: 0 },
      ],
      cycles: [{ from: '/b.ts:1:0:b', to: '/a.ts:1:0:a' }],
      externalDeps: [],
      stats: { nodesVisited: 1, edgesTraversed: 0, filesTraversed: new Set(['/a.ts']), haikuCalls: 0, haikuCached: 0, maxDepthReached: 0 },
    };

    const output = formatTrace(result);
    expect(output).toContain('Cycle detected');
  });

  it('formats external dependencies', () => {
    const result = {
      steps: [
        { node: { file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' }, edge: null, depth: 0 },
      ],
      cycles: [],
      externalDeps: ['react', 'lodash'],
      stats: { nodesVisited: 1, edgesTraversed: 0, filesTraversed: new Set(['/a.ts']), haikuCalls: 0, haikuCached: 0, maxDepthReached: 0 },
    };

    const output = formatTrace(result);
    expect(output).toContain('External: 2');
    expect(output).toContain('react');
    expect(output).toContain('lodash');
  });

  it('handles empty trace', () => {
    const result = {
      steps: [],
      cycles: [],
      externalDeps: [],
      stats: { nodesVisited: 0, edgesTraversed: 0, filesTraversed: new Set<string>(), haikuCalls: 0, haikuCached: 0, maxDepthReached: 0 },
    };

    const output = formatTrace(result);
    expect(output).toContain('Files: 0');
  });
});
