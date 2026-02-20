import { describe, it, expect, beforeEach } from 'vitest';
import { GraphStore } from '../../../src/graph/store.js';

describe('GraphStore', () => {
  let store: GraphStore;

  beforeEach(() => {
    store = new GraphStore();
  });

  it('adds and retrieves nodes', () => {
    store.addNode({ file: '/a.ts', line: 10, col: 0, symbol: 'foo', kind: 'function' });
    const nodes = store.getNodesByFile('/a.ts');
    expect(nodes).toHaveLength(1);
    expect(nodes[0].symbol).toBe('foo');
  });

  it('adds and retrieves edges', () => {
    store.addNode({ file: '/a.ts', line: 10, col: 0, symbol: 'foo', kind: 'function' });
    store.addNode({ file: '/b.ts', line: 20, col: 0, symbol: 'bar', kind: 'function' });
    store.addEdge('/a.ts:10:0:foo', '/b.ts:20:0:bar', { kind: 'calls', resolution: 'ast' });

    const outgoing = store.getOutgoingEdges('/a.ts:10:0:foo');
    expect(outgoing).toHaveLength(1);
    expect(outgoing[0].target).toBe('/b.ts:20:0:bar');
  });

  it('performs DFS traversal', () => {
    store.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    store.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'b', kind: 'function' });
    store.addNode({ file: '/c.ts', line: 1, col: 0, symbol: 'c', kind: 'function' });
    store.addEdge('/a.ts:1:0:a', '/b.ts:1:0:b', { kind: 'calls', resolution: 'ast' });
    store.addEdge('/b.ts:1:0:b', '/c.ts:1:0:c', { kind: 'calls', resolution: 'ast' });

    const visited = store.dfs('/a.ts:1:0:a', 5);
    expect(visited.nodes).toHaveLength(3);
    expect(visited.edges).toHaveLength(2);
  });

  it('detects cycles in DFS', () => {
    store.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    store.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'b', kind: 'function' });
    store.addEdge('/a.ts:1:0:a', '/b.ts:1:0:b', { kind: 'calls', resolution: 'ast' });
    store.addEdge('/b.ts:1:0:b', '/a.ts:1:0:a', { kind: 'calls', resolution: 'ast' });

    const visited = store.dfs('/a.ts:1:0:a', 10);
    expect(visited.cycles).toHaveLength(1);
  });

  it('respects max depth in DFS', () => {
    store.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    store.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'b', kind: 'function' });
    store.addNode({ file: '/c.ts', line: 1, col: 0, symbol: 'c', kind: 'function' });
    store.addEdge('/a.ts:1:0:a', '/b.ts:1:0:b', { kind: 'calls', resolution: 'ast' });
    store.addEdge('/b.ts:1:0:b', '/c.ts:1:0:c', { kind: 'calls', resolution: 'ast' });

    const visited = store.dfs('/a.ts:1:0:a', 1);
    expect(visited.nodes).toHaveLength(2); // a and b, but not c (depth 1)
  });

  it('removes all nodes and edges for a file', () => {
    store.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    store.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'b', kind: 'function' });
    store.addEdge('/a.ts:1:0:a', '/b.ts:1:0:b', { kind: 'calls', resolution: 'ast' });

    store.removeByFile('/a.ts');
    expect(store.getNodesByFile('/a.ts')).toHaveLength(0);
    expect(store.getOutgoingEdges('/a.ts:1:0:a')).toHaveLength(0);
  });

  it('finds incoming edges (reverse lookup)', () => {
    store.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    store.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'b', kind: 'function' });
    store.addEdge('/a.ts:1:0:a', '/b.ts:1:0:b', { kind: 'calls', resolution: 'ast' });

    const incoming = store.getIncomingEdges('/b.ts:1:0:b');
    expect(incoming).toHaveLength(1);
    expect(incoming[0].source).toBe('/a.ts:1:0:a');
  });
});
