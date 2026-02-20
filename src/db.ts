import BetterSqlite3 from 'better-sqlite3';

// ── Record types ──────────────────────────────────────────────────────

export interface FileRecord {
  path: string;
  contentHash: string;
  mtimeMs: number;
  indexData: Buffer;
  parsedAt: number;
}

export interface NodeRecord {
  id: number;
  file: string;
  line: number;
  col: number;
  symbol: string;
  kind: string;
}

export interface EdgeRecord {
  id: number;
  sourceId: number;
  targetId: number;
  kind: string;
  resolution: string;
  confidence: number;
  metadata: string | null;
}

export interface RouteRecord {
  id: number;
  method: string;
  path: string;
  file: string;
  line: number;
  handler: string | null;
  discovery: string;
}

export interface HaikuCacheRecord {
  contextHash: string;
  routeHash: string;
  response: string;
  createdAt: number;
}

// ── Schema ────────────────────────────────────────────────────────────

const SCHEMA = `
CREATE TABLE IF NOT EXISTS files (
  path         TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  mtime_ms     INTEGER NOT NULL,
  index_data   BLOB NOT NULL,
  parsed_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS nodes (
  id      INTEGER PRIMARY KEY,
  file    TEXT NOT NULL,
  line    INTEGER NOT NULL,
  col     INTEGER NOT NULL,
  symbol  TEXT NOT NULL,
  kind    TEXT NOT NULL,
  UNIQUE(file, line, col, symbol)
);

CREATE TABLE IF NOT EXISTS edges (
  id            INTEGER PRIMARY KEY,
  source_id     INTEGER NOT NULL REFERENCES nodes(id),
  target_id     INTEGER NOT NULL REFERENCES nodes(id),
  kind          TEXT NOT NULL,
  resolution    TEXT NOT NULL,
  confidence    REAL DEFAULT 1.0,
  metadata      TEXT,
  UNIQUE(source_id, target_id, kind)
);

CREATE TABLE IF NOT EXISTS edge_provenance (
  edge_id INTEGER NOT NULL REFERENCES edges(id),
  file    TEXT NOT NULL,
  PRIMARY KEY(edge_id, file)
);

CREATE TABLE IF NOT EXISTS routes (
  id        INTEGER PRIMARY KEY,
  method    TEXT NOT NULL,
  path      TEXT NOT NULL,
  file      TEXT NOT NULL,
  line      INTEGER NOT NULL,
  handler   TEXT,
  discovery TEXT NOT NULL,
  UNIQUE(method, path, file)
);

CREATE TABLE IF NOT EXISTS haiku_cache (
  context_hash TEXT PRIMARY KEY,
  route_hash   TEXT NOT NULL,
  response     TEXT NOT NULL,
  created_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nodes_file ON nodes(file);
CREATE INDEX IF NOT EXISTS idx_edge_prov_file ON edge_provenance(file);
CREATE INDEX IF NOT EXISTS idx_routes_path ON routes(path);
`;

// ── Database class ────────────────────────────────────────────────────

export class Database {
  private db: BetterSqlite3.Database;

  // Prepared statements (lazily assigned in constructor)
  private stmtUpsertFile: BetterSqlite3.Statement;
  private stmtGetFile: BetterSqlite3.Statement;
  private stmtGetAllFiles: BetterSqlite3.Statement;

  private stmtInsertNode: BetterSqlite3.Statement;
  private stmtSelectNode: BetterSqlite3.Statement;
  private stmtGetNodesByFile: BetterSqlite3.Statement;
  private stmtGetAllNodes: BetterSqlite3.Statement;

  private stmtInsertEdge: BetterSqlite3.Statement;
  private stmtSelectEdge: BetterSqlite3.Statement;
  private stmtGetEdgesFrom: BetterSqlite3.Statement;
  private stmtGetEdgesTo: BetterSqlite3.Statement;
  private stmtGetAllEdges: BetterSqlite3.Statement;

  private stmtAddProvenance: BetterSqlite3.Statement;
  private stmtGetProvenance: BetterSqlite3.Statement;
  private stmtGetEdgesByProvFile: BetterSqlite3.Statement;
  private stmtDeleteEdge: BetterSqlite3.Statement;
  private stmtDeleteProvenanceByEdge: BetterSqlite3.Statement;

  private stmtUpsertRoute: BetterSqlite3.Statement;
  private stmtGetAllRoutes: BetterSqlite3.Statement;
  private stmtGetRouteByPath: BetterSqlite3.Statement;
  private stmtDeleteRoutesByFile: BetterSqlite3.Statement;

