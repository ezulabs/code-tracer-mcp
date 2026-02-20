import type { LanguageAdapter, FileIndex, ChangeKind, Route } from '../interface.js';
import { TypeScriptParser } from './parser.js';
import { TypeScriptResolver } from './resolver.js';
import { isHttpCallCandidate } from './http-patterns.js';
import { scanNextJsRoutes } from './routes/nextjs.js';
import { scanCodeRoutes } from './routes/express.js';
import fs from 'fs';
import path from 'path';

// AST node types that indicate import-related changes
const IMPORT_NODE_TYPES = new Set([
  'import_statement',
  'import_declaration',
  'ImportDeclaration',
]);

// AST node types that indicate export-related changes
const EXPORT_NODE_TYPES = new Set([
  'export_statement',
  'export_declaration',
  'ExportNamedDeclaration',
  'ExportDefaultDeclaration',
  'ExportAllDeclaration',
  'exports_changed',
]);

// AST node types that indicate call-related changes
const CALL_NODE_TYPES = new Set([
  'call_expression',
  'CallExpression',
]);

export class TypeScriptAdapter implements LanguageAdapter {
  readonly id = 'typescript';
  readonly extensions = ['.ts', '.tsx', '.js', '.jsx'];

  private parser: TypeScriptParser;
  private resolver: TypeScriptResolver;

  constructor(projectRoot: string) {
    this.parser = new TypeScriptParser();
    this.resolver = new TypeScriptResolver(projectRoot);
  }

  parseFile(filePath: string, content: string): FileIndex {
    const index = this.parser.parse(filePath, content);

    // Resolve imports using the resolver
    for (const imp of index.imports) {
      const result = this.resolver.resolve(imp.specifier, filePath);
      imp.resolvedFile = result.path;
      imp.isExternal = result.isExternal;
    }

    return index;
  }

  resolveImport(specifier: string, fromFile: string): string | null {
    const result = this.resolver.resolve(specifier, fromFile);
    return result.path;
  }

  treeSitterLanguage(): any {
    // Tree-sitter integration comes in Task 13
    return null;
  }

  classifyChange(changedNodeTypes: string[]): ChangeKind {
    if (changedNodeTypes.length === 0) return 'none';

    for (const nodeType of changedNodeTypes) {
      if (IMPORT_NODE_TYPES.has(nodeType)) return 'imports_changed';
    }

    for (const nodeType of changedNodeTypes) {
      if (EXPORT_NODE_TYPES.has(nodeType)) return 'exports_changed';
    }

    for (const nodeType of changedNodeTypes) {
      if (CALL_NODE_TYPES.has(nodeType)) return 'calls_changed';
    }

    return 'body_only';
  }

  discoverRoutes(projectRoot: string): Route[] {
    const routes: Route[] = [];

    // Scan Next.js routes (App Router + Pages Router)
    routes.push(...scanNextJsRoutes(projectRoot));

    // Scan Express/Hono/Fastify routes from server files
    const serverFiles = this.findServerFiles(projectRoot);
    routes.push(...scanCodeRoutes(projectRoot, serverFiles));

    return routes;
  }

  private findServerFiles(projectRoot: string): string[] {
    const files: string[] = [];
    const serverDir = path.join(projectRoot, 'server');
    try {
      const entries = fs.readdirSync(serverDir, { withFileTypes: true, recursive: true });
      for (const entry of entries) {
        if (entry.isFile() && this.extensions.some(ext => entry.name.endsWith(ext))) {
          files.push(path.join(entry.parentPath ?? serverDir, entry.name));
        }
      }
    } catch {
      // No server directory
    }
    return files;
  }

  isHttpCallCandidate(callee: string): boolean {
    return isHttpCallCandidate(callee);
  }
}
