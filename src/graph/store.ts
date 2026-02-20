import { DirectedGraph } from 'graphology';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface NodeData {
  file: string;
  line: number;
  col: number;
  symbol: string;
  kind: string;
}

export interface EdgeAttrs {
  kind: string;
  resolution: string;
  confidence?: number;
  metadata?: string;
}

export interface EdgeData extends EdgeAttrs {
  source: string;
  target: string;
}

export interface CycleEntry {
  from: string;
  to: string;
}

export interface DFSResult {
  nodes: NodeData[];
  edges: EdgeData[];
  cycles: CycleEntry[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeNodeKey(data: { file: string; line: number; col: number; symbol: string }): string {
  return `${data.file}:${data.line}:${data.col}:${data.symbol}`;
}

// ---------------------------------------------------------------------------
// GraphStore
// ---------------------------------------------------------------------------

export class GraphStore {
  private graph: DirectedGraph<NodeData, EdgeAttrs>;

  constructor() {
    this.graph = new DirectedGraph<NodeData, EdgeAttrs>();
  }

  // ---- Node operations ---------------------------------------------------

  /**
   * Add a node to the graph. Returns the generated node key.
   */
  addNode(data: NodeData): string {
    const key = makeNodeKey(data);
    this.graph.addNode(key, data);
    return key;
  }

  /**
   * Check whether a node with the given key exists.
   */
  hasNode(key: string): boolean {
    return this.graph.hasNode(key);
  }

  /**
   * Retrieve a node's data by key, or null if not found.
   */
  getNode(key: string): NodeData | null {
    if (!this.graph.hasNode(key)) return null;
    return this.graph.getNodeAttributes(key);
  }

  /**
   * Return all nodes whose `file` attribute matches the given path.
   */
  getNodesByFile(file: string): NodeData[] {
    const result: NodeData[] = [];
    this.graph.forEachNode((_key, attrs) => {
      if (attrs.file === file) {
        result.push(attrs);
      }
    });
    return result;
  }

  // ---- Edge operations ---------------------------------------------------

  /**
   * Add a directed edge between two existing nodes.
   */
  addEdge(sourceKey: string, targetKey: string, attrs: EdgeAttrs): void {
    this.graph.addEdge(sourceKey, targetKey, attrs);
  }

  /**
   * Return all outgoing edges from the given node.
   * If the node does not exist, returns an empty array.
   */
  getOutgoingEdges(nodeKey: string): EdgeData[] {
    if (!this.graph.hasNode(nodeKey)) return [];
    const result: EdgeData[] = [];
    this.graph.forEachOutEdge(nodeKey, (_edge, attrs, source, target) => {
      result.push({ source, target, ...attrs });
    });
    return result;
  }

  /**
   * Return all incoming edges to the given node.
   * If the node does not exist, returns an empty array.
   */
  getIncomingEdges(nodeKey: string): EdgeData[] {
    if (!this.graph.hasNode(nodeKey)) return [];
    const result: EdgeData[] = [];
    this.graph.forEachInEdge(nodeKey, (_edge, attrs, source, target) => {
      result.push({ source, target, ...attrs });
    });
    return result;
  }

  // ---- DFS traversal -----------------------------------------------------

  /**
   * Depth-first search from `startKey` up to `maxDepth` levels deep.
   *
   * Uses a `visited` set (nodes fully processed) and a `path` set (nodes
   * currently on the DFS stack) to detect back-edge cycles.
   */
  dfs(startKey: string, maxDepth: number): DFSResult {
    const nodes: NodeData[] = [];
    const edges: EdgeData[] = [];
    const cycles: CycleEntry[] = [];
    const visited = new Set<string>();
    const path = new Set<string>();

    const visit = (key: string, depth: number): void => {
      if (visited.has(key)) return;

      visited.add(key);
      path.add(key);

      const attrs = this.graph.getNodeAttributes(key);
      nodes.push(attrs);

      if (depth < maxDepth) {
        this.graph.forEachOutEdge(key, (_edge, edgeAttrs, source, target) => {
          edges.push({ source, target, ...edgeAttrs });

          if (path.has(target)) {
            // Back-edge: cycle detected
            cycles.push({ from: source, to: target });
          } else if (!visited.has(target)) {
            visit(target, depth + 1);
          }
        });
      }

      path.delete(key);
    };

    if (this.graph.hasNode(startKey)) {
      visit(startKey, 0);
    }

    return { nodes, edges, cycles };
  }

  // ---- Removal -----------------------------------------------------------

  /**
   * Remove all nodes whose `file` attribute matches, along with all of their
   * connected edges.
   */
  removeByFile(file: string): void {
    const toRemove: string[] = [];
    this.graph.forEachNode((key, attrs) => {
      if (attrs.file === file) {
        toRemove.push(key);
      }
    });
    for (const key of toRemove) {
      this.graph.dropNode(key);
    }
  }

  // ---- Utility -----------------------------------------------------------

  /**
   * Remove all nodes and edges from the graph.
   */
  clear(): void {
    this.graph.clear();
  }

  /**
   * Return the number of nodes in the graph.
   */
  nodeCount(): number {
    return this.graph.order;
  }

  /**
   * Return the number of edges in the graph.
   */
  edgeCount(): number {
    return this.graph.size;
  }

  // ---- Iteration (for persistence) ----------------------------------------

  /**
   * Iterate over all nodes, calling `callback(key, data)` for each.
   */
  forEachNode(callback: (key: string, data: NodeData) => void): void {
    this.graph.forEachNode((key, attrs) => {
      callback(key, attrs);
    });
  }

  /**
   * Iterate over all edges, calling `callback(key, attrs, source, target)` for each.
   */
  forEachEdge(callback: (key: string, attrs: EdgeAttrs, source: string, target: string) => void): void {
    this.graph.forEachEdge((key, attrs, source, target) => {
      callback(key, attrs, source, target);
    });
  }

  /**
   * Merge a node into the graph. If the node already exists, it is skipped.
   * This is used by the persistence layer when loading from the database.
   */
  mergeNode(data: NodeData): string {
    const key = makeNodeKey(data);
    this.graph.mergeNode(key, data);
    return key;
  }

  /**
   * Merge an edge into the graph. If the edge already exists, it is skipped.
   * This is used by the persistence layer when loading from the database.
   */
  mergeEdge(sourceKey: string, targetKey: string, attrs: EdgeAttrs): void {
    this.graph.mergeEdge(sourceKey, targetKey, attrs);
  }
}
