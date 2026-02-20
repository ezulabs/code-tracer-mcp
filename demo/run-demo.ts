import { TracerEngine } from '../src/core/engine.js';
import { createServer } from '../src/server.js';
import { listRoutes } from '../src/tools/list-routes.js';
import { traceComponent } from '../src/tools/trace-component.js';
import { whatCalls } from '../src/tools/what-calls.js';
import { traceFrom } from '../src/tools/trace-from.js';
import { listUnmatched } from '../src/tools/list-unmatched.js';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

async function main() {
  const DEMO = path.resolve(import.meta.dirname, 'nextjs-app');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-demo-'));

  const engine = new TracerEngine({ projectRoot: DEMO, dbPath: path.join(tmp, 'db.sqlite') });
  await engine.init();
  const stats = await engine.indexProject();

  console.log('=== DEMO PROJECT ANALYSIS ===');
  console.log(`Files indexed: ${stats.filesIndexed}`);
  console.log(`Nodes created: ${stats.nodesCreated}`);
  console.log(`Edges created: ${stats.edgesCreated}`);
  console.log(`Graph nodes:   ${engine.getGraph().nodeCount()}`);

  console.log('\n=== ROUTES DISCOVERED ===');
  const routes = listRoutes(engine);
  for (const r of routes) {
    console.log(`  ${r.method.padEnd(7)} ${r.path.padEnd(40)} [${r.file}:${r.line}]  (${r.discovery})`);
  }
  console.log(`  Total: ${routes.length} routes`);

  console.log('\n=== TRACE COMPONENT: LoginForm ===');
  const comp = traceComponent(engine, 'LoginForm');
  console.log(`  File: ${comp.file}`);
  console.log(`  API calls: ${comp.api_calls.length}`);
  console.log(`  Children: ${comp.child_components.map(c => c.name).join(', ') || '(none)'}`);
  console.log(`  Hooks: ${comp.hooks.map(h => h.name).join(', ') || '(none)'}`);

  console.log('\n=== TRACE COMPONENT: PostCard ===');
  const postCard = traceComponent(engine, 'PostCard');
  console.log(`  File: ${postCard.file}`);
  console.log(`  Children: ${postCard.child_components.map(c => c.name).join(', ') || '(none)'}`);

  console.log('\n=== WHAT CALLS auth-service.ts ===');
  const wc = whatCalls(engine, 'src/services/auth-service.ts');
  console.log(`  Called by: ${wc.called_by.map(c => `${c.symbol} [${c.file}]`).join(', ') || '(none)'}`);
  console.log(`  Calls to: ${wc.calls_to.map(c => `${c.symbol} [${c.file}]`).join(', ') || '(none)'}`);
  console.log(`  HTTP inbound: ${wc.http_inbound.length} routes`);

  console.log('\n=== LIST UNMATCHED ===');
  const unmatched = listUnmatched(engine);
  console.log(`  Orphan HTTP calls: ${unmatched.orphan_calls.length}`);
  console.log(`  Uncalled routes: ${unmatched.uncalled_routes.length}`);

  console.log('\n=== TRACE FROM useAuth hook ===');
  const tf = await traceFrom(engine, 'app/(dashboard)/hooks/useAuth.ts', 1);
  console.log(tf.trace);
  console.log(`  Files touched: ${tf.files_touched.join(', ')}`);
  console.log(`  Boundaries crossed: ${tf.boundaries_crossed}`);

  console.log('\n=== MCP PROTOCOL TEST ===');
  const server = createServer(engine);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await server.connect(st);
  const client = new Client({ name: 'demo', version: '1.0.0' });
  await client.connect(ct);

  const tools = await client.listTools();
  console.log(`  Registered tools: ${tools.tools.map(t => t.name).join(', ')}`);

  const routeResult = await client.callTool({ name: 'list_routes', arguments: {} });
  const routeText = (routeResult.content as Array<{ text: string }>)[0].text;
  console.log(`  list_routes returned ${routeText.split('\n').length} lines`);

  await client.close();
  await server.close();
  engine.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\nDemo complete!');
}

main().catch(err => {
  console.error('Demo failed:', err);
  process.exit(1);
});
