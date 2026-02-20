import fs from 'fs';
import path from 'path';
import { Database } from '../db.js';
import { GraphStore } from '../graph/store.js';
import { GraphPersistence } from '../graph/persistence.js';
import { AdapterRegistry } from '../adapters/registry.js';
import { TypeScriptAdapter } from '../adapters/typescript/adapter.js';
import { BoundaryResolver } from '../boundary/resolver.js';
import { HaikuCache } from '../boundary/cache.js';
import { TraceWalker } from './walker.js';
import { formatTrace } from './formatter.js';
import { IncrementalUpdater } from '../incremental/updater.js';
import type { Route } from '../adapters/interface.js';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface EngineConfig {
  projectRoot: string;
  dbPath?: string;          // default: .code-tracer/db.sqlite
  anthropicApiKey?: string; // null = no Haiku
  maxDepth?: number;        // default: 20
}

// ---------------------------------------------------------------------------
// Directories / files to skip when walking the project
// ---------------------------------------------------------------------------

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  '.next',
  '.turbo',
  '.cache',
  'coverage',
  'build',
  '.output',
  '.nuxt',
]);

// ---------------------------------------------------------------------------
// TracerEngine
// ---------------------------------------------------------------------------

export class TracerEngine {
  private db!: Database;
  private graph!: GraphStore;
  private persistence!: GraphPersistence;
  private registry!: AdapterRegistry;
  private boundaryResolver: BoundaryResolver | null = null;
  private walker!: TraceWalker;
  private updater!: IncrementalUpdater;
  private routes: Route[] = [];
  private config: EngineConfig;

  constructor(config: EngineConfig) {
    this.config = config;
  }

  // ── Initialisation ──────────────────────────────────────────────────

  /**
   * Initialise all sub-components:
   *  1. Create `.code-tracer` directory if needed
   *  2. Open database
   *  3. Create GraphStore
   *  4. Create GraphPersistence, load any cached graph data
   *  5. Create AdapterRegistry, register TypeScriptAdapter
   *  6. Create HaikuCache, BoundaryResolver
   *  7. Discover routes using the adapter
   *  8. Create TraceWalker
   *  9. Create IncrementalUpdater
   */
  async init(): Promise<void> {
    // 1. Determine database path and ensure parent directory exists
    const dbPath = this.config.dbPath
      ?? path.join(this.config.projectRoot, '.code-tracer', 'db.sqlite');
    const dbDir = path.dirname(dbPath);
    fs.mkdirSync(dbDir, { recursive: true });

    // 2. Open database
    this.db = new Database(dbPath);

    // 3. Create GraphStore
    this.graph = new GraphStore();

    // 4. Create GraphPersistence and attempt to load cached graph
    this.persistence = new GraphPersistence(this.db);
    try {
      const loaded = this.persistence.load();
      // Merge loaded data into our graph
      loaded.forEachNode((_key, data) => {
        this.graph.mergeNode(data);
      });
      loaded.forEachEdge((_key, attrs, source, target) => {
        this.graph.mergeEdge(source, target, attrs);
      });
    } catch {
      // First run or corrupt DB — start with empty graph
    }

    // 5. Create AdapterRegistry and register TypeScriptAdapter
    this.registry = new AdapterRegistry();
    const tsAdapter = new TypeScriptAdapter(this.config.projectRoot);
    this.registry.register(tsAdapter);

    // 6. Discover routes
    process.stderr.write(`[code-tracer] Project root: ${this.config.projectRoot}\n`);
    process.stderr.write(`[code-tracer] cwd: ${process.cwd()}\n`);
    this.routes = tsAdapter.discoverRoutes(this.config.projectRoot);
    process.stderr.write(`[code-tracer] Routes discovered: ${this.routes.length}\n`);

    // 7. Create HaikuCache and BoundaryResolver
    const cache = new HaikuCache(this.db);
    this.boundaryResolver = this.config.anthropicApiKey
      ? new BoundaryResolver(this.config.anthropicApiKey, cache, this.routes)
      : null;

    // 8. Create TraceWalker
    this.walker = new TraceWalker(this.graph, this.boundaryResolver);

    // 9. Create IncrementalUpdater
    this.updater = new IncrementalUpdater(tsAdapter, this.graph, this.db);
  }

  // ── Project indexing ────────────────────────────────────────────────

