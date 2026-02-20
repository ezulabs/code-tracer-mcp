import xxhash from 'xxhash-wasm';
import type { LanguageAdapter, FileIndex, ChangeKind } from '../adapters/interface.js';
import type { GraphStore } from '../graph/store.js';
import type { Database } from '../db.js';
import { GraphPersistence } from '../graph/persistence.js';

// ---------------------------------------------------------------------------
// xxhash singleton
// ---------------------------------------------------------------------------

let xxhashInstance: Awaited<ReturnType<typeof xxhash>> | null = null;

async function getXxhash() {
  if (!xxhashInstance) {
    xxhashInstance = await xxhash();
  }
  return xxhashInstance;
}

// ---------------------------------------------------------------------------
// IncrementalUpdater
// ---------------------------------------------------------------------------

/**
 * Orchestrates incremental updates when a file changes:
 *   1. Hash the new content to skip unchanged files
 *   2. Compare old vs new FileIndex to classify the change
 *   3. Patch the in-memory graph and persist to the database
 */
export class IncrementalUpdater {
  private adapter: LanguageAdapter;
  private graph: GraphStore;
  private db: Database;
  private persistence: GraphPersistence;

  constructor(adapter: LanguageAdapter, graph: GraphStore, db: Database) {
    this.adapter = adapter;
    this.graph = graph;
    this.db = db;
    this.persistence = new GraphPersistence(db);
  }

  /**
   * Process an update for a single file. Returns the kind of change detected.
   *
   * Flow:
   *  1. Compute content hash — bail early if unchanged
   *  2. Parse the new content into a FileIndex
   *  3. Load the old FileIndex (if any) and classify the change
   *  4. Depending on the change kind, update graph + DB
   *  5. Persist the new file record
   */
  async updateFile(filePath: string, newContent: string): Promise<ChangeKind> {
    // 1. Compute content hash
    const h = await getXxhash();
    const newHash = h.h64ToString(newContent);

    // 2. Check stored file record
    const storedRecord = this.db.getFile(filePath);
    if (storedRecord && storedRecord.contentHash === newHash) {
      return 'none';
    }

    // 3. Parse the new content
    const newIndex = this.adapter.parseFile(filePath, newContent);

    // 4. Load old FileIndex and classify change
    const oldIndex = this.persistence.loadFileIndex(filePath);
    const changeKind = oldIndex
      ? this.classifyFromIndices(oldIndex, newIndex)
      : 'imports_changed'; // treat new files as full structural change

    // 5. Apply graph updates based on change kind
    if (changeKind === 'none' || changeKind === 'body_only') {
      // Only body changed — no structural graph changes needed.
      // Just update the file record in the DB.
    } else {
      // Structural change: rebuild graph data for this file
      this.rebuildGraphForFile(filePath, newIndex);
    }

    // 6. Persist the updated file record (hash, mtime, FileIndex)
    const mtimeMs = Date.now();
    this.persistence.saveFileIndex(filePath, newIndex, newHash, mtimeMs);

    return changeKind;
  }

  // ── Second-pass edge resolution ─────────────────────────────────────

