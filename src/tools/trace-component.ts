import type { TracerEngine } from '../core/engine.js';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TraceComponentResult {
  file: string | null;
  api_calls: Array<{ callee: string; line: number; file: string }>;
  child_components: Array<{ name: string; file: string }>;
  hooks: Array<{ name: string; file: string }>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Check whether a symbol name is PascalCase (likely a component). */
function isPascalCase(name: string): boolean {
  return /^[A-Z][a-zA-Z0-9]*$/.test(name);
}

/** Check whether a symbol name looks like a React hook (starts with `use`). */
function isHookName(name: string): boolean {
  return /^use[A-Z]/.test(name);
}

// ---------------------------------------------------------------------------
// traceComponent — find a component and its dependencies
// ---------------------------------------------------------------------------

/**
 * Given a React component name, find it in the graph and return its
 * api_calls, child_components, and hooks based on outgoing edges.
 */
export function traceComponent(
  engine: TracerEngine,
  name: string,
): TraceComponentResult {
  const graph = engine.getGraph();

  // Search for the component node by name
  let componentFile: string | null = null;
  let componentKey: string | null = null;

  graph.forEachNode((key, data) => {
    if (data.symbol === name) {
      // Prefer nodes with kind === 'component', but accept function matches
      if (data.kind === 'component' || (componentKey === null && isPascalCase(name))) {
        componentFile = data.file;
        componentKey = key;
      }
    }
  });

  if (!componentKey || !componentFile) {
    return { file: null, api_calls: [], child_components: [], hooks: [] };
  }

  // Collect outgoing edges from the component node
  const outgoing = graph.getOutgoingEdges(componentKey);

  const api_calls: TraceComponentResult['api_calls'] = [];
  const child_components: TraceComponentResult['child_components'] = [];
  const hooks: TraceComponentResult['hooks'] = [];

  const seenTargets = new Set<string>();

  for (const edge of outgoing) {
    if (seenTargets.has(edge.target)) continue;
    seenTargets.add(edge.target);

    const targetNode = graph.getNode(edge.target);
    if (!targetNode) continue;

    const symbol = targetNode.symbol;
    const file = targetNode.file;

    if (isHookName(symbol)) {
      hooks.push({ name: symbol, file });
    } else if (targetNode.kind === 'component' || isPascalCase(symbol)) {
      child_components.push({ name: symbol, file });
    } else if (edge.kind === 'http_call' || edge.kind === 'http_boundary') {
      api_calls.push({ callee: symbol, line: targetNode.line, file });
    } else {
      // Default: classify as an api_call if it's a function call
      api_calls.push({ callee: symbol, line: targetNode.line, file });
    }
  }

  // Also check all nodes in the component's file for additional edges
  // (e.g., from nested functions like handleClick)
  const nodesInFile = graph.getNodesByFile(componentFile);
  for (const node of nodesInFile) {
    const nodeKey = `${node.file}:${node.line}:${node.col}:${node.symbol}`;
    if (nodeKey === componentKey) continue;

    const innerOutgoing = graph.getOutgoingEdges(nodeKey);
    for (const edge of innerOutgoing) {
      if (seenTargets.has(edge.target)) continue;
      seenTargets.add(edge.target);

      const targetNode = graph.getNode(edge.target);
      if (!targetNode) continue;

      const symbol = targetNode.symbol;
      const file = targetNode.file;

      if (isHookName(symbol)) {
        hooks.push({ name: symbol, file });
      } else if (targetNode.kind === 'component' || isPascalCase(symbol)) {
        child_components.push({ name: symbol, file });
      } else if (edge.kind === 'http_call' || edge.kind === 'http_boundary') {
        api_calls.push({ callee: symbol, line: targetNode.line, file });
      } else {
        api_calls.push({ callee: symbol, line: targetNode.line, file });
      }
    }
  }

  return { file: componentFile, api_calls, child_components, hooks };
}
