import type { TracerEngine } from '../core/engine.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TraceEndpointCaller {
  file: string;
  line: number;
  symbol: string;
}

export interface TraceEndpointResult {
  handler: { file: string; line: number; function_name: string | null } | null;
  trace: string;
  callers: TraceEndpointCaller[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Parse a "symbol [file:line]" string into structured data.
 * Returns null if the string cannot be parsed.
 */
function parseCaller(raw: string): TraceEndpointCaller | null {
  const match = raw.match(/^(.+?)\s+\[(.+):(\d+)\]$/);
  if (!match) return null;
  return {
    symbol: match[1],
    file: match[2],
    line: parseInt(match[3], 10),
  };
}

// ---------------------------------------------------------------------------
// traceEndpoint — trace an HTTP endpoint and return structured info
// ---------------------------------------------------------------------------

/**
 * Given a URL pattern and optional HTTP method, find the matching route,
 * run the trace, and return structured handler info plus callers.
 */
export async function traceEndpoint(
  engine: TracerEngine,
  url: string,
  method?: string,
): Promise<TraceEndpointResult> {
  // Find matching route using pattern matching
  const route = engine.findRoute(url, method);

  // Get the trace text from the engine
  const trace = await engine.traceEndpoint(url, method);

  if (!route) {
    return { handler: null, trace, callers: [] };
  }

  // Build handler info
  const handler = {
    file: route.file,
    line: route.line,
    function_name: route.handler,
  };

  // Find callers of the handler file
  const { callers: rawCallers } = engine.whatCalls(route.file);
  const callers: TraceEndpointCaller[] = [];
  for (const raw of rawCallers) {
    const parsed = parseCaller(raw);
    if (parsed) {
      callers.push(parsed);
    }
  }

  return { handler, trace, callers };
}