  /**
   * After all files have been indexed (first pass), run a second pass to
   * resolve cross-file edges that couldn't be created because the target
   * file hadn't been indexed yet.
   *
   * Also resolves JSX element references (e.g. <CommentSection />) as
   * 'render' edges, which the first pass ignores entirely.
   */
  resolveAllEdges(filePaths: string[]): number {
    let edgesCreated = 0;

    for (const filePath of filePaths) {
      const index = this.persistence.loadFileIndex(filePath);
      if (!index) continue;

      // Build import map: imported name → resolved absolute file path
      const importMap = new Map<string, string>();
      for (const imp of index.imports) {
        if (imp.resolvedFile) {
          for (const name of imp.names) {
            importMap.set(name, imp.resolvedFile);
          }
        }
      }

      // Build constructor map for instance method resolution
      const constructorMap = this.buildConstructorMap(index, importMap);

      // Build nodeKeys from existing graph nodes for this file
      const nodeKeys = new Map<string, string>();
      const fileNodes = this.graph.getNodesByFile(filePath);
      for (const node of fileNodes) {
        nodeKeys.set(node.symbol, `${node.file}:${node.line}:${node.col}:${node.symbol}`);
      }

      // Resolve function call edges
      for (const call of index.calls) {
        const resolved = this.resolveCallTarget(call, importMap, constructorMap);

        if (!resolved) {
          // Try intra-file call resolution
          const localKey = nodeKeys.get(call.callee);
          if (localKey) {
            const sourceKey = this.findEnclosingDefinition(call.line, index, nodeKeys);
            if (sourceKey && sourceKey !== localKey) {
              try {
                this.graph.addEdge(sourceKey, localKey, {
                  kind: 'call',
                  resolution: 'static',
                });
                edgesCreated++;
              } catch {
                // Edge already exists
              }
            }
          }
          continue;
        }

        const targetNodes = this.graph.getNodesByFile(resolved.targetFile);
        const targetNode = targetNodes.find(n => n.symbol === resolved.targetSymbol);
        if (!targetNode) continue;

        const sourceKey = this.findEnclosingDefinition(call.line, index, nodeKeys);
        if (!sourceKey) continue;

        const targetKey = `${targetNode.file}:${targetNode.line}:${targetNode.col}:${targetNode.symbol}`;
        if (sourceKey === targetKey) continue;

        try {
          this.graph.addEdge(sourceKey, targetKey, {
            kind: 'call',
            resolution: 'static',
          });
          edgesCreated++;
        } catch {
          // Edge already exists or nodes missing
        }
      }

      // Resolve JSX element edges (e.g. <CommentSection /> → CommentSection component)
      for (const jsx of (index.jsxElements ?? [])) {
        const targetFile = importMap.get(jsx.component);
        if (!targetFile) continue;

        const targetNodes = this.graph.getNodesByFile(targetFile);
        const targetNode = targetNodes.find(n => n.symbol === jsx.component);
        if (!targetNode) continue;

        const sourceKey = this.findEnclosingDefinition(jsx.line, index, nodeKeys);
        if (!sourceKey) continue;

        const targetKey = `${targetNode.file}:${targetNode.line}:${targetNode.col}:${targetNode.symbol}`;
        if (sourceKey === targetKey) continue;

        try {
          this.graph.addEdge(sourceKey, targetKey, {
            kind: 'render',
            resolution: 'static',
          });
          edgesCreated++;
        } catch {
          // Edge already exists
        }
      }
    }

    return edgesCreated;
  }

  // ── Private helpers ─────────────────────────────────────────────────

  /**
   * Compare two FileIndex objects to classify what kind of change occurred.
   *
   * Priority: imports > exports > calls > body_only > none
   */
  private classifyFromIndices(oldIndex: FileIndex, newIndex: FileIndex): ChangeKind {
    // Check imports
    if (this.importsChanged(oldIndex, newIndex)) {
      return 'imports_changed';
    }

    // Check exports
    if (this.exportsChanged(oldIndex, newIndex)) {
      return 'exports_changed';
    }

    // Check calls
    if (this.callsChanged(oldIndex, newIndex)) {
      return 'calls_changed';
    }

    // Check definitions (same names/kinds but possibly different lines → body_only)
    if (this.definitionsChanged(oldIndex, newIndex)) {
      return 'exports_changed';
    }

    // If we got here but the hash was different, it must be a body-only change
    return 'body_only';
  }

  /**
   * Check whether imports differ between old and new FileIndex.
   */
  private importsChanged(oldIndex: FileIndex, newIndex: FileIndex): boolean {
    if (oldIndex.imports.length !== newIndex.imports.length) return true;

    const oldImports = this.normalizeImports(oldIndex);
    const newImports = this.normalizeImports(newIndex);

    return oldImports !== newImports;
  }

  /**
   * Normalize imports into a stable string for comparison.
   */
  private normalizeImports(index: FileIndex): string {
    const sorted = [...index.imports]
      .map(imp => `${imp.specifier}:${[...imp.names].sort().join(',')}`)
      .sort();
    return sorted.join('|');
  }

  /**
   * Check whether exports differ between old and new FileIndex.
   * Compares exported definition names and kinds.
   */
  private exportsChanged(oldIndex: FileIndex, newIndex: FileIndex): boolean {
    const oldExported = this.normalizeExports(oldIndex);
    const newExported = this.normalizeExports(newIndex);
    return oldExported !== newExported;
  }

  /**
   * Normalize exported definitions into a stable string.
   */
  private normalizeExports(index: FileIndex): string {
    const exported = index.definitions
      .filter(d => d.exported)
      .map(d => `${d.name}:${d.kind}`)
      .sort();
    return exported.join('|');
  }

  /**
   * Check whether calls differ between old and new FileIndex.
   */
  private callsChanged(oldIndex: FileIndex, newIndex: FileIndex): boolean {
    if (oldIndex.calls.length !== newIndex.calls.length) return true;

    const oldCalls = this.normalizeCalls(oldIndex);
    const newCalls = this.normalizeCalls(newIndex);
    return oldCalls !== newCalls;
  }

  /**
   * Normalize calls into a stable string for comparison.
   */
  private normalizeCalls(index: FileIndex): string {
    const sorted = [...index.calls]
      .map(c => c.callee)
      .sort();
    return sorted.join('|');
  }

