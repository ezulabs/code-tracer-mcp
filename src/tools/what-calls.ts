import type { TracerEngine } from '../core/engine.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface WhatCallsResult {
  called_by: Array<{ file: string; line: number; symbol: string }>;
  calls_to: Array<{ file: string; line: number; symbol: string }>;
  http_inbound: Array<{ url: string; method: string; caller_file: string; caller_line: number }>;
  http_outbound: Array<{ url: string; method: string; handler_file: string; handler_line: number }>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Parse a "symbol [file:line]" string into structured data.
 * Returns null if the string cannot be parsed.
 */
function parseRef(raw: string): { file: string; line: number; symbol: string } | null {
  const match = raw.match(/^(.+?)\s+\[(.+):(\d+)\]$/);
  if (!match) return null;
  return {
    symbol: match[1],
    file: match[2],
    line: parseInt(match[3], 10),
  };
}

// ---------------------------------------------------------------------------
// whatCalls — find callers/callees of a file with HTTP info
// ---------------------------------------------------------------------------

/**
 * Given a file path, return structured callers/callees and HTTP connections.
 *
 * - `called_by`: functions in other files that call into this file
 * - `calls_to`: functions that this file calls
 * - `http_inbound`: routes whose handler is in this file
 * - `http_outbound`: find HTTP candidate edges going from this file to routes
 *
 * Without the Haiku boundary resolver, `http_outbound` will generally be empty
 * because HTTP boundary edges are not created without the API key.
 */
export function whatCalls(engine: TracerEngine, file: string): WhatCallsResult {
  // Resolve to absolute path for consistent matching
  const absFile = engine.resolveFilePath(file);

  // Get raw callers/callees from the engine
  const { callers: rawCallers, callees: rawCallees } = engine.whatCalls(absFile);

  // Parse into structured arrays
  const called_by: WhatCallsResult['called_by'] = [];
  for (const raw of rawCallers) {
    const parsed = parseRef(raw);
    if (parsed) {
      called_by.push(parsed);
    }
  }

  const calls_to: WhatCallsResult['calls_to'] = [];
  for (const raw of rawCallees) {
    const parsed = parseRef(raw);
    if (parsed) {
      calls_to.push(parsed);
    }
  }

  // HTTP inbound: routes whose handler file matches
  const routes = engine.listRoutes();
  const http_inbound: WhatCallsResult['http_inbound'] = [];
  for (const route of routes) {
    if (route.file === absFile) {
      // Find callers of this route file (from the raw callers above)
      for (const caller of called_by) {
        http_inbound.push({
          url: route.path,
          method: route.method,
          caller_file: caller.file,
          caller_line: caller.line,
        });
      }
      // If no callers found, still report the route exists on this file
      if (called_by.length === 0) {
        http_inbound.push({
          url: route.path,
          method: route.method,
          caller_file: '',
          caller_line: 0,
        });
      }
    }
  }

  // HTTP outbound: check if any callees are in route handler files
  // This requires HTTP boundary edges which only exist with Haiku enabled.
  // Also check the graph for http_call or http_boundary edges.
  const http_outbound: WhatCallsResult['http_outbound'] = [];
  const graph = engine.getGraph();
  const nodes = graph.getNodesByFile(absFile);

  for (const node of nodes) {
    const nodeKey = `${node.file}:${node.line}:${node.col}:${node.symbol}`;
    const outgoing = graph.getOutgoingEdges(nodeKey);
    for (const edge of outgoing) {
      if (edge.kind === 'http_call' || edge.kind === 'http_boundary') {
        const targetNode = graph.getNode(edge.target);
        if (targetNode) {
          // Find the route for the target file
          const targetRoute = routes.find(r => r.file === targetNode.file);
          if (targetRoute) {
            http_outbound.push({
              url: targetRoute.path,
              method: targetRoute.method,
              handler_file: targetNode.file,
              handler_line: targetNode.line,
            });
          }
        }
      }
    }
  }

  return { called_by, calls_to, http_inbound, http_outbound };
}
