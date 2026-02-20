import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { TracerEngine } from '../../src/core/engine.js';
import { createServer } from '../../src/server.js';

const FIXTURE_DIR = path.resolve(
  import.meta.dirname,
  '../fixtures/sample-project',
);

describe('Startup pipeline', () => {
  let engine: TracerEngine;
  let client: Client;
  let tmpDir: string;
  let dbPath: string;
  let indexStats: { filesIndexed: number; nodesCreated: number; edgesCreated: number };

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-tracer-startup-'));
    dbPath = path.join(tmpDir, 'db.sqlite');

    // 1. Create engine with config
    engine = new TracerEngine({
      projectRoot: FIXTURE_DIR,
      dbPath,
    });

    // 2. Initialise engine (DB, graph, adapters, routes)
    await engine.init();

    // 3. Index project files
    indexStats = await engine.indexProject();

    // 4. Create MCP server and connect via InMemoryTransport
    const server = createServer(engine);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);

    client = new Client({ name: 'test-client', version: '1.0.0' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
    engine.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // ── Database creation ─────────────────────────────────────────────────

  it('creates the database file on disk', () => {
    expect(fs.existsSync(dbPath)).toBe(true);
  });

  // ── Project indexing ──────────────────────────────────────────────────

  it('indexes at least one file from the fixture project', () => {
    expect(indexStats.filesIndexed).toBeGreaterThan(0);
  });

  // ── Route discovery ───────────────────────────────────────────────────

  it('discovers routes from the fixture project', () => {
    const routes = engine.listRoutes();
    expect(routes.length).toBeGreaterThan(0);
  });

  // ── Graph population ──────────────────────────────────────────────────

  it('populates the graph with nodes after indexing', () => {
    const graph = engine.getGraph();
    expect(graph.nodeCount()).toBeGreaterThan(0);
  });

  // ── MCP protocol: list_tools ──────────────────────────────────────────

  it('responds to list_tools with the expected tool names', async () => {
    const result = await client.listTools();
    const toolNames = result.tools.map((t: { name: string }) => t.name);

    expect(toolNames).toContain('trace_from');
    expect(toolNames).toContain('list_routes');
    expect(toolNames).toContain('trace_endpoint');
    expect(toolNames).toContain('what_calls');
  });

  // ── MCP protocol: list_routes tool call ───────────────────────────────

  it('returns route data when calling the list_routes tool', async () => {
    const result = await client.callTool({ name: 'list_routes', arguments: {} });

    expect(result.content).toBeDefined();
    expect(Array.isArray(result.content)).toBe(true);
    expect(result.content.length).toBeGreaterThan(0);

    // The first content item should be text with route information
    const textContent = result.content[0] as { type: string; text: string };
    expect(textContent.type).toBe('text');
    // Routes should contain path-like patterns (e.g. /api/...)
    expect(textContent.text.length).toBeGreaterThan(0);
  });

  // ── MCP protocol: trace_from tool call ────────────────────────────────

  it('returns trace data when calling the trace_from tool', async () => {
    const hookFile = path.join(FIXTURE_DIR, 'src/hooks/useAuth.ts');

    const result = await client.callTool({
      name: 'trace_from',
      arguments: { file: hookFile, line: 3 },
    });

    expect(result.content).toBeDefined();
    expect(Array.isArray(result.content)).toBe(true);
    expect(result.content.length).toBeGreaterThan(0);

    const textContent = result.content[0] as { type: string; text: string };
    expect(textContent.type).toBe('text');
    expect(textContent.text.length).toBeGreaterThan(0);
  });

  // ── MCP protocol: what_calls tool call ────────────────────────────────

  it('returns caller/callee data when calling the what_calls tool', async () => {
    const targetFile = path.join(FIXTURE_DIR, 'src/services/auth-service.ts');

    const result = await client.callTool({
      name: 'what_calls',
      arguments: { file: targetFile },
    });

    expect(result.content).toBeDefined();
    expect(Array.isArray(result.content)).toBe(true);
    expect(result.content.length).toBeGreaterThan(0);

    const textContent = result.content[0] as { type: string; text: string };
    expect(textContent.type).toBe('text');
    // The response is JSON, should be parseable
    expect(() => JSON.parse(textContent.text)).not.toThrow();
  });

  // ── End-to-end: index, discover, trace ────────────────────────────────

  it('can trace from a discovered route through the MCP protocol', async () => {
    // First, get routes via the MCP protocol
    const routeResult = await client.callTool({ name: 'list_routes', arguments: {} });
    const routeText = (routeResult.content[0] as { type: string; text: string }).text;

    // If routes are discovered, we should be able to trace an endpoint
    if (!routeText.includes('No routes')) {
      const result = await client.callTool({
        name: 'trace_endpoint',
        arguments: { url: '/api/users' },
      });

      expect(result.content).toBeDefined();
      const textContent = result.content[0] as { type: string; text: string };
      expect(textContent.type).toBe('text');
      expect(textContent.text.length).toBeGreaterThan(0);
    }
  });
});
