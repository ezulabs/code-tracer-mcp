import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { TracerEngine } from './core/engine.js';
import { traceFrom as traceFromImpl } from './tools/trace-from.js';
import { listRoutes as listRoutesImpl } from './tools/list-routes.js';
import { traceEndpoint as traceEndpointImpl } from './tools/trace-endpoint.js';
import { traceComponent as traceComponentImpl } from './tools/trace-component.js';
import { whatCalls as whatCallsImpl } from './tools/what-calls.js';
import { whatHandles as whatHandlesImpl } from './tools/what-handles.js';
import { listUnmatched as listUnmatchedImpl } from './tools/list-unmatched.js';

// ---------------------------------------------------------------------------
// Lazy engine wrapper — initializes on first use, reports status via MCP logs
// ---------------------------------------------------------------------------

export type StatusCallback = (message: string) => void;
export type EngineFactory = (onStatus: StatusCallback) => Promise<TracerEngine>;

class LazyEngine {
  private engine: TracerEngine | null = null;
  private initPromise: Promise<TracerEngine> | null = null;
  private factory: EngineFactory;

  constructor(factoryOrEngine: EngineFactory | TracerEngine) {
    if (typeof factoryOrEngine === 'function') {
      this.factory = factoryOrEngine;
    } else {
      this.engine = factoryOrEngine;
      this.factory = async () => factoryOrEngine;
    }
  }

  async get(onStatus: StatusCallback): Promise<TracerEngine> {
    if (this.engine) return this.engine;
    if (!this.initPromise) {
      this.initPromise = this.factory(onStatus).then((e) => {
        this.engine = e;
        return e;
      });
    }
    return this.initPromise;
  }
}

// ---------------------------------------------------------------------------
// createServer — builds an McpServer with 7 code-tracer tools registered
// ---------------------------------------------------------------------------

export function createServer(engineOrFactory: TracerEngine | EngineFactory): McpServer {
  const lazy = new LazyEngine(engineOrFactory);

  const server = new McpServer({
    name: 'code-tracer',
    version: '1.0.0',
  });

  // Send status updates via MCP logging
  const notify: StatusCallback = (message: string) => {
    server.sendLoggingMessage({ level: 'info', data: message }).catch(() => {});
  };

  // Helper: get engine with status notifications
  const getEngine = () => lazy.get(notify);

  // ── 1. trace_from ─────────────────────────────────────────────────────
  server.registerTool(
    'trace_from',
    {
      description: 'Trace the call graph starting from a specific file and line number.',
      inputSchema: {
        file: z.string().describe('Absolute or relative path to the source file'),
        line: z.number().int().describe('Line number to start tracing from'),
        depth: z.number().int().optional().describe('Maximum trace depth (default 20)'),
      },
    },
    async ({ file, line, depth }) => {
      try {
        const engine = await getEngine();
        const result = await traceFromImpl(engine, file, line, depth);
        return { content: [{ type: 'text' as const, text: result.trace }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  // ── 2. trace_endpoint ─────────────────────────────────────────────────
  server.registerTool(
    'trace_endpoint',
    {
      description: 'Trace the call graph for an HTTP endpoint by URL pattern and optional method.',
      inputSchema: {
        url: z.string().describe('URL pattern of the endpoint (e.g. /api/users)'),
        method: z.string().optional().describe('HTTP method (GET, POST, etc.)'),
      },
    },
    async ({ url, method }) => {
      try {
        const engine = await getEngine();
        const result = await traceEndpointImpl(engine, url, method);
        const text = JSON.stringify(result, null, 2);
        return { content: [{ type: 'text' as const, text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  // ── 3. trace_component ────────────────────────────────────────────────
  server.registerTool(
    'trace_component',
    {
      description: 'Trace a React component by name to find its dependencies and call graph.',
      inputSchema: {
        name: z.string().describe('Name of the React component'),
      },
    },
    async ({ name }) => {
      try {
        const engine = await getEngine();
        const result = traceComponentImpl(engine, name);
        const text = JSON.stringify(result, null, 2);
        return { content: [{ type: 'text' as const, text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  // ── 4. what_calls ─────────────────────────────────────────────────────
  server.registerTool(
    'what_calls',
    {
      description: 'Find all callers and callees of a given file (and optionally a specific symbol).',
      inputSchema: {
        file: z.string().describe('Path to the source file'),
      },
    },
    async ({ file }) => {
      try {
        const engine = await getEngine();
        const result = whatCallsImpl(engine, file);
        const text = JSON.stringify(result, null, 2);
        return { content: [{ type: 'text' as const, text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  // ── 5. what_handles ───────────────────────────────────────────────────
  server.registerTool(
    'what_handles',
    {
      description: 'Find which handler function processes a given URL.',
      inputSchema: {
        url: z.string().describe('URL to look up (e.g. /api/users)'),
      },
    },
    async ({ url }) => {
      try {
        const engine = await getEngine();
        const result = whatHandlesImpl(engine, url);
        const text = JSON.stringify(result, null, 2);
        return { content: [{ type: 'text' as const, text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  // ── 6. list_routes ────────────────────────────────────────────────────
  server.registerTool(
    'list_routes',
    {
      description: 'List all discovered HTTP routes in the project.',
    },
    async () => {
      try {
        const engine = await getEngine();
        const routes = listRoutesImpl(engine);
        const text = routes.length > 0
          ? routes.map(r => `${r.method} ${r.path}  [${r.file}:${r.line}] (${r.caller_count} callers)`).join('\n')
          : 'No routes discovered.';
        return { content: [{ type: 'text' as const, text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  // ── 7. list_unmatched ─────────────────────────────────────────────────
  server.registerTool(
    'list_unmatched',
    {
      description: 'List HTTP calls in the code that do not match any known route.',
    },
    async () => {
      try {
        const engine = await getEngine();
        const result = listUnmatchedImpl(engine);
        const text = JSON.stringify(result, null, 2);
        return { content: [{ type: 'text' as const, text }] };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { content: [{ type: 'text' as const, text: `Error: ${message}` }], isError: true };
      }
    },
  );

  return server;
}