  private stmtUpsertHaikuCache: BetterSqlite3.Statement;
  private stmtGetHaikuCache: BetterSqlite3.Statement;
  private stmtDeleteAllHaikuCache: BetterSqlite3.Statement;

  constructor(dbPath: string) {
    this.db = new BetterSqlite3(dbPath);

    // Set pragmas
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('cache_size = -64000');
    this.db.pragma('foreign_keys = ON');

    // Create schema
    this.db.exec(SCHEMA);

    // Prepare statements
    // -- files
    this.stmtUpsertFile = this.db.prepare(`
      INSERT INTO files (path, content_hash, mtime_ms, index_data, parsed_at)
      VALUES (@path, @contentHash, @mtimeMs, @indexData, @parsedAt)
      ON CONFLICT(path) DO UPDATE SET
        content_hash = excluded.content_hash,
        mtime_ms     = excluded.mtime_ms,
        index_data   = excluded.index_data,
        parsed_at    = excluded.parsed_at
    `);
    this.stmtGetFile = this.db.prepare(`SELECT * FROM files WHERE path = ?`);
    this.stmtGetAllFiles = this.db.prepare(`SELECT * FROM files`);

    // -- nodes
    this.stmtInsertNode = this.db.prepare(`
      INSERT OR IGNORE INTO nodes (file, line, col, symbol, kind)
      VALUES (@file, @line, @col, @symbol, @kind)
    `);
    this.stmtSelectNode = this.db.prepare(`
      SELECT id FROM nodes WHERE file = @file AND line = @line AND col = @col AND symbol = @symbol
    `);
    this.stmtGetNodesByFile = this.db.prepare(`SELECT * FROM nodes WHERE file = ?`);
    this.stmtGetAllNodes = this.db.prepare(`SELECT * FROM nodes`);

    // -- edges
    this.stmtInsertEdge = this.db.prepare(`
      INSERT OR IGNORE INTO edges (source_id, target_id, kind, resolution, confidence, metadata)
      VALUES (@sourceId, @targetId, @kind, @resolution, @confidence, @metadata)
    `);
    this.stmtSelectEdge = this.db.prepare(`
      SELECT id FROM edges WHERE source_id = @sourceId AND target_id = @targetId AND kind = @kind
    `);
    this.stmtGetEdgesFrom = this.db.prepare(`SELECT * FROM edges WHERE source_id = ?`);
    this.stmtGetEdgesTo = this.db.prepare(`SELECT * FROM edges WHERE target_id = ?`);
    this.stmtGetAllEdges = this.db.prepare(`SELECT * FROM edges`);

    // -- edge provenance
    this.stmtAddProvenance = this.db.prepare(`
      INSERT OR IGNORE INTO edge_provenance (edge_id, file) VALUES (?, ?)
    `);
    this.stmtGetProvenance = this.db.prepare(`
      SELECT file FROM edge_provenance WHERE edge_id = ?
    `);
    this.stmtGetEdgesByProvFile = this.db.prepare(`
      SELECT DISTINCT edge_id FROM edge_provenance WHERE file = ?
    `);
    this.stmtDeleteEdge = this.db.prepare(`DELETE FROM edges WHERE id = ?`);
    this.stmtDeleteProvenanceByEdge = this.db.prepare(`DELETE FROM edge_provenance WHERE edge_id = ?`);

    // -- routes
    this.stmtUpsertRoute = this.db.prepare(`
      INSERT INTO routes (method, path, file, line, handler, discovery)
      VALUES (@method, @path, @file, @line, @handler, @discovery)
      ON CONFLICT(method, path, file) DO UPDATE SET
        line      = excluded.line,
        handler   = excluded.handler,
        discovery = excluded.discovery
    `);
    this.stmtGetAllRoutes = this.db.prepare(`SELECT * FROM routes`);
    this.stmtGetRouteByPath = this.db.prepare(`SELECT * FROM routes WHERE path = ?`);
    this.stmtDeleteRoutesByFile = this.db.prepare(`DELETE FROM routes WHERE file = ?`);

    // -- haiku cache
    this.stmtUpsertHaikuCache = this.db.prepare(`
      INSERT INTO haiku_cache (context_hash, route_hash, response, created_at)
      VALUES (@contextHash, @routeHash, @response, @createdAt)
      ON CONFLICT(context_hash) DO UPDATE SET
        route_hash = excluded.route_hash,
        response   = excluded.response,
        created_at = excluded.created_at
    `);
    this.stmtGetHaikuCache = this.db.prepare(`SELECT * FROM haiku_cache WHERE context_hash = ?`);
    this.stmtDeleteAllHaikuCache = this.db.prepare(`DELETE FROM haiku_cache`);
  }

