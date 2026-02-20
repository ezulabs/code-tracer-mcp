import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createServer } from '../../src/server.js';
import type { TracerEngine } from '../../src/core/engine.js';

// ---------------------------------------------------------------------------
// Mock TracerEngine — stubs every method used by tool handlers
// ---------------------------------------------------------------------------

function createMockEngine(): TracerEngine {
  return {
    init: async () => {},
    indexProject: async () => ({ filesIndexed: 0, nodesCreated: 0, edgesCreated: 0 }),
    indexFile: async () => {},
    traceFrom: async () => 'trace_from result',
    traceEndpoint: async () => 'trace_endpoint result',
    listRoutes: () => [],
    findRoute: () => undefined,
    matchRoute: () => false,
    whatCalls: () => ({ callers: [], callees: [] }),
    close: () => {},
  } as unknown as TracerEngine;
}

// ---------------------------------------------------------------------------
// Expected tool definitions
// ---------------------------------------------------------------------------

const EXPECTED_TOOLS = [
  'trace_from',
  'trace_endpoint',
  'trace_component',
  'what_calls',
  'what_handles',
  'list_routes',
  'list_unmatched',
] as const;

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('MCP Server (createServer)', () => {
  let mcpServer: McpServer;
  let client: Client;
  let clientTransport: InMemoryTransport;
  let serverTransport: InMemoryTransport;

  beforeAll(async () => {
    const engine = createMockEngine();
    mcpServer = createServer(engine);

    // Create linked in-memory transports
    [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    // Connect both sides
    await mcpServer.connect(serverTransport);
    client = new Client({ name: 'test-client', version: '1.0.0' });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
    await mcpServer.close();
  });

  it('returns an McpServer instance', () => {
    expect(mcpServer).toBeInstanceOf(McpServer);
  });

  it('registers all 7 tools', async () => {
    const result = await client.listTools();
    const toolNames = result.tools.map(t => t.name);

    expect(toolNames).toHaveLength(7);
    for (const name of EXPECTED_TOOLS) {
      expect(toolNames).toContain(name);
    }
  });

  it('trace_from has correct input schema', async () => {
    const result = await client.listTools();
    const tool = result.tools.find(t => t.name === 'trace_from');

    expect(tool).toBeDefined();
    expect(tool!.inputSchema.type).toBe('object');
    expect(tool!.inputSchema.properties).toBeDefined();

    const props = tool!.inputSchema.properties!;
    expect(props).toHaveProperty('file');
    expect(props).toHaveProperty('line');
    expect(props).toHaveProperty('depth');

    // file and line are required
    expect(tool!.inputSchema.required).toContain('file');
    expect(tool!.inputSchema.required).toContain('line');
  });

  it('trace_endpoint has correct input schema', async () => {
    const result = await client.listTools();
    const tool = result.tools.find(t => t.name === 'trace_endpoint');

    expect(tool).toBeDefined();
    const props = tool!.inputSchema.properties!;
    expect(props).toHaveProperty('url');
    expect(props).toHaveProperty('method');
    expect(tool!.inputSchema.required).toContain('url');
  });

  it('trace_component has correct input schema', async () => {
    const result = await client.listTools();
    const tool = result.tools.find(t => t.name === 'trace_component');

    expect(tool).toBeDefined();
    const props = tool!.inputSchema.properties!;
    expect(props).toHaveProperty('name');
    expect(tool!.inputSchema.required).toContain('name');
  });

  it('what_calls has correct input schema', async () => {
    const result = await client.listTools();
    const tool = result.tools.find(t => t.name === 'what_calls');

    expect(tool).toBeDefined();
    const props = tool!.inputSchema.properties!;
    expect(props).toHaveProperty('file');
    expect(tool!.inputSchema.required).toContain('file');
  });

  it('what_handles has correct input schema', async () => {
    const result = await client.listTools();
    const tool = result.tools.find(t => t.name === 'what_handles');

    expect(tool).toBeDefined();
    const props = tool!.inputSchema.properties!;
    expect(props).toHaveProperty('url');
    expect(tool!.inputSchema.required).toContain('url');
  });

  it('list_routes has empty input schema', async () => {
    const result = await client.listTools();
    const tool = result.tools.find(t => t.name === 'list_routes');

    expect(tool).toBeDefined();
    expect(tool!.inputSchema.type).toBe('object');
  });

  it('list_unmatched has empty input schema', async () => {
    const result = await client.listTools();
    const tool = result.tools.find(t => t.name === 'list_unmatched');

    expect(tool).toBeDefined();
    expect(tool!.inputSchema.type).toBe('object');
  });

  it('every tool has a description', async () => {
    const result = await client.listTools();
    for (const tool of result.tools) {
      expect(tool.description, `${tool.name} should have a description`).toBeTruthy();
    }
  });

  it('calling a tool returns text content', async () => {
    const result = await client.callTool({ name: 'list_routes', arguments: {} });
    expect(result.content).toBeDefined();
    expect(Array.isArray(result.content)).toBe(true);

    const content = result.content as Array<{ type: string; text: string }>;
    expect(content.length).toBeGreaterThan(0);
    expect(content[0].type).toBe('text');
    expect(typeof content[0].text).toBe('string');
  });

  it('trace_from tool calls engine.traceFrom', async () => {
    const result = await client.callTool({
      name: 'trace_from',
      arguments: { file: 'test.ts', line: 1 },
    });

    const content = result.content as Array<{ type: string; text: string }>;
    expect(content[0].type).toBe('text');
    expect(content[0].text).toContain('trace_from result');
  });

  it('trace_endpoint tool calls engine.traceEndpoint', async () => {
    const result = await client.callTool({
      name: 'trace_endpoint',
      arguments: { url: '/api/users', method: 'GET' },
    });

    const content = result.content as Array<{ type: string; text: string }>;
    expect(content[0].type).toBe('text');
    expect(content[0].text).toContain('trace_endpoint result');
  });
});
