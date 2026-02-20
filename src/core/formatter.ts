import type { TraceResult } from './walker.js';

/**
 * Format a TraceResult into a human-readable indented tree string.
 *
 * Output format:
 *   Root symbol() [file:line]
 *     → calls child() [file:line]
 *       → calls grandchild() [file:line]  ← HTTP BOUNDARY
 *         → METHOD /path [file:line]
 *
 *   ⚡ Cycle detected: from → to
 *
 *   [external: package-name]
 *
 *   ---
 *   Files: N | Boundaries: N | External: N | Haiku calls: N (N cached) | Depth: N
 */
export function formatTrace(result: TraceResult): string {
  const lines: string[] = [];
  let boundaryCount = 0;

  // Format steps as an indented tree
  for (const step of result.steps) {
    const { node, edge, depth, boundary } = step;
    const indent = '  '.repeat(depth);
    const location = `[${node.file}:${node.line}]`;

    if (edge === null) {
      // Root node — no edge, just display the symbol
      lines.push(`${indent}${node.symbol}() ${location}`);
    } else if (edge.kind === 'http' && boundary) {
      // HTTP boundary crossing
      boundaryCount++;
      const boundaryIndent = '  '.repeat(depth);

      // Show the boundary call with ← HTTP BOUNDARY marker
      // The edge metadata contains something like "GET /api/users"
      lines.push(`${boundaryIndent}\u2192 calls ${node.symbol}()  \u2190 HTTP BOUNDARY`);

      // If the boundary resolved to a route, show it on the next line
      if (boundary.matchedRoute && boundary.targetFile) {
        const nextIndent = '  '.repeat(depth + 1);
        lines.push(`${nextIndent}\u2192 ${boundary.matchedRoute} ${location}`);
      }
    } else {
      // Normal call edge
      lines.push(`${indent}\u2192 calls ${node.symbol}() ${location}`);
    }
  }

  // Format cycles
  if (result.cycles.length > 0) {
    lines.push('');
    for (const cycle of result.cycles) {
      // Extract symbol names from the "file:line:col:symbol" format
      const fromSymbol = extractSymbol(cycle.from);
      const toSymbol = extractSymbol(cycle.to);
      lines.push(`\u26A1 Cycle detected: ${fromSymbol} \u2192 ${toSymbol}`);
    }
  }

  // Format external dependencies
  if (result.externalDeps.length > 0) {
    lines.push('');
    for (const dep of result.externalDeps) {
      lines.push(`[external: ${dep}]`);
    }
  }

  // Footer
  lines.push('');
  lines.push('---');

  const { stats } = result;
  const filesCount = stats.filesTraversed.size;
  const summaryParts = [
    `Files: ${filesCount}`,
    `Boundaries: ${boundaryCount}`,
    `External: ${result.externalDeps.length}`,
    `Haiku calls: ${stats.haikuCalls} (${stats.haikuCached} cached)`,
    `Depth: ${stats.maxDepthReached}`,
  ];
  lines.push(summaryParts.join(' | '));

  return lines.join('\n');
}

/**
 * Extract a symbol name from a compound key like "/file.ts:1:0:symbolName".
 * Falls back to the full string if the format doesn't match.
 */
function extractSymbol(key: string): string {
  const parts = key.split(':');
  // Expected format: file:line:col:symbol — symbol is the last part
  if (parts.length >= 4) {
    return parts[parts.length - 1];
  }
  return key;
}
