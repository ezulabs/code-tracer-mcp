import type { TracerEngine } from '../core/engine.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ListUnmatchedResult {
  orphan_calls: Array<{ file: string; line: number; callee: string }>;
  uncalled_routes: Array<{ file: string; line: number; method: string; path: string }>;
  ambiguous: Array<{ file: string; line: number; callee: string; possible_routes: string[] }>;
}

// ---------------------------------------------------------------------------
// listUnmatched — find orphan HTTP calls, uncalled routes, and ambiguous matches
// ---------------------------------------------------------------------------

/**
 * Scan the graph and routes to identify:
 * - **orphan_calls**: nodes whose outgoing edges include HTTP candidate calls
 *   that do not connect to any known route handler.
 * - **uncalled_routes**: routes that have zero incoming graph edges pointing
 *   to their handler file.
 * - **ambiguous**: calls that could potentially match multiple routes
 *   (rare — returned empty when no HTTP boundary edges exist).
 *
 * Without the Haiku boundary resolver, all HTTP client calls (fetch, axios,
 * etc.) will appear as orphan_calls because no HTTP boundary edges are created.
 */
export function listUnmatched(engine: TracerEngine): ListUnmatchedResult {
  const graph = engine.getGraph();
  const routes = engine.listRoutes();

  // ── Orphan calls ────────────────────────────────────────────────────
  // Walk all edges looking for HTTP candidate calls that have no matching
  // route on the target side. Since HTTP boundary edges only exist with
  // Haiku, we look for nodes that appear to be HTTP calls (by checking
  // if any node's symbol matches common HTTP call patterns).
  const orphan_calls: ListUnmatchedResult['orphan_calls'] = [];
  const httpCallPatterns = /^(fetch|axios|apiGet|apiPost|apiPut|apiPatch|apiDelete|request|get|post|put|patch|del|delete)$/i;

  // Collect route handler files for quick lookup
  const routeFiles = new Set(routes.map(r => r.file));

  graph.forEachNode((key, data) => {
    // Check if this node is an HTTP call candidate by its symbol name
    if (httpCallPatterns.test(data.symbol)) {
      // Check if any outgoing edge leads to a route handler file
      const outgoing = graph.getOutgoingEdges(key);
      const reachesRoute = outgoing.some(edge => {
        const target = graph.getNode(edge.target);
        return target && routeFiles.has(target.file);
      });

      if (!reachesRoute) {
        orphan_calls.push({
          file: data.file,
          line: data.line,
          callee: data.symbol,
        });
      }
    }
  });

  // Also scan for edges with kind === 'http_call' that don't reach a route
  graph.forEachEdge((_key, attrs, source, _target) => {
    if (attrs.kind === 'http_call') {
      const sourceNode = graph.getNode(source);
      if (sourceNode) {
        // Check if there's a matching outgoing http_boundary edge
        const outgoing = graph.getOutgoingEdges(source);
        const hasBoundary = outgoing.some(e => e.kind === 'http_boundary');
        if (!hasBoundary) {
          orphan_calls.push({
            file: sourceNode.file,
            line: sourceNode.line,
            callee: sourceNode.symbol,
          });
        }
      }
    }
  });

  // ── Uncalled routes ─────────────────────────────────────────────────
  // Routes whose handler file has no incoming graph edges from outside.
  const uncalled_routes: ListUnmatchedResult['uncalled_routes'] = [];

  for (const route of routes) {
    const nodesInFile = graph.getNodesByFile(route.file);
    let hasExternalCaller = false;

    for (const node of nodesInFile) {
      const nodeKey = `${node.file}:${node.line}:${node.col}:${node.symbol}`;
      const incoming = graph.getIncomingEdges(nodeKey);
      for (const edge of incoming) {
        const sourceNode = graph.getNode(edge.source);
        if (sourceNode && sourceNode.file !== route.file) {
          hasExternalCaller = true;
          break;
        }
      }
      if (hasExternalCaller) break;
    }

    if (!hasExternalCaller) {
      uncalled_routes.push({
        file: route.file,
        line: route.line,
        method: route.method,
        path: route.path,
      });
    }
  }

  // ── Ambiguous matches ───────────────────────────────────────────────
  // Calls that could match multiple routes. This requires HTTP boundary
  // analysis which is only available with Haiku. Return empty for now.
  const ambiguous: ListUnmatchedResult['ambiguous'] = [];

  return { orphan_calls, uncalled_routes, ambiguous };
}
