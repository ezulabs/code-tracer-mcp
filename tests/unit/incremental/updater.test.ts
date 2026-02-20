import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { IncrementalUpdater } from '../../../src/incremental/updater.js';
import { GraphStore } from '../../../src/graph/store.js';
import { Database } from '../../../src/db.js';
import { TypeScriptAdapter } from '../../../src/adapters/typescript/adapter.js';
import fs from 'fs';
import path from 'path';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../fixtures/sample-project');
const TEST_DB = path.join(import.meta.dirname, '../tmp/updater-test.db');

describe('IncrementalUpdater', () => {
  let db: Database;
  let graph: GraphStore;
  let adapter: TypeScriptAdapter;
  let updater: IncrementalUpdater;

  beforeEach(() => {
    fs.mkdirSync(path.dirname(TEST_DB), { recursive: true });
    db = new Database(TEST_DB);
    graph = new GraphStore();
    adapter = new TypeScriptAdapter(FIXTURE_DIR);
    updater = new IncrementalUpdater(adapter, graph, db);
  });

  afterEach(() => {
    db.close();
    for (const ext of ['', '-wal', '-shm']) {
      try { fs.unlinkSync(TEST_DB + ext); } catch {}
    }
  });

  it('adds nodes to graph on first parse', async () => {
    const content = fs.readFileSync(path.join(FIXTURE_DIR, 'src/utils/format.ts'), 'utf-8');
    const filePath = path.join(FIXTURE_DIR, 'src/utils/format.ts');
    const result = await updater.updateFile(filePath, content);

    expect(result).not.toBe('none');
    const nodes = graph.getNodesByFile(filePath);
    expect(nodes.length).toBeGreaterThan(0);
  });

  it('returns none when content hash unchanged', async () => {
    const filePath = path.join(FIXTURE_DIR, 'src/utils/format.ts');
    const content = fs.readFileSync(filePath, 'utf-8');

    await updater.updateFile(filePath, content);
    const result = await updater.updateFile(filePath, content);

    expect(result).toBe('none');
  });

  it('detects calls_changed when a call is added', async () => {
    const filePath = path.join(FIXTURE_DIR, 'src/utils/format.ts');
    const original = fs.readFileSync(filePath, 'utf-8');

    await updater.updateFile(filePath, original);

    const modified = original + '\nexport function greet() { return formatName("a", "b"); }\n';
    const result = await updater.updateFile(filePath, modified);

    // Should detect structural change (new function + call)
    expect(['calls_changed', 'exports_changed', 'imports_changed']).toContain(result);
  });

  it('updates graph when imports change', async () => {
    const filePath = '/test/file.ts';
    const original = 'export function foo() { return 1; }';

    await updater.updateFile(filePath, original);

    const modified = "import { bar } from './bar';\nexport function foo() { return bar(); }";
    const result = await updater.updateFile(filePath, modified);

    expect(result).toBe('imports_changed');
  });

  it('rebuilds graph nodes on structural change', async () => {
    const filePath = '/test/rebuild.ts';
    const original = 'export function alpha() { return 1; }';

    await updater.updateFile(filePath, original);
    const nodesBefore = graph.getNodesByFile(filePath);
    expect(nodesBefore.length).toBe(1);
    expect(nodesBefore[0].symbol).toBe('alpha');

    const modified = 'export function alpha() { return 1; }\nexport function beta() { return 2; }';
    const result = await updater.updateFile(filePath, modified);

    expect(result).not.toBe('none');
    const nodesAfter = graph.getNodesByFile(filePath);
    expect(nodesAfter.length).toBe(2);
    const symbols = nodesAfter.map(n => n.symbol).sort();
    expect(symbols).toEqual(['alpha', 'beta']);
  });

  it('persists file record to database', async () => {
    const filePath = '/test/persist.ts';
    const content = 'export const x = 42;';

    await updater.updateFile(filePath, content);

    const record = db.getFile(filePath);
    expect(record).not.toBeNull();
    expect(record!.path).toBe(filePath);
    expect(record!.contentHash).toBeTruthy();
  });

  it('detects body_only when only function body changes', async () => {
    const filePath = '/test/body.ts';
    const original = 'export function foo() { return 1; }';
    await updater.updateFile(filePath, original);

    const modified = 'export function foo() { return 2; }';
    const result = await updater.updateFile(filePath, modified);

    expect(result).toBe('body_only');
  });
});
