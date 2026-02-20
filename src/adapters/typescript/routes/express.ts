import fs from 'fs';
import type { Route } from '../../interface.js';

/**
 * Regex pattern for matching Express/Hono/Fastify route definitions.
 *
 * Matches patterns like:
 *   app.get('/api/health', handler)
 *   router.post('/users', handler)
 *   hono.get('/users', handler)
 *   fastify.delete('/items/:id', handler)
 *   server.all('/proxy/*', handler)
 *   app.use('/middleware', handler)
 */
const ROUTE_PATTERN =
  /(app|router|server|hono|fastify)\.(get|post|put|delete|patch|all|use)\s*\(\s*['"`]([^'"`]+)['"`]/g;

/**
 * Regex pattern for matching chained route definitions.
 *
 * Matches patterns like:
 *   app.route('/path').get(handler).post(handler)
 *
 * This captures the base path from route() and then each chained method.
 */
const CHAINED_ROUTE_PATTERN =
  /(app|router|server|hono|fastify)\.route\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g;

const CHAINED_METHOD_PATTERN =
  /\.(get|post|put|delete|patch|all)\s*\(/g;

/**
 * Scan source files for Express/Hono/Fastify route definitions using regex pattern matching.
 *
 * @param projectRoot - The root directory of the project (used for relative file paths)
 * @param files - Absolute file paths to scan
 * @param inlineContent - Optional inline content for testing without creating fixture files
 * @returns Array of discovered Route objects
 */
export function scanCodeRoutes(
  projectRoot: string,
  files: string[],
  inlineContent?: Array<{ filePath: string; content: string }>
): Route[] {
  const routes: Route[] = [];

  // Process actual files from disk
  for (const filePath of files) {
    let content: string;
    try {
      content = fs.readFileSync(filePath, 'utf-8');
    } catch {
      // Skip files that cannot be read
      continue;
    }

    const relativePath = filePath.startsWith(projectRoot)
      ? filePath.slice(projectRoot.length).replace(/^\//, '')
      : filePath;

    const discovered = extractRoutes(content, relativePath);
    routes.push(...discovered);
  }

  // Process inline content (for testing)
  if (inlineContent) {
    for (const { filePath, content } of inlineContent) {
      const discovered = extractRoutes(content, filePath);
      routes.push(...discovered);
    }
  }

  return routes;
}

/**
 * Extract route definitions from file content using regex pattern matching.
 */
function extractRoutes(content: string, filePath: string): Route[] {
  const routes: Route[] = [];
  const lines = content.split('\n');

  // Match standard route patterns: app.get('/path', handler)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = i + 1;

    // Reset lastIndex for global regex
    ROUTE_PATTERN.lastIndex = 0;

    let match: RegExpExecArray | null;
    while ((match = ROUTE_PATTERN.exec(line)) !== null) {
      const method = match[2].toUpperCase();
      const path = match[3];

      routes.push({
        method,
        path,
        file: filePath,
        line: lineNumber,
        handler: null,
        discovery: 'code_pattern',
      });
    }
  }

  // Match chained route patterns: app.route('/path').get(handler).post(handler)
  // We need to scan the full content for the route() base path,
  // then find chained methods on the same or subsequent lines
  CHAINED_ROUTE_PATTERN.lastIndex = 0;
  let chainMatch: RegExpExecArray | null;

  while ((chainMatch = CHAINED_ROUTE_PATTERN.exec(content)) !== null) {
    const basePath = chainMatch[2];
    const chainStart = chainMatch.index + chainMatch[0].length;

    // Look at the rest of the content after the route() call for chained methods.
    // We scan ahead a reasonable amount (up to 500 chars) to capture the chain.
    const chainContent = content.slice(chainStart, chainStart + 500);

    CHAINED_METHOD_PATTERN.lastIndex = 0;
    let methodMatch: RegExpExecArray | null;

    while ((methodMatch = CHAINED_METHOD_PATTERN.exec(chainContent)) !== null) {
      const method = methodMatch[1].toUpperCase();

      // Calculate the line number for this chained method
      const textBeforeMethod = content.slice(0, chainStart + methodMatch.index);
      const methodLineNumber = textBeforeMethod.split('\n').length;

      routes.push({
        method,
        path: basePath,
        file: filePath,
        line: methodLineNumber,
        handler: null,
        discovery: 'code_pattern',
      });
    }
  }

  return routes;
}
