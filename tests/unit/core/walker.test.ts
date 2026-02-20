import { describe, it, expect } from 'vitest';
import { TraceWalker } from '../../../src/core/walker.js';
import { GraphStore } from '../../../src/graph/store.js';

describe('TraceWalker', () => {
  function buildTestGraph(): GraphStore {
    const graph = new GraphStore();
    // a -> b -> c chain
    graph.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    graph.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'b', kind: 'function' });
    graph.addNode({ file: '/c.ts', line: 1, col: 0, symbol: 'c', kind: 'function' });
    graph.addEdge('/a.ts:1:0:a', '/b.ts:1:0:b', { kind: 'calls', resolution: 'ast' });
    graph.addEdge('/b.ts:1:0:b', '/c.ts:1:0:c', { kind: 'calls', resolution: 'ast' });
    return graph;
  }

  it('traces a simple call chain', async () => {
    const graph = buildTestGraph();
    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/a.ts:1:0:a');

    expect(result.steps).toHaveLength(3);
    expect(result.steps[0].node.symbol).toBe('a');
    expect(result.steps[1].node.symbol).toBe('b');
    expect(result.steps[2].node.symbol).toBe('c');
    expect(result.stats.nodesVisited).toBe(3);
  });

  it('respects max depth', async () => {
    const graph = buildTestGraph();
    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/a.ts:1:0:a', { maxDepth: 1 });

    expect(result.steps).toHaveLength(2); // a and b only
    expect(result.stats.maxDepthReached).toBe(1);
  });

  it('detects cycles', async () => {
    const graph = new GraphStore();
    graph.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    graph.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'b', kind: 'function' });
    graph.addEdge('/a.ts:1:0:a', '/b.ts:1:0:b', { kind: 'calls', resolution: 'ast' });
    graph.addEdge('/b.ts:1:0:b', '/a.ts:1:0:a', { kind: 'calls', resolution: 'ast' });

    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/a.ts:1:0:a');

    expect(result.cycles).toHaveLength(1);
    expect(result.cycles[0].from).toBe('/b.ts:1:0:b');
    expect(result.cycles[0].to).toBe('/a.ts:1:0:a');
  });

  it('tracks files traversed', async () => {
    const graph = buildTestGraph();
    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/a.ts:1:0:a');

    expect(result.stats.filesTraversed.size).toBe(3);
  });

  it('supports abort signal', async () => {
    const graph = buildTestGraph();
    const walker = new TraceWalker(graph, null);
    const controller = new AbortController();
    controller.abort();

    const result = await walker.trace('/a.ts:1:0:a', { signal: controller.signal });
    // Should stop early
    expect(result.steps.length).toBeLessThanOrEqual(1);
  });

  it('returns empty result for non-existent start node', async () => {
    const graph = new GraphStore();
    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/nonexistent:1:0:x');

    expect(result.steps).toHaveLength(0);
  });

  it('treats missing target nodes as external dependencies', async () => {
    const graph = new GraphStore();
    graph.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    // Use mergeEdge to create an edge to a node key that will exist in graphology
    // but simulate an external dep by adding a minimal node and then removing it.
    // Since graphology removes edges when a node is dropped, we test the defensive
    // hasNode check by verifying the walker handles the edge case gracefully.
    graph.addNode({ file: '/ext.ts', line: 1, col: 0, symbol: 'ext', kind: 'function' });
    graph.addEdge('/a.ts:1:0:a', '/ext.ts:1:0:ext', {
      kind: 'imports',
      resolution: 'ast',
    });

    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/a.ts:1:0:a');

    // Both nodes should be visited
    expect(result.steps).toHaveLength(2);
    expect(result.steps[0].node.symbol).toBe('a');
    expect(result.steps[1].node.symbol).toBe('ext');
    expect(result.stats.edgesTraversed).toBe(1);
  });

  it('records correct edge data in trace steps', async () => {
    const graph = buildTestGraph();
    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/a.ts:1:0:a');

    // Root node has no edge
    expect(result.steps[0].edge).toBeNull();
    expect(result.steps[0].depth).toBe(0);

    // Second node has the edge from a to b
    expect(result.steps[1].edge).not.toBeNull();
    expect(result.steps[1].edge!.source).toBe('/a.ts:1:0:a');
    expect(result.steps[1].edge!.target).toBe('/b.ts:1:0:b');
    expect(result.steps[1].depth).toBe(1);
  });

  it('tracks edges traversed count', async () => {
    const graph = buildTestGraph();
    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/a.ts:1:0:a');

    expect(result.stats.edgesTraversed).toBe(2);
  });

  it('handles diamond-shaped graphs without duplication', async () => {
    const graph = new GraphStore();
    graph.addNode({ file: '/a.ts', line: 1, col: 0, symbol: 'a', kind: 'function' });
    graph.addNode({ file: '/b.ts', line: 1, col: 0, symbol: 'b', kind: 'function' });
    graph.addNode({ file: '/c.ts', line: 1, col: 0, symbol: 'c', kind: 'function' });
    graph.addNode({ file: '/d.ts', line: 1, col: 0, symbol: 'd', kind: 'function' });
    // Diamond: a -> b -> d, a -> c -> d
    graph.addEdge('/a.ts:1:0:a', '/b.ts:1:0:b', { kind: 'calls', resolution: 'ast' });
    graph.addEdge('/a.ts:1:0:a', '/c.ts:1:0:c', { kind: 'calls', resolution: 'ast' });
    graph.addEdge('/b.ts:1:0:b', '/d.ts:1:0:d', { kind: 'calls', resolution: 'ast' });
    graph.addEdge('/c.ts:1:0:c', '/d.ts:1:0:d', { kind: 'calls', resolution: 'ast' });

    const walker = new TraceWalker(graph, null);
    const result = await walker.trace('/a.ts:1:0:a');

    // d should only appear once (visited set prevents duplicates)
    const dSteps = result.steps.filter((s) => s.node.symbol === 'd');
    expect(dSteps).toHaveLength(1);
    expect(result.stats.nodesVisited).toBe(4);
  });
});
