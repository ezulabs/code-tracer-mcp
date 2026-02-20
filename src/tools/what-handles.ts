import type { TracerEngine } from '../core/engine.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface WhatHandlesResult {
  route: { file: string; line: number; method: string; path: string } | null;
  handler_function: string | null;
  called_services: Array<{ file: string; line: number; symbol: string }>;
  callers: Array<{ file: string; line: number; symbol: string }>;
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
// whatHandles — find the handler for a URL and its dependency chain
// ---------------------------------------------------------------------------

/**
 * Given a URL pattern, find the route that handles it and return the handler
 * function, its callees (called services), and its callers.
 */
export function whatHandles(engine: TracerEngine, url: string): WhatHandlesResult {
  // Find matching route using pattern matching
  const route = engine.findRoute(url) ?? null;

  if (!route) {
    return {
      route: null,
      handler_function: null,
      called_services: [],
      callers: [],
    };
  }

  // Get callers and callees for the route's file
  const { callers: rawCallers, callees: rawCallees } = engine.whatCalls(route.file);

  // Parse callees as called_services
  const called_services: WhatHandlesResult['called_services'] = [];
  for (const raw of rawCallees) {
    const parsed = parseRef(raw);
    if (parsed) {
      called_services.push(parsed);
    }
  }

  // Parse callers
  const callers: WhatHandlesResult['callers'] = [];
  for (const raw of rawCallers) {
    const parsed = parseRef(raw);
    if (parsed) {
      callers.push(parsed);
    }
  }

  return {
    route: {
      file: route.file,
      line: route.line,
      method: route.method,
      path: route.path,
    },
    handler_function: route.handler,
    called_services,
    callers,
  };
}
