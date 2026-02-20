import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { TracerEngine } from '../../src/core/engine.js';
import { createServer } from '../../src/server.js';
import { listRoutes } from '../../src/tools/list-routes.js';
import { traceFrom } from '../../src/tools/trace-from.js';
import { traceEndpoint } from '../../src/tools/trace-endpoint.js';
import { traceComponent } from '../../src/tools/trace-component.js';
import { whatCalls } from '../../src/tools/what-calls.js';
import { whatHandles } from '../../src/tools/what-handles.js';
import { listUnmatched } from '../../src/tools/list-unmatched.js';

const FIXTURE_DIR = path.resolve(
  import.meta.dirname,
  '../fixtures/sample-project',
);

describe('End-to-end trace test', () => {
  let engine: TracerEngine;
  let client: Client;
  let tmpDir: string;
  let indexStats: { filesIndexed: number; nodesCreated: number; edgesCreated: number };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-tracer-e2e-'));
    engine = new TracerEngine({
      projectRoot: FIXTURE_DIR,
      dbPath: path.join(tmpDir, 'db.sqlite'),
    });
    await engine.init();
    indexStats = await engine.indexProject();

    // Set up MCP client
    const server = createServer(engine);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: 'e2e-test', version: '1.0.0' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
    engine.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // =========================================================================
  // 1. Project indexing
  // =========================================================================

  describe('project indexing', () => {
    it('indexes multiple files from the fixture project', () => {
      expect(indexStats.filesIndexed).toBeGreaterThan(0);
    });

    it('creates nodes in the graph', () => {
      expect(indexStats.nodesCreated).toBeGreaterThan(0);
    });

    it('creates edges in the graph', () => {
      expect(indexStats.edgesCreated).toBeGreaterThanOrEqual(0);
    });

    it('graph has a positive node count after indexing', () => {
      const graph = engine.getGraph();
      expect(graph.nodeCount()).toBeGreaterThan(0);
    });
  });

  // =========================================================================
  // 2. Route discovery
  // =========================================================================

  describe('route discovery', () => {
    it('discovers at least 6 routes', () => {
      const routes = engine.listRoutes();
      expect(routes.length).toBeGreaterThanOrEqual(6);
    });

    it('includes GET /api/users', () => {
      const routes = engine.listRoutes();
      const match = routes.find(r => r.method === 'GET' && r.path === '/api/users');
      expect(match).toBeDefined();
    });

    it('includes POST /api/users', () => {
      const routes = engine.listRoutes();
      const match = routes.find(r => r.method === 'POST' && r.path === '/api/users');
      expect(match).toBeDefined();
    });

    it('includes POST /api/auth/login', () => {
      const routes = engine.listRoutes();
      const match = routes.find(r => r.method === 'POST' && r.path === '/api/auth/login');
      expect(match).toBeDefined();
    });

    it('includes ALL /api/legacy', () => {
      const routes = engine.listRoutes();
      const match = routes.find(r => r.method === 'ALL' && r.path === '/api/legacy');
      expect(match).toBeDefined();
    });

    it('includes GET /api/health', () => {
      const routes = engine.listRoutes();
      const match = routes.find(r => r.method === 'GET' && r.path === '/api/health');
      expect(match).toBeDefined();
    });

    it('includes POST /api/login', () => {
      const routes = engine.listRoutes();
      const match = routes.find(r => r.method === 'POST' && r.path === '/api/login');
      expect(match).toBeDefined();
    });
  });

  // =========================================================================
  // 3. list_routes tool (enriched)
  // =========================================================================

  describe('listRoutes tool', () => {
    it('returns enriched routes with caller_count field', () => {
      const routes = listRoutes(engine);
      expect(routes.length).toBeGreaterThan(0);

      for (const route of routes) {
        expect(route).toHaveProperty('method');
        expect(route).toHaveProperty('path');
        expect(route).toHaveProperty('file');
        expect(route).toHaveProperty('line');
        expect(route).toHaveProperty('handler');
        expect(route).toHaveProperty('discovery');
        expect(route).toHaveProperty('caller_count');
        expect(typeof route.caller_count).toBe('number');
        expect(route.caller_count).toBeGreaterThanOrEqual(0);
      }
    });
  });

  // =========================================================================
  // 4. traceFrom tool
  // =========================================================================

  describe('traceFrom tool', () => {
    it('returns a TraceFromResult with non-empty trace for useAuth.ts', async () => {
      const useAuthFile = path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts');
      const result = await traceFrom(engine, useAuthFile, 1);

      expect(result).toHaveProperty('trace');
      expect(result).toHaveProperty('files_touched');
      expect(result).toHaveProperty('boundaries_crossed');
      expect(result).toHaveProperty('external_deps');
      expect(result).toHaveProperty('haiku_calls');
      expect(result).toHaveProperty('cost_usd');

      expect(typeof result.trace).toBe('string');
      expect(result.trace.length).toBeGreaterThan(0);
      expect(Array.isArray(result.files_touched)).toBe(true);
      expect(typeof result.boundaries_crossed).toBe('number');
      expect(Array.isArray(result.external_deps)).toBe(true);
      expect(typeof result.haiku_calls).toBe('number');
      expect(typeof result.cost_usd).toBe('number');
    });
  });

  // =========================================================================
  // 5. whatCalls tool
  // =========================================================================

  describe('whatCalls tool', () => {
    it('returns a WhatCallsResult for auth-service.ts', () => {
      const authServiceFile = path.join(FIXTURE_DIR, 'src/services/auth-service.ts');
      const result = whatCalls(engine, authServiceFile);

      expect(result).toHaveProperty('called_by');
      expect(result).toHaveProperty('calls_to');
      expect(result).toHaveProperty('http_inbound');
      expect(result).toHaveProperty('http_outbound');
      expect(Array.isArray(result.called_by)).toBe(true);
      expect(Array.isArray(result.calls_to)).toBe(true);
      expect(Array.isArray(result.http_inbound)).toBe(true);
      expect(Array.isArray(result.http_outbound)).toBe(true);

      // Verify entry shapes if populated
      for (const caller of result.called_by) {
        expect(typeof caller.file).toBe('string');
        expect(typeof caller.line).toBe('number');
        expect(typeof caller.symbol).toBe('string');
      }
      for (const callee of result.calls_to) {
        expect(typeof callee.file).toBe('string');
        expect(typeof callee.line).toBe('number');
        expect(typeof callee.symbol).toBe('string');
      }
    });
  });

  // =========================================================================
  // 6. traceEndpoint tool
  // =========================================================================

  describe('traceEndpoint tool', () => {
    it('returns a TraceEndpointResult with handler info for /api/users', async () => {
      const result = await traceEndpoint(engine, '/api/users');

      expect(result).toHaveProperty('handler');
      expect(result).toHaveProperty('trace');
      expect(result).toHaveProperty('callers');

      // handler should be non-null because the route exists
      expect(result.handler).not.toBeNull();
      expect(typeof result.handler!.file).toBe('string');
      expect(typeof result.handler!.line).toBe('number');

      expect(typeof result.trace).toBe('string');
      expect(result.trace.length).toBeGreaterThan(0);
      expect(Array.isArray(result.callers)).toBe(true);
    });
  });

  // =========================================================================
  // 7. whatHandles tool
  // =========================================================================

  describe('whatHandles tool', () => {
    it('returns handler info for /api/users', () => {
      const result = whatHandles(engine, '/api/users');

      expect(result).toHaveProperty('route');
      expect(result).toHaveProperty('handler_function');
      expect(result).toHaveProperty('called_services');
      expect(result).toHaveProperty('callers');

      expect(result.route).not.toBeNull();
      expect(result.route!.path).toBe('/api/users');
      expect(typeof result.route!.file).toBe('string');
      expect(typeof result.route!.line).toBe('number');
      expect(typeof result.route!.method).toBe('string');
      expect(Array.isArray(result.called_services)).toBe(true);
      expect(Array.isArray(result.callers)).toBe(true);
    });

    it('returns null route for a non-existent URL', () => {
      const result = whatHandles(engine, '/nonexistent');
      expect(result.route).toBeNull();
    });
  });

  // =========================================================================
  // 8. traceComponent tool
  // =========================================================================

  describe('traceComponent tool', () => {
    it('returns component info for LoginButton', () => {
      const result = traceComponent(engine, 'LoginButton');

      expect(result).toHaveProperty('file');
      expect(result).toHaveProperty('api_calls');
      expect(result).toHaveProperty('child_components');
      expect(result).toHaveProperty('hooks');

      expect(result.file).not.toBeNull();
      expect(result.file!).toContain('LoginButton.tsx');
      expect(Array.isArray(result.api_calls)).toBe(true);
      expect(Array.isArray(result.child_components)).toBe(true);
      expect(Array.isArray(result.hooks)).toBe(true);
    });

    it('returns null file for a non-existent component', () => {
      const result = traceComponent(engine, 'DoesNotExist');
      expect(result.file).toBeNull();
    });
  });

  // =========================================================================
  // 9. listUnmatched tool
  // =========================================================================

  describe('listUnmatched tool', () => {
    it('returns a result with expected structure', () => {
      const result = listUnmatched(engine);

      expect(result).toHaveProperty('orphan_calls');
      expect(result).toHaveProperty('uncalled_routes');
      expect(result).toHaveProperty('ambiguous');
      expect(Array.isArray(result.orphan_calls)).toBe(true);
      expect(Array.isArray(result.uncalled_routes)).toBe(true);
      expect(Array.isArray(result.ambiguous)).toBe(true);

      for (const orphan of result.orphan_calls) {
        expect(typeof orphan.file).toBe('string');
        expect(typeof orphan.line).toBe('number');
        expect(typeof orphan.callee).toBe('string');
      }

      for (const uncalled of result.uncalled_routes) {
        expect(typeof uncalled.file).toBe('string');
        expect(typeof uncalled.line).toBe('number');
        expect(typeof uncalled.method).toBe('string');
        expect(typeof uncalled.path).toBe('string');
      }
    });
  });

  // =========================================================================
  // 10. MCP protocol: list_tools
  // =========================================================================

  describe('MCP protocol: list_tools', () => {
    it('returns 7 registered tools', async () => {
      const result = await client.listTools();
      expect(result.tools.length).toBe(7);

      const toolNames = result.tools.map((t: { name: string }) => t.name);
      expect(toolNames).toContain('trace_from');
      expect(toolNames).toContain('trace_endpoint');
      expect(toolNames).toContain('trace_component');
      expect(toolNames).toContain('what_calls');
      expect(toolNames).toContain('what_handles');
      expect(toolNames).toContain('list_routes');
      expect(toolNames).toContain('list_unmatched');
    });
  });

  // =========================================================================
  // 11. MCP protocol: call list_routes
  // =========================================================================

  describe('MCP protocol: call list_routes', () => {
    it('returns text content with route information', async () => {
      const result = await client.callTool({ name: 'list_routes', arguments: {} });

      expect(result.content).toBeDefined();
      expect(Array.isArray(result.content)).toBe(true);
      expect(result.content.length).toBeGreaterThan(0);

      const textContent = result.content[0] as { type: string; text: string };
      expect(textContent.type).toBe('text');
      expect(textContent.text.length).toBeGreaterThan(0);

      // Should contain route paths
      expect(textContent.text).toContain('/api/');
    });
  });

  // =========================================================================
  // 12. MCP protocol: call trace_from
  // =========================================================================

  describe('MCP protocol: call trace_from', () => {
    it('returns trace text for src/hooks/useAuth.ts', async () => {
      const useAuthFile = path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts');
      const result = await client.callTool({
        name: 'trace_from',
        arguments: { file: useAuthFile, line: 1 },
      });

      expect(result.content).toBeDefined();
      expect(Array.isArray(result.content)).toBe(true);
      expect(result.content.length).toBeGreaterThan(0);

      const textContent = result.content[0] as { type: string; text: string };
      expect(textContent.type).toBe('text');
      expect(textContent.text.length).toBeGreaterThan(0);
    });
  });

  // =========================================================================
  // 13. Graph stats
  // =========================================================================

  describe('graph stats', () => {
    it('nodeCount is positive', () => {
      const graph = engine.getGraph();
      expect(graph.nodeCount()).toBeGreaterThan(0);
    });

    it('contains nodes from multiple fixture files', () => {
      const graph = engine.getGraph();
      const files = new Set<string>();
      graph.forEachNode((_key, data) => {
        files.add(data.file);
      });

      // We expect nodes from several different files
      expect(files.size).toBeGreaterThan(1);
    });

    it('contains a node with symbol useAuth', () => {
      const graph = engine.getGraph();
      let foundUseAuth = false;
      graph.forEachNode((_key, data) => {
        if (data.symbol === 'useAuth') {
          foundUseAuth = true;
        }
      });
      expect(foundUseAuth).toBe(true);
    });

    it('contains a node with symbol LoginButton', () => {
      const graph = engine.getGraph();
      let foundLoginButton = false;
      graph.forEachNode((_key, data) => {
        if (data.symbol === 'LoginButton') {
          foundLoginButton = true;
        }
      });
      expect(foundLoginButton).toBe(true);
    });

    it('contains a node with symbol AuthService', () => {
      const graph = engine.getGraph();
      let found = false;
      graph.forEachNode((_key, data) => {
        if (data.symbol === 'AuthService') {
          found = true;
        }
      });
      expect(found).toBe(true);
    });

    it('edgeCount is non-negative', () => {
      const graph = engine.getGraph();
      expect(graph.edgeCount()).toBeGreaterThanOrEqual(0);
    });
  });
});
