import type { TracerEngine } from '../core/engine.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TraceFromResult {
  /** Human-readable formatted trace output */
  trace: string;
  /** List of unique file paths touched during the trace */
  files_touched: string[];
  /** Number of HTTP boundary crossings */
  boundaries_crossed: number;
  /** External package dependencies encountered */
  external_deps: string[];
  /** Number of Haiku API calls made */
  haiku_calls: number;
  /** Estimated cost in USD (based on Haiku call count) */
  cost_usd: number;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Approximate cost per Haiku API call in USD */
const HAIKU_COST_PER_CALL = 0.00025;

// ---------------------------------------------------------------------------
// Footer parsing
// ---------------------------------------------------------------------------

/**
 * Parse the stats footer from a formatted trace string.
 *
 * Expected footer format:
 *   ---
 *   Files: N | Boundaries: N | External: N | Haiku calls: N (N cached) | Depth: N
 */
function parseFooter(trace: string): {
  files: number;
  boundaries: number;
  external: number;
  haikuCalls: number;
  haikuCached: number;
  depth: number;
} {
  const defaults = {
    files: 0,
    boundaries: 0,
    external: 0,
    haikuCalls: 0,
    haikuCached: 0,
    depth: 0,
  };

  // Find the stats line after '---'
  const footerMatch = trace.match(
    /---\n(.+)$/m,
  );
  if (!footerMatch) return defaults;

  const line = footerMatch[1];

  const filesMatch = line.match(/Files:\s*(\d+)/);
  const boundariesMatch = line.match(/Boundaries:\s*(\d+)/);
  const externalMatch = line.match(/External:\s*(\d+)/);
  const haikuMatch = line.match(/Haiku calls:\s*(\d+)\s*\((\d+)\s*cached\)/);
  const depthMatch = line.match(/Depth:\s*(\d+)/);

  return {
    files: filesMatch ? parseInt(filesMatch[1], 10) : 0,
    boundaries: boundariesMatch ? parseInt(boundariesMatch[1], 10) : 0,
    external: externalMatch ? parseInt(externalMatch[1], 10) : 0,
    haikuCalls: haikuMatch ? parseInt(haikuMatch[1], 10) : 0,
    haikuCached: haikuMatch ? parseInt(haikuMatch[2], 10) : 0,
    depth: depthMatch ? parseInt(depthMatch[1], 10) : 0,
  };
}

// ---------------------------------------------------------------------------
// File extraction
// ---------------------------------------------------------------------------

/**
 * Extract unique file paths from `[file:line]` references in the trace output.
 */
function extractFilesTouched(trace: string): string[] {
  const fileSet = new Set<string>();
  // Match patterns like [/path/to/file.ts:42] or [src/file.ts:10]
  const re = /\[([^\]]+?):(\d+)\]/g;
  let match: RegExpExecArray | null;

  while ((match = re.exec(trace)) !== null) {
    const filePath = match[1];
    // Avoid matching things that look like timestamps or other non-file patterns
    if (filePath && !filePath.includes(' ') && filePath.length > 0) {
      fileSet.add(filePath);
    }
  }

  return Array.from(fileSet);
}

/**
 * Extract external dependency names from `[external: ...]` lines in the trace.
 */
function extractExternalDeps(trace: string): string[] {
  const deps: string[] = [];
  const re = /\[external:\s*([^\]]+)\]/g;
  let match: RegExpExecArray | null;

  while ((match = re.exec(trace)) !== null) {
    deps.push(match[1].trim());
  }

  return deps;
}

// ---------------------------------------------------------------------------
// Main tool function
// ---------------------------------------------------------------------------

/**
 * Trace the call graph starting from a specific file and line number.
 *
 * Wraps `engine.traceFrom()` with enriched structured output including
 * files_touched, boundary counts, and cost estimation.
 */
export async function traceFrom(
  engine: TracerEngine,
  file: string,
  line: number,
  depth?: number,
): Promise<TraceFromResult> {
  const trace = await engine.traceFrom(file, line, depth);

  // Parse stats from the footer
  const footer = parseFooter(trace);

  // Extract file paths from [file:line] references
  const files_touched = extractFilesTouched(trace);

  // Extract external deps from [external: ...] lines
  const external_deps = extractExternalDeps(trace);

  // Estimate cost based on Haiku calls (non-cached only)
  const billableCalls = Math.max(0, footer.haikuCalls - footer.haikuCached);
  const cost_usd = billableCalls * HAIKU_COST_PER_CALL;

  return {
    trace,
    files_touched,
    boundaries_crossed: footer.boundaries,
    external_deps,
    haiku_calls: footer.haikuCalls,
    cost_usd,
  };
}
