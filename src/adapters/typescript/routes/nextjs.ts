import type { Route } from '../../interface.js';
import fs from 'node:fs';
import path from 'node:path';

const ROUTE_FILE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx'];
const HTTP_METHOD_REGEX = /export\s+(async\s+)?function\s+(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)/g;
const PAGES_SKIP_FILES = new Set(['_app', '_document', '_error', '_middleware']);

/**
 * Recursively walk a directory tree and collect all file paths.
 */
function walkDir(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Convert a Next.js file-system path segment to a URL pattern segment.
 * - `[param]`        -> `:param`
 * - `[...slug]`      -> `*slug`
 * - `[[...catchAll]]` -> `*catchAll`
 */
function convertDynamicSegment(segment: string): string {
  // Optional catch-all: [[...catchAll]]
  const optionalCatchAll = segment.match(/^\[\[\.\.\.(\w+)\]\]$/);
  if (optionalCatchAll) {
    return `*${optionalCatchAll[1]}`;
  }

  // Catch-all: [...slug]
  const catchAll = segment.match(/^\[\.\.\.(\w+)\]$/);
  if (catchAll) {
    return `*${catchAll[1]}`;
  }

  // Dynamic segment: [param]
  const dynamic = segment.match(/^\[(\w+)\]$/);
  if (dynamic) {
    return `:${dynamic[1]}`;
  }

  return segment;
}

/**
 * Convert a file path relative to the router root into a URL path.
 * For App Router: strips the trailing `route.{ext}` filename.
 * For Pages Router: strips the file extension.
 */
function filePathToUrlPath(relativePath: string, isAppRouter: boolean): string {
  const segments = relativePath.split(path.sep);

  if (isAppRouter) {
    // Remove the last segment (route.ts/route.tsx/etc.)
    segments.pop();
  } else {
    // Remove extension from the last segment
    const lastIdx = segments.length - 1;
    const ext = path.extname(segments[lastIdx]);
    segments[lastIdx] = segments[lastIdx].slice(0, -ext.length);

    // If the file is named 'index', remove it to get the directory path
    if (segments[lastIdx] === 'index') {
      segments.pop();
    }
  }

  const converted = segments.map(convertDynamicSegment);
  return '/' + converted.join('/');
}

/**
 * Find the line number of a regex match within file content.
 */
function findLineNumber(content: string, matchIndex: number): number {
  const upToMatch = content.slice(0, matchIndex);
  return upToMatch.split('\n').length;
}

/**
 * List monorepo package directories (packages/*, apps/*).
 */
function listPackageDirs(projectRoot: string): string[] {
  const dirs: string[] = [];
  for (const container of ['packages', 'apps']) {
    const containerDir = path.join(projectRoot, container);
    if (!fs.existsSync(containerDir)) continue;
    const entries = fs.readdirSync(containerDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        dirs.push(path.join(containerDir, entry.name));
      }
    }
  }
  return dirs;
}

/**
 * Find all app directories — checks root, src/, and monorepo packages.
 */
function findAppDirs(projectRoot: string): string[] {
  const found: string[] = [];
  const roots = [projectRoot, ...listPackageDirs(projectRoot)];

  for (const root of roots) {
    for (const sub of ['app', path.join('src', 'app')]) {
      const dir = path.join(root, sub);
      if (fs.existsSync(dir)) {
        process.stderr.write(`[code-tracer] Found app dir: ${dir}\n`);
        found.push(dir);
      }
    }
  }

  if (found.length === 0) {
    process.stderr.write(`[code-tracer] No app directories found in ${projectRoot}\n`);
  }

  return found;
}

/**
 * Find all pages/api directories — checks root, src/, and monorepo packages.
 */
function findPagesApiDirs(projectRoot: string): string[] {
  const found: string[] = [];
  const roots = [projectRoot, ...listPackageDirs(projectRoot)];

  for (const root of roots) {
    for (const sub of [path.join('pages', 'api'), path.join('src', 'pages', 'api')]) {
      const dir = path.join(root, sub);
      if (fs.existsSync(dir)) {
        found.push(dir);
      }
    }
  }

  return found;
}

/**
 * Scan App Router route files under `app/` or `src/app/` directory.
 */
function scanAppRouter(projectRoot: string): Route[] {
  const routes: Route[] = [];
  const appDirs = findAppDirs(projectRoot);

  if (appDirs.length === 0) return routes;

  const allFiles = appDirs.flatMap(walkDir);

  for (const filePath of allFiles) {
    const basename = path.basename(filePath);
    const ext = path.extname(filePath);

    // Only process route.{ts,tsx,js,jsx} files
    if (!ROUTE_FILE_EXTENSIONS.includes(ext)) continue;
    const nameWithoutExt = basename.slice(0, -ext.length);
    if (nameWithoutExt !== 'route') continue;

    const content = fs.readFileSync(filePath, 'utf-8');
    const parentAppDir = appDirs.find(d => filePath.startsWith(d + path.sep))!;
    const relativePath = path.relative(parentAppDir, filePath);
    const urlPath = filePathToUrlPath(relativePath, true);

    // Find all exported HTTP method functions
    let match: RegExpExecArray | null;
    // Reset lastIndex for the global regex
    HTTP_METHOD_REGEX.lastIndex = 0;
    while ((match = HTTP_METHOD_REGEX.exec(content)) !== null) {
      const method = match[2];
      const line = findLineNumber(content, match.index);

      routes.push({
        method,
        path: urlPath,
        file: filePath,
        line,
        handler: method,
        discovery: 'filesystem',
      });
    }
  }

  return routes;
}

/**
 * Scan Pages Router route files under `pages/api/` directory.
 */
function scanPagesRouter(projectRoot: string): Route[] {
  const routes: Route[] = [];
  const pagesApiDirs = findPagesApiDirs(projectRoot);

  if (pagesApiDirs.length === 0) return routes;

  const allFiles = pagesApiDirs.flatMap(walkDir);

  for (const filePath of allFiles) {
    const ext = path.extname(filePath);

    // Only process .ts, .tsx, .js, .jsx files
    if (!ROUTE_FILE_EXTENSIONS.includes(ext)) continue;

    // Skip special Next.js files
    const basename = path.basename(filePath, ext);
    if (PAGES_SKIP_FILES.has(basename)) continue;

    // Build URL path relative to `pages` (not `pages/api`) so the path includes `/api/`
    const parentPagesDir = pagesApiDirs.find(d => filePath.startsWith(d + path.sep))!;
    const relativeToPagesApi = path.relative(parentPagesDir, filePath);
    const urlPath = '/api' + filePathToUrlPath(relativeToPagesApi, false).replace(/^\/$/, '');

    // Find line number of default export if present, otherwise line 1
    const content = fs.readFileSync(filePath, 'utf-8');
    const defaultExportMatch = content.match(/export\s+default/);
    const line = defaultExportMatch
      ? findLineNumber(content, defaultExportMatch.index!)
      : 1;

    routes.push({
      method: 'ALL',
      path: urlPath,
      file: filePath,
      line,
      handler: 'default',
      discovery: 'filesystem',
    });
  }

  return routes;
}

/**
 * Scan a Next.js project for both App Router and Pages Router API routes.
 */
export function scanNextJsRoutes(projectRoot: string): Route[] {
  const appRoutes = scanAppRouter(projectRoot);
  const pagesRoutes = scanPagesRouter(projectRoot);
  return [...appRoutes, ...pagesRoutes];
}
