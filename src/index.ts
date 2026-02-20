#!/usr/bin/env node
// Code Tracer MCP Server - entry point

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './server.js';
import { TracerEngine } from './core/engine.js';
import { ProcessCoordinator } from './concurrency/coordinator.js';
import { FileWatcher } from './incremental/watcher.js';
import path from 'path';
import type { EngineConfig } from './core/engine.js';
import type { StatusCallback } from './server.js';

// ---------------------------------------------------------------------------
// Helpers — log to stderr so we don't interfere with the MCP JSON-RPC
// protocol on stdout.
// ---------------------------------------------------------------------------

function log(msg: string): void {
  process.stderr.write(`[code-tracer] ${msg}\n`);
}

// ---------------------------------------------------------------------------
// Load configuration — try the config module, fall back to defaults
// ---------------------------------------------------------------------------

interface StartupConfig {
  projectRoot: string;
  sourceDirs?: string[];
  extensions?: string[];
  dbPath?: string;
  anthropicApiKey?: string;
  maxDepth?: number;
  maxConcurrent?: number;
}

async function loadStartupConfig(projectRoot: string): Promise<StartupConfig> {
  try {
    const { loadConfig } = await import('./config.js');
    return loadConfig(projectRoot);
  } catch {
    return {
      projectRoot,
      dbPath: undefined,
      anthropicApiKey: process.env.ANTHROPIC_API_KEY,
      maxDepth: 20,
      maxConcurrent: 3,
    };
  }
}

// ---------------------------------------------------------------------------
// Engine factory — called lazily on first tool use
// ---------------------------------------------------------------------------

async function createEngine(onStatus: StatusCallback): Promise<TracerEngine> {
  const projectRoot = path.resolve(process.argv[2] || process.cwd());
  log(`Initializing for project: ${projectRoot}`);
  onStatus(`Indexing project: ${projectRoot}`);

  const config = await loadStartupConfig(projectRoot);

  const engineConfig: EngineConfig = {
    projectRoot: config.projectRoot,
    dbPath: config.dbPath,
    anthropicApiKey: config.anthropicApiKey,
    maxDepth: config.maxDepth ?? 20,
  };

  const engine = new TracerEngine(engineConfig);
  await engine.init();
  onStatus('Scanning files...');

  const stats = await engine.indexProject();
  onStatus(`Indexed ${stats.filesIndexed} files, ${stats.nodesCreated} nodes, ${stats.edgesCreated} edges`);
  log(
    `Indexing complete: ${stats.filesIndexed} files, ` +
    `${stats.nodesCreated} nodes, ${stats.edgesCreated} edges`,
  );

  // Start file watcher if we're the primary instance
  const coordinator = new ProcessCoordinator();
  const isPrimary = await coordinator.tryBecomePrimary(projectRoot);
  log(`Process role: ${isPrimary ? 'primary' : 'secondary'}`);

  if (isPrimary) {
    const watchDirs = config.sourceDirs
      ? config.sourceDirs.map((d) => (d.startsWith('/') ? d : `${projectRoot}/${d}`))
      : [projectRoot];
    const watchExtensions = config.extensions ?? ['.ts', '.tsx', '.js', '.jsx'];

    const watcher = new FileWatcher(watchDirs, watchExtensions);

    watcher.on('change', (filePath: string) => {
      log(`File changed: ${filePath}`);
      engine.indexFile(filePath).catch((err) => {
        log(`Error re-indexing ${filePath}: ${err}`);
      });
    });

    watcher.on('add', (filePath: string) => {
      log(`File added: ${filePath}`);
      engine.indexFile(filePath).catch((err) => {
        log(`Error indexing new file ${filePath}: ${err}`);
      });
    });

    watcher.start();
    log('File watcher started');

    // Cleanup on shutdown
    const cleanup = async (): Promise<void> => {
      await watcher.stop();
      await coordinator.release();
      engine.close();
    };
    process.on('SIGINT', () => { void cleanup().then(() => process.exit(0)); });
    process.on('SIGTERM', () => { void cleanup().then(() => process.exit(0)); });
  }

  return engine;
}

// ---------------------------------------------------------------------------
// Main — start MCP transport immediately, engine initializes on first call
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  log('Starting MCP server (engine will init on first tool call)');

  const server = createServer(createEngine);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log('MCP server connected via stdio — ready for tool calls');
}

main().catch((err) => {
  log(`Fatal error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