  /**
   * Scan all project files that match registered adapter extensions.
   * Skips node_modules, .git, dist, .next, etc.
   */
  async indexProject(): Promise<{
    filesIndexed: number;
    nodesCreated: number;
    edgesCreated: number;
  }> {
    const extensions = new Set(this.registry.supportedExtensions());
    const files = this.walkDirectory(this.config.projectRoot, extensions);

    const nodesBefore = this.graph.nodeCount();
    const edgesBefore = this.graph.edgeCount();
    let filesIndexed = 0;

    let parseErrors = 0;
    for (const filePath of files) {
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        await this.updater.updateFile(filePath, content);
        filesIndexed++;
      } catch (err) {
        parseErrors++;
        process.stderr.write(`[code-tracer] Failed to index ${filePath}: ${err instanceof Error ? err.message : String(err)}\n`);
      }
    }
    if (parseErrors > 0) {
      process.stderr.write(`[code-tracer] ${parseErrors}/${files.length} files failed to index\n`);
    }

    // Second pass: resolve cross-file edges now that all nodes exist
    this.updater.resolveAllEdges(files);

    // Persist the full graph after indexing
    this.persistence.save(this.graph);

    return {
      filesIndexed,
      nodesCreated: this.graph.nodeCount() - nodesBefore,
      edgesCreated: this.graph.edgeCount() - edgesBefore,
    };
  }

  /**
   * Index a single file (for incremental updates).
   */
  async indexFile(filePath: string, content?: string): Promise<void> {
    const fileContent = content ?? fs.readFileSync(filePath, 'utf-8');
    await this.updater.updateFile(filePath, fileContent);
    this.persistence.save(this.graph);
  }

  // ── Path resolution ────────────────────────────────────────────────

  /**
   * Resolve a potentially relative file path to an absolute path using the
   * project root. If already absolute, returns as-is.
   */
  resolveFilePath(file: string): string {
    if (path.isAbsolute(file)) return file;
    return path.resolve(this.config.projectRoot, file);
  }

  // ── Tracing ─────────────────────────────────────────────────────────

  /**
   * Trace from a specific file:line location.
   *
   * Finds the graph node closest to the given line in the file, then
   * runs the TraceWalker from that node and returns the formatted output.
   */
  async traceFrom(file: string, line: number, maxDepth?: number): Promise<string> {
    const depth = maxDepth ?? this.config.maxDepth ?? 20;

    // Find all nodes in this file
    const absFile = this.resolveFilePath(file);
    const nodes = this.graph.getNodesByFile(absFile);
    if (nodes.length === 0) {
      return `No nodes found in ${file}`;
    }

    // Find the node closest to (but not after) the given line
    let best = nodes[0];
    let bestDist = Math.abs(best.line - line);

    for (const node of nodes) {
      const dist = Math.abs(node.line - line);
      if (dist < bestDist || (dist === bestDist && node.line <= line)) {
        best = node;
        bestDist = dist;
      }
    }

    // Build the node key (file:line:col:symbol)
    const startKey = `${best.file}:${best.line}:${best.col}:${best.symbol}`;

    // Trace
    const result = await this.walker.trace(startKey, { maxDepth: depth });
    return formatTrace(result);
  }

  /**
   * Match a URL against a route pattern.
   * Supports dynamic segments (:param) and catch-all (*slug).
   * e.g. /api/users/123 matches /api/users/:id
   */
  matchRoute(url: string, routePath: string): boolean {
    // Exact match first
    if (url === routePath) return true;

    const urlParts = url.replace(/\/$/, '').split('/');
    const routeParts = routePath.replace(/\/$/, '').split('/');

    // Catch-all routes can match longer URLs
    const hasCatchAll = routeParts.some(p => p.startsWith('*'));
    if (!hasCatchAll && urlParts.length !== routeParts.length) return false;

    for (let i = 0; i < routeParts.length; i++) {
      const rp = routeParts[i];
      if (rp.startsWith('*')) return true; // catch-all matches rest
      if (rp.startsWith(':')) continue;     // dynamic segment matches anything
      if (i >= urlParts.length) return false;
      if (rp !== urlParts[i]) return false;
    }

    return urlParts.length === routeParts.length;
  }

  /**
   * Find the best matching route for a URL and optional method.
   * Prefers exact matches, then pattern matches.
   */
  findRoute(urlPattern: string, method?: string): Route | undefined {
    const methodUpper = method?.toUpperCase();

    // First try exact match
    let match = this.routes.find(r => {
      const pathMatch = r.path === urlPattern;
      const methodMatch = !methodUpper || r.method === methodUpper || r.method === 'ALL';
      return pathMatch && methodMatch;
    });
    if (match) return match;

    // Then try pattern matching (e.g., /api/users/123 → /api/users/:id)
    match = this.routes.find(r => {
      const pathMatch = this.matchRoute(urlPattern, r.path);
      const methodMatch = !methodUpper || r.method === methodUpper || r.method === 'ALL';
      return pathMatch && methodMatch;
    });
    return match;
  }

  /**
   * Trace an HTTP endpoint.
   *
   * Finds the route matching the URL pattern and optional method, then
   * traces from the handler node.
   */
  async traceEndpoint(urlPattern: string, method?: string): Promise<string> {
    const depth = this.config.maxDepth ?? 20;

    // Find matching route
    const route = this.findRoute(urlPattern, method);

    if (!route) {
      return `No route found matching ${method ? method.toUpperCase() + ' ' : ''}${urlPattern}`;
    }

    // Find the handler node in the graph
    const nodes = this.graph.getNodesByFile(route.file);
    if (nodes.length === 0) {
      return `No nodes found in route file ${route.file}`;
    }

    // Try to match the handler name, or fall back to the node closest to the route line
    let handlerNode = route.handler
      ? nodes.find(n => n.symbol === route.handler)
      : null;

    if (!handlerNode) {
      // Find node closest to the route line
      handlerNode = nodes[0];
      let bestDist = Math.abs(handlerNode.line - route.line);

      for (const node of nodes) {
        const dist = Math.abs(node.line - route.line);
        if (dist < bestDist) {
          handlerNode = node;
          bestDist = dist;
        }
      }
    }

    const startKey = `${handlerNode.file}:${handlerNode.line}:${handlerNode.col}:${handlerNode.symbol}`;
    const result = await this.walker.trace(startKey, { maxDepth: depth });
    return formatTrace(result);
  }

  // ── Query helpers ───────────────────────────────────────────────────

  /**
   * Return all discovered routes.
   */
  listRoutes(): Route[] {
    return this.routes;
  }

  /**
   * Find what calls a specific file/symbol and what it calls.
   */
  whatCalls(file: string, symbol?: string): { callers: string[]; callees: string[] } {
    const callers: string[] = [];
    const callees: string[] = [];

    const absFile = this.resolveFilePath(file);
    const nodes = this.graph.getNodesByFile(absFile);
    const filteredNodes = symbol
      ? nodes.filter(n => n.symbol === symbol)
      : nodes;

    for (const node of filteredNodes) {
      const nodeKey = `${node.file}:${node.line}:${node.col}:${node.symbol}`;

      // Incoming edges = callers
      const incoming = this.graph.getIncomingEdges(nodeKey);
      for (const edge of incoming) {
        const sourceNode = this.graph.getNode(edge.source);
        if (sourceNode) {
          callers.push(`${sourceNode.symbol} [${sourceNode.file}:${sourceNode.line}]`);
        }
      }

      // Outgoing edges = callees
      const outgoing = this.graph.getOutgoingEdges(nodeKey);
      for (const edge of outgoing) {
        const targetNode = this.graph.getNode(edge.target);
        if (targetNode) {
          callees.push(`${targetNode.symbol} [${targetNode.file}:${targetNode.line}]`);
        }
      }
    }

    return { callers, callees };
  }

  // ── Graph access ────────────────────────────────────────────────

  /**
   * Return the underlying GraphStore for direct inspection by tool modules.
   */
  getGraph(): GraphStore { return this.graph; }

  // ── Lifecycle ───────────────────────────────────────────────────────

  /**
   * Close the database connection.
   */
  close(): void {
    try {
      this.db.close();
    } catch {
      // Already closed or never opened
    }
  }

  // ── Private helpers ─────────────────────────────────────────────────

  /**
   * Recursively walk a directory, returning all files whose extension
   * matches the given set. Skips directories in SKIP_DIRS.
   */
  private walkDirectory(dir: string, extensions: Set<string>): string[] {
    const results: string[] = [];

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return results;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) {
          results.push(...this.walkDirectory(fullPath, extensions));
        }
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name);
        if (extensions.has(ext)) {
          results.push(fullPath);
        }
      }
    }

    return results;
  }
}
