import fs from 'fs';
import path from 'path';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CodeTracerConfig {
  projectRoot: string;
  framework: 'nextjs' | 'express' | 'generic';
  sourceDirs: string[];         // directories to scan (relative to projectRoot)
  extensions: string[];         // file extensions to include
  skipDirs: string[];           // directories to skip
  dbPath: string;               // SQLite database path
  anthropicApiKey?: string;     // for Haiku boundary resolution
  maxDepth: number;             // max trace depth (default 20)
  maxConcurrent: number;        // max concurrent traces (default 3)
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const NEXT_CONFIG_FILES = ['next.config.js', 'next.config.ts', 'next.config.mjs'];

const SERVER_FRAMEWORK_PACKAGES = ['express', 'hono', 'fastify'];

const KNOWN_SOURCE_DIRS = ['src', 'app', 'pages', 'server', 'lib'];

const DEFAULT_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];

const DEFAULT_SKIP_DIRS = [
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
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fileExists(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function dirExists(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function detectFramework(projectRoot: string): 'nextjs' | 'express' | 'generic' {
  // 1. Check for next.config.* files
  for (const configFile of NEXT_CONFIG_FILES) {
    if (fileExists(path.join(projectRoot, configFile))) {
      return 'nextjs';
    }
  }

  // 2. Check package.json for server framework dependencies
  const pkgPath = path.join(projectRoot, 'package.json');
  if (fileExists(pkgPath)) {
    try {
      const raw = fs.readFileSync(pkgPath, 'utf-8');
      const pkg = JSON.parse(raw) as Record<string, unknown>;
      const deps = (pkg.dependencies ?? {}) as Record<string, string>;
      const devDeps = (pkg.devDependencies ?? {}) as Record<string, string>;
      const allDeps = { ...deps, ...devDeps };

      for (const framework of SERVER_FRAMEWORK_PACKAGES) {
        if (framework in allDeps) {
          return 'express';
        }
      }
    } catch {
      // Malformed package.json — ignore
    }
  }

  return 'generic';
}

function detectSourceDirs(projectRoot: string): string[] {
  const found: string[] = [];

  for (const dir of KNOWN_SOURCE_DIRS) {
    if (dirExists(path.join(projectRoot, dir))) {
      found.push(dir);
    }
  }

  // Fall back to root if no known directories found
  if (found.length === 0) {
    found.push('.');
  }

  return found;
}

function loadConfigFile(projectRoot: string): Partial<CodeTracerConfig> {
  const configPath = path.join(projectRoot, '.code-tracer.json');
  if (!fileExists(configPath)) {
    return {};
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as Partial<CodeTracerConfig>;
  } catch {
    // Malformed JSON — ignore and use defaults
    return {};
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function loadConfig(projectRoot: string): CodeTracerConfig {
  // 1. Load .code-tracer.json overrides (if present)
  const overrides = loadConfigFile(projectRoot);

  // 2. Build defaults via auto-detection
  const defaults: CodeTracerConfig = {
    projectRoot,
    framework: detectFramework(projectRoot),
    sourceDirs: detectSourceDirs(projectRoot),
    extensions: DEFAULT_EXTENSIONS,
    skipDirs: DEFAULT_SKIP_DIRS,
    dbPath: path.join(projectRoot, '.code-tracer', 'db.sqlite'),
    anthropicApiKey: process.env.ANTHROPIC_API_KEY,
    maxDepth: 20,
    maxConcurrent: 3,
  };

  // 3. Shallow-merge overrides on top of defaults
  return { ...defaults, ...overrides, projectRoot };
}
