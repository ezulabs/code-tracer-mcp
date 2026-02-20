import type { TracerEngine } from '../core/engine.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ListRoutesResult {
  method: string;
  path: string;
  file: string;
  line: number;
  handler: string | null;
  discovery: string;
  caller_count: number;
}

// ---------------------------------------------------------------------------
// listRoutes — enriches engine.listRoutes() with caller_count
// ---------------------------------------------------------------------------

/**
 * Return all discovered routes, enriched with a `caller_count` field that
 * indicates how many callers reference the route's handler file.
 *
 * `caller_count` is computed by calling `engine.whatCalls(route.file)` and
 * counting the callers array length.  When the graph does not yet contain
 * HTTP boundary edges (requires the Haiku-backed BoundaryResolver), the
 * count will default to 0.
 */
export function listRoutes(engine: TracerEngine): ListRoutesResult[] {
  const routes = engine.listRoutes();

  // Cache whatCalls results per file to avoid redundant graph walks.
  const callerCountByFile = new Map<string, number>();

  return routes.map((route) => {
    let callerCount = callerCountByFile.get(route.file);

    if (callerCount === undefined) {
      try {
        const { callers } = engine.whatCalls(route.file);
        callerCount = callers.length;
      } catch {
        callerCount = 0;
      }
      callerCountByFile.set(route.file, callerCount);
    }

    return {
      method: route.method,
      path: route.path,
      file: route.file,
      line: route.line,
      handler: route.handler,
      discovery: route.discovery,
      caller_count: callerCount,
    };
  });
}
