import type { GraphStore, NodeData, EdgeData } from '../graph/store.js';
import type { BoundaryResolver, BoundaryResult } from '../boundary/resolver.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TraceStep {
  node: NodeData;
  edge: EdgeData | null; // null for root node
  depth: number;
  boundary?: BoundaryResult; // present if this step crossed an HTTP boundary
}

export interface TraceResult {
  steps: TraceStep[];
  cycles: Array<{ from: string; to: string }>;
  externalDeps: string[]; // external package names encountered
  stats: {
    nodesVisited: number;
    edgesTraversed: number;
    filesTraversed: Set<string>;
    haikuCalls: number;
    haikuCached: number;
    maxDepthReached: number;
  };
}

export interface TraceOptions {
  maxDepth?: number; // default 20
  signal?: AbortSignal; // for cancellation
}

// ---------------------------------------------------------------------------
// TraceWalker
// ---------------------------------------------------------------------------

export class TraceWalker {
  constructor(
    private graph: GraphStore,
    private boundaryResolver: BoundaryResolver | null,
  ) {}

  async trace(startKey: string, options?: TraceOptions): Promise<TraceResult> {
    const maxDepth = options?.maxDepth ?? 20;
    const signal = options?.signal;

    const steps: TraceStep[] = [];
    const cycles: Array<{ from: string; to: string }> = [];
    const externalDeps: string[] = [];

    const visited = new Set<string>();
    const path = new Set<string>(); // current DFS path for cycle detection

    const stats = {
      nodesVisited: 0,
      edgesTraversed: 0,
      filesTraversed: new Set<string>(),
      haikuCalls: 0,
      haikuCached: 0,
      maxDepthReached: 0,
    };

    // Check if start node exists
    if (!this.graph.hasNode(startKey)) {
      return { steps, cycles, externalDeps, stats };
    }

    const visit = async (
      key: string,
      depth: number,
      incomingEdge: EdgeData | null,
      boundary?: BoundaryResult,
    ): Promise<void> => {
      // Check abort signal
      if (signal?.aborted) return;

      // Cycle detection: if the node is on the current path, record cycle
      if (path.has(key)) {
        cycles.push({ from: incomingEdge?.source ?? key, to: key });
        return;
      }

      // Skip already-visited nodes (no cycle, just convergence)
      if (visited.has(key)) return;

      // Check depth limit
      if (depth > maxDepth) return;

      // Get node data
      const node = this.graph.getNode(key);
      if (!node) {
        // Target node doesn't exist in graph — treat as external dep
        externalDeps.push(key);
        return;
      }

      // Mark visited and add to current path
      visited.add(key);
      path.add(key);

      // Update stats
      stats.nodesVisited++;
      stats.filesTraversed.add(node.file);
      if (depth > stats.maxDepthReached) {
        stats.maxDepthReached = depth;
      }

      // Record the trace step
      const step: TraceStep = {
        node,
        edge: incomingEdge,
        depth,
      };
      if (boundary) {
        step.boundary = boundary;
      }
      steps.push(step);

      // Check depth before recursing into children
      if (depth >= maxDepth) {
        path.delete(key);
        return;
      }

      // Get outgoing edges and recurse
      const outgoing = this.graph.getOutgoingEdges(key);
      for (const edge of outgoing) {
        if (signal?.aborted) break;

        stats.edgesTraversed++;

        const targetKey = edge.target;

        // Check if target exists in graph — if not, external dep
        if (!this.graph.hasNode(targetKey)) {
          externalDeps.push(targetKey);
          continue;
        }

        if (edge.kind === 'http' && this.boundaryResolver) {
          // HTTP boundary crossing — resolve via Haiku
          const targetNode = this.graph.getNode(targetKey);
          if (targetNode) {
            stats.haikuCalls++;
            const boundaryResult = await this.boundaryResolver.resolve(
              targetNode.file,
              '', // content not available in graph; caller should provide or adapter should read
              targetNode.line,
            );
            if (boundaryResult.cached) {
              stats.haikuCached++;
            }
            await visit(targetKey, depth + 1, edge, boundaryResult);
          }
        } else {
          // Normal edge (calls, imports, etc.) — recurse
          await visit(targetKey, depth + 1, edge);
        }
      }

      // Backtrack: remove from current path
      path.delete(key);
    };

    await visit(startKey, 0, null);

    return { steps, cycles, externalDeps, stats };
  }
}