  /**
   * Check whether definitions differ structurally (names/kinds, not lines).
   */
  private definitionsChanged(oldIndex: FileIndex, newIndex: FileIndex): boolean {
    const oldDefs = this.normalizeDefinitions(oldIndex);
    const newDefs = this.normalizeDefinitions(newIndex);
    return oldDefs !== newDefs;
  }

  /**
   * Normalize all definitions (exported or not) into a stable string.
   */
  private normalizeDefinitions(index: FileIndex): string {
    const defs = index.definitions
      .map(d => `${d.name}:${d.kind}:${d.exported}`)
      .sort();
    return defs.join('|');
  }

  /**
   * Remove old graph data for a file and rebuild from a new FileIndex.
   *
   * Steps:
   *  1. Remove all in-memory graph nodes (and their edges) for this file
   *  2. Invalidate DB edges associated with this file
   *  3. Remove DB nodes for this file
   *  4. Add new nodes to the graph from the FileIndex definitions
   *  5. Add edges for calls that can be resolved
   *  6. Persist new nodes and edges to the DB
   */
  private rebuildGraphForFile(filePath: string, newIndex: FileIndex): void {
    // 1. Remove from in-memory graph
    this.graph.removeByFile(filePath);

    // 2. Invalidate DB edges tied to this file via provenance
    this.db.invalidateByFile(filePath);

    // 3. Build a map from import name → resolved file for edge resolution
    const importMap = new Map<string, string>();
    for (const imp of newIndex.imports) {
      if (imp.resolvedFile) {
        for (const name of imp.names) {
          importMap.set(name, imp.resolvedFile);
        }
      }
    }

    // 4. Add new nodes for each definition
    const nodeKeys = new Map<string, string>(); // definition name → graph key
    for (const def of newIndex.definitions) {
      const key = this.graph.addNode({
        file: filePath,
        line: def.line,
        col: 0,
        symbol: def.name,
        kind: def.kind,
      });
      nodeKeys.set(def.name, key);
    }

    // 4b. Build constructor map: localVar → imported constructor name
    // Covers patterns like: const authService = new AuthService()
    const constructorMap = this.buildConstructorMap(newIndex, importMap);

    // 5. Add edges for calls that can be resolved
    for (const call of newIndex.calls) {
      const resolved = this.resolveCallTarget(call, importMap, constructorMap);

      if (resolved) {
        const targetNodes = this.graph.getNodesByFile(resolved.targetFile);
        const targetNode = targetNodes.find(n => n.symbol === resolved.targetSymbol);
        if (targetNode) {
          const sourceKey = this.findEnclosingDefinition(call.line, newIndex, nodeKeys);
          if (sourceKey) {
            const targetKey = `${targetNode.file}:${targetNode.line}:${targetNode.col}:${targetNode.symbol}`;
            if (sourceKey !== targetKey) {
              try {
                this.graph.addEdge(sourceKey, targetKey, {
                  kind: 'call',
                  resolution: 'static',
                });
              } catch {
                // Edge may already exist or nodes missing — skip
              }
            }
          }
        }
      } else {
        // Try intra-file call resolution: foo() where foo is defined in same file
        const localKey = nodeKeys.get(call.callee);
        if (localKey) {
          const sourceKey = this.findEnclosingDefinition(call.line, newIndex, nodeKeys);
          if (sourceKey && sourceKey !== localKey) {
            try {
              this.graph.addEdge(sourceKey, localKey, {
                kind: 'call',
                resolution: 'static',
              });
            } catch {
              // Edge may already exist
            }
          }
        }
      }
    }

    // 6. Persist updated graph nodes/edges for this file to DB
    this.persistFileNodes(filePath, newIndex, nodeKeys, importMap, constructorMap);
  }

  /**
   * Build a map from local variable names to their constructor's import name.
   * Covers patterns like: const authService = new AuthService()
   * where AuthService is imported — maps "authService" → "AuthService".
   */
  private buildConstructorMap(
    index: FileIndex,
    importMap: Map<string, string>,
  ): Map<string, string> {
    const constructorMap = new Map<string, string>();
    for (const def of index.definitions) {
      if (def.kind !== 'variable') continue;
      // Find a call on the same line whose callee is in the import map
      // This corresponds to: const foo = new Foo() or const foo = Foo()
      for (const call of index.calls) {
        if (call.line === def.line && importMap.has(call.callee)) {
          constructorMap.set(def.name, call.callee);
          break;
        }
      }
    }
    return constructorMap;
  }