  // ── Utility ───────────────────────────────────────────────────────

  listTables(): string[] {
    const rows = this.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
      .all() as { name: string }[];
    return rows.map((r) => r.name);
  }

  getJournalMode(): string {
    const row = this.db.pragma('journal_mode') as { journal_mode: string }[];
    return row[0].journal_mode;
  }

  close(): void {
    this.db.close();
  }

  /**
   * Execute a function inside a SQLite transaction.
   */
  transaction<T>(fn: () => T): T {
    const wrapped = this.db.transaction(fn);
    return wrapped();
  }

  // ── Files ─────────────────────────────────────────────────────────

  upsertFile(data: {
    path: string;
    contentHash: string;
    mtimeMs: number;
    indexData: Buffer;
    parsedAt: number;
  }): void {
    this.stmtUpsertFile.run(data);
  }

  getFile(filePath: string): FileRecord | null {
    const row = this.stmtGetFile.get(filePath) as
      | { path: string; content_hash: string; mtime_ms: number; index_data: Buffer; parsed_at: number }
      | undefined;
    if (!row) return null;
    return {
      path: row.path,
      contentHash: row.content_hash,
      mtimeMs: row.mtime_ms,
      indexData: row.index_data,
      parsedAt: row.parsed_at,
    };
  }

  getAllFiles(): FileRecord[] {
    const rows = this.stmtGetAllFiles.all() as {
      path: string;
      content_hash: string;
      mtime_ms: number;
      index_data: Buffer;
      parsed_at: number;
    }[];
    return rows.map((row) => ({
      path: row.path,
      contentHash: row.content_hash,
      mtimeMs: row.mtime_ms,
      indexData: row.index_data,
      parsedAt: row.parsed_at,
    }));
  }

  // ── Nodes ─────────────────────────────────────────────────────────

  upsertNode(data: {
    file: string;
    line: number;
    col: number;
    symbol: string;
    kind: string;
  }): number {
    this.stmtInsertNode.run(data);
    const row = this.stmtSelectNode.get(data) as { id: number } | undefined;
    if (!row) {
      throw new Error(`Failed to upsert node: ${JSON.stringify(data)}`);
    }
    return row.id;
  }

