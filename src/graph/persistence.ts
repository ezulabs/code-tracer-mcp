import { Database } from '../db.js';
import { GraphStore } from './store.js';
import type { FileIndex } from '../adapters/interface.js';

// ---------------------------------------------------------------------------
// GraphPersistence — bridges GraphStore (graphology) and Database (SQLite)
// ---------------------------------------------------------------------------

export class GraphPersistence {
  constructor(private db: Database) {}

  // ── Graph save / load ──────────────────────────────────────────────

  /**
   * Save all nodes and edges from a GraphStore to SQLite.
   * Runs inside a transaction for performance and atomicity.
   */
  save(store: GraphStore): void {
    this.db.transaction(() => {
      // Phase 1: Upsert all nodes and build a mapping from graph key → DB id
      const keyToId = new Map<string, number>();

      store.forEachNode((key, data) => {
        const id = this.db.upsertNode({
          file: data.file,
          line: data.line,
          col: data.col,
          symbol: data.symbol,
          kind: data.kind,
        });
        keyToId.set(key, id);
      });

      // Phase 2: Upsert all edges using the DB ids
      store.forEachEdge((_key, attrs, source, target) => {
        const sourceId = keyToId.get(source);
        const targetId = keyToId.get(target);
        if (sourceId === undefined || targetId === undefined) {
          return; // skip edges with missing nodes (shouldn't happen)
        }

        const edgeId = this.db.upsertEdge({
          sourceId,
          targetId,
          kind: attrs.kind,
          resolution: attrs.resolution,
          confidence: attrs.confidence,
          metadata: attrs.metadata ?? undefined,
        });

        // Add edge provenance from the source node's file
        const sourceNode = store.getNode(source);
        if (sourceNode) {
          this.db.addEdgeProvenance(edgeId, sourceNode.file);
        }
      });
    });
  }

  /**
   * Load all nodes and edges from SQLite into a new GraphStore.
   */
  load(): GraphStore {
    const store = new GraphStore();

    // Phase 1: Load all nodes and build a mapping from DB id → graph key
    const idToKey = new Map<number, string>();
    const nodes = this.db.getAllNodes();

    for (const node of nodes) {
      const key = store.mergeNode({
        file: node.file,
        line: node.line,
        col: node.col,
        symbol: node.symbol,
        kind: node.kind,
      });
      idToKey.set(node.id, key);
    }

    // Phase 2: Load all edges and reconnect using the key mapping
    const edges = this.db.getAllEdges();

    for (const edge of edges) {
      const sourceKey = idToKey.get(edge.sourceId);
      const targetKey = idToKey.get(edge.targetId);
      if (sourceKey === undefined || targetKey === undefined) {
        continue; // skip edges with missing nodes
      }

      store.mergeEdge(sourceKey, targetKey, {
        kind: edge.kind,
        resolution: edge.resolution,
        confidence: edge.confidence,
        metadata: edge.metadata ?? undefined,
      });
    }

    return store;
  }

  // ── FileIndex save / load ──────────────────────────────────────────

  /**
   * Save a parsed FileIndex for a file. The FileIndex is serialized to JSON
   * and stored as a Buffer in the files table's index_data column.
   */
  saveFileIndex(filePath: string, index: FileIndex, contentHash: string, mtimeMs: number): void {
    const indexData = Buffer.from(JSON.stringify(index), 'utf-8');
    this.db.upsertFile({
      path: filePath,
      contentHash,
      mtimeMs,
      indexData,
      parsedAt: Date.now(),
    });
  }

  /**
   * Load a previously saved FileIndex for a file.
   * Returns null if the file has not been indexed.
   */
  loadFileIndex(filePath: string): FileIndex | null {
    const record = this.db.getFile(filePath);
    if (!record) return null;

    const json = record.indexData.toString('utf-8');
    return JSON.parse(json) as FileIndex;
  }
}