  /**
   * Resolve a call to its target file and symbol using import map,
   * prefix matching for member expressions, and constructor map fallback.
   */
  private resolveCallTarget(
    call: FileIndex['calls'][0],
    importMap: Map<string, string>,
    constructorMap: Map<string, string>,
  ): { targetFile: string; targetSymbol: string } | null {
    // 1. Exact match: callee directly in importMap
    let targetFile = importMap.get(call.callee);
    if (targetFile) return { targetFile, targetSymbol: call.callee };

    // 2. Prefix match for member expressions: foo.bar() → look up "foo"
    const dotIdx = call.callee.indexOf('.');
    if (dotIdx !== -1) {
      const prefix = call.callee.slice(0, dotIdx);

      // 2a. Direct import match on prefix
      targetFile = importMap.get(prefix);
      if (targetFile) return { targetFile, targetSymbol: prefix };

      // 2b. Constructor map fallback: foo = new Foo(), foo.bar() → resolve via Foo
      const ctorName = constructorMap.get(prefix);
      if (ctorName) {
        targetFile = importMap.get(ctorName);
        if (targetFile) return { targetFile, targetSymbol: ctorName };
      }
    }

    return null;
  }

  /**
   * Find the enclosing definition for a call at a given line.
   * Returns the graph node key of the definition, or null.
   *
   * Prefers scope-creating definitions (function, class, component) over
   * variable/type definitions, since variables are siblings, not enclosing
   * scopes. Falls back to any definition if no scope definition is found
   * (e.g., top-level `const foo = new Foo()`).
   */
  private findEnclosingDefinition(
    callLine: number,
    index: FileIndex,
    nodeKeys: Map<string, string>,
  ): string | null {
    const SCOPE_KINDS = new Set(['function', 'class', 'component']);

    // First pass: prefer scope-creating definitions
    let best: string | null = null;
    let bestLine = -1;

    for (const def of index.definitions) {
      if (SCOPE_KINDS.has(def.kind) && def.line <= callLine && def.line > bestLine) {
        bestLine = def.line;
        best = nodeKeys.get(def.name) ?? null;
      }
    }

    if (best) return best;

    // Fallback: any definition (for top-level variable initializers)
    for (const def of index.definitions) {
      if (def.line <= callLine && def.line > bestLine) {
        bestLine = def.line;
        best = nodeKeys.get(def.name) ?? null;
      }
    }

    return best;
  }

  /**
   * Persist newly-created graph nodes and edges for a file to the database.
   */
  private persistFileNodes(
    filePath: string,
    index: FileIndex,
    nodeKeys: Map<string, string>,
    importMap: Map<string, string>,
    constructorMap: Map<string, string> = new Map(),
  ): void {
    this.db.transaction(() => {
      // Upsert nodes and build key→id mapping
      const keyToId = new Map<string, number>();

      for (const def of index.definitions) {
        const id = this.db.upsertNode({
          file: filePath,
          line: def.line,
          col: 0,
          symbol: def.name,
          kind: def.kind,
        });
        const graphKey = nodeKeys.get(def.name);
        if (graphKey) {
          keyToId.set(graphKey, id);
        }
      }

      // Upsert edges for resolved calls
      for (const call of index.calls) {
        const resolved = this.resolveCallTarget(call, importMap, constructorMap);
        if (!resolved) {
          // Try intra-file: callee is a local definition
          const localKey = nodeKeys.get(call.callee);
          if (localKey) {
            const sourceKey = this.findEnclosingDefinition(call.line, index, nodeKeys);
            if (sourceKey && sourceKey !== localKey) {
              const sourceId = keyToId.get(sourceKey);
              const targetId = keyToId.get(localKey);
              if (sourceId !== undefined && targetId !== undefined) {
                const edgeId = this.db.upsertEdge({
                  sourceId,
                  targetId,
                  kind: 'call',
                  resolution: 'static',
                });
                this.db.addEdgeProvenance(edgeId, filePath);
              }
            }
          }
          continue;
        }

        const targetNodes = this.graph.getNodesByFile(resolved.targetFile);
        const targetNode = targetNodes.find(n => n.symbol === resolved.targetSymbol);
        if (!targetNode) continue;

        const sourceKey = this.findEnclosingDefinition(call.line, index, nodeKeys);
        if (!sourceKey) continue;

        const sourceId = keyToId.get(sourceKey);
        if (sourceId === undefined) continue;

        // Get or create DB id for the target node
        const targetId = this.db.upsertNode({
          file: targetNode.file,
          line: targetNode.line,
          col: targetNode.col,
          symbol: targetNode.symbol,
          kind: targetNode.kind,
        });

        const edgeId = this.db.upsertEdge({
          sourceId,
          targetId,
          kind: 'call',
          resolution: 'static',
        });

        this.db.addEdgeProvenance(edgeId, filePath);
      }
    });
  }
}