  getNodesByFile(file: string): NodeRecord[] {
    const rows = this.stmtGetNodesByFile.all(file) as {
      id: number;
      file: string;
      line: number;
      col: number;
      symbol: string;
      kind: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      file: row.file,
      line: row.line,
      col: row.col,
      symbol: row.symbol,
      kind: row.kind,
    }));
  }

  getAllNodes(): NodeRecord[] {
    const rows = this.stmtGetAllNodes.all() as {
      id: number;
      file: string;
      line: number;
      col: number;
      symbol: string;
      kind: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      file: row.file,
      line: row.line,
      col: row.col,
      symbol: row.symbol,
      kind: row.kind,
    }));
  }

  // ── Edges ─────────────────────────────────────────────────────────

  upsertEdge(data: {
    sourceId: number;
    targetId: number;
    kind: string;
    resolution: string;
    confidence?: number;
    metadata?: string;
  }): number {
    const params = {
      sourceId: data.sourceId,
      targetId: data.targetId,
      kind: data.kind,
      resolution: data.resolution,
      confidence: data.confidence ?? 1.0,
      metadata: data.metadata ?? null,
    };
    this.stmtInsertEdge.run(params);
    const row = this.stmtSelectEdge.get(params) as { id: number } | undefined;
    if (!row) {
      throw new Error(`Failed to upsert edge: ${JSON.stringify(data)}`);
    }
    return row.id;
  }

  getEdgesFromNode(nodeId: number): EdgeRecord[] {
    const rows = this.stmtGetEdgesFrom.all(nodeId) as {
      id: number;
      source_id: number;
      target_id: number;
      kind: string;
      resolution: string;
      confidence: number;
      metadata: string | null;
    }[];
    return rows.map((row) => ({
      id: row.id,
      sourceId: row.source_id,
      targetId: row.target_id,
      kind: row.kind,
      resolution: row.resolution,
      confidence: row.confidence,
      metadata: row.metadata,
    }));
  }

  getEdgesToNode(nodeId: number): EdgeRecord[] {
    const rows = this.stmtGetEdgesTo.all(nodeId) as {
      id: number;
      source_id: number;
      target_id: number;
      kind: string;
      resolution: string;
      confidence: number;
      metadata: string | null;
    }[];
    return rows.map((row) => ({
      id: row.id,
      sourceId: row.source_id,
      targetId: row.target_id,
      kind: row.kind,
      resolution: row.resolution,
      confidence: row.confidence,
      metadata: row.metadata,
    }));
  }

  getAllEdges(): EdgeRecord[] {
    const rows = this.stmtGetAllEdges.all() as {
      id: number;
      source_id: number;
      target_id: number;
      kind: string;
      resolution: string;
      confidence: number;
      metadata: string | null;
    }[];
    return rows.map((row) => ({
      id: row.id,
      sourceId: row.source_id,
      targetId: row.target_id,
      kind: row.kind,
      resolution: row.resolution,
      confidence: row.confidence,
      metadata: row.metadata,
    }));
  }

  // ── Edge Provenance ───────────────────────────────────────────────

  addEdgeProvenance(edgeId: number, file: string): void {
    this.stmtAddProvenance.run(edgeId, file);
  }

  getEdgeProvenance(edgeId: number): string[] {
    const rows = this.stmtGetProvenance.all(edgeId) as { file: string }[];
    return rows.map((r) => r.file);
  }

  // ── Invalidation ──────────────────────────────────────────────────

  invalidateByFile(file: string): { edgeIds: number[] } {
    const invalidate = this.db.transaction(() => {
      // Find all edges that have provenance from this file
      const edgeRows = this.stmtGetEdgesByProvFile.all(file) as { edge_id: number }[];
      const edgeIds = edgeRows.map((r) => r.edge_id);

      // Delete provenance entries and edges
      for (const edgeId of edgeIds) {
        this.stmtDeleteProvenanceByEdge.run(edgeId);
        this.stmtDeleteEdge.run(edgeId);
      }

      // Clean up orphaned nodes (nodes with no edges pointing to or from them)
      this.db.prepare(`
        DELETE FROM nodes
        WHERE id NOT IN (SELECT source_id FROM edges)
          AND id NOT IN (SELECT target_id FROM edges)
      `).run();

      return { edgeIds };
    });

    return invalidate();
  }

  // ── Routes ────────────────────────────────────────────────────────

  upsertRoute(data: {
    method: string;
    path: string;
    file: string;
    line: number;
    handler?: string;
    discovery: string;
  }): void {
    this.stmtUpsertRoute.run({
      method: data.method,
      path: data.path,
      file: data.file,
      line: data.line,
      handler: data.handler ?? null,
      discovery: data.discovery,
    });
  }

  getAllRoutes(): RouteRecord[] {
    const rows = this.stmtGetAllRoutes.all() as {
      id: number;
      method: string;
      path: string;
      file: string;
      line: number;
      handler: string | null;
      discovery: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      method: row.method,
      path: row.path,
      file: row.file,
      line: row.line,
      handler: row.handler,
      discovery: row.discovery,
    }));
  }

  getRouteByPath(routePath: string): RouteRecord[] {
    const rows = this.stmtGetRouteByPath.all(routePath) as {
      id: number;
      method: string;
      path: string;
      file: string;
      line: number;
      handler: string | null;
      discovery: string;
    }[];
    return rows.map((row) => ({
      id: row.id,
      method: row.method,
      path: row.path,
      file: row.file,
      line: row.line,
      handler: row.handler,
      discovery: row.discovery,
    }));
  }

  deleteRoutesByFile(file: string): void {
    this.stmtDeleteRoutesByFile.run(file);
  }

  // ── Haiku Cache ───────────────────────────────────────────────────

  upsertHaikuCache(data: {
    contextHash: string;
    routeHash: string;
    response: string;
    createdAt: number;
  }): void {
    this.stmtUpsertHaikuCache.run(data);
  }

  getHaikuCache(contextHash: string): HaikuCacheRecord | null {
    const row = this.stmtGetHaikuCache.get(contextHash) as
      | { context_hash: string; route_hash: string; response: string; created_at: number }
      | undefined;
    if (!row) return null;
    return {
      contextHash: row.context_hash,
      routeHash: row.route_hash,
      response: row.response,
      createdAt: row.created_at,
    };
  }

  invalidateHaikuCacheByFile(_file: string): void {
    // For now, delete all entries. We'll refine later when we have
    // a mapping from files to context hashes.
    this.stmtDeleteAllHaikuCache.run();
  }
}
