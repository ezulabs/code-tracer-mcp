import { ResolverFactory } from 'oxc-resolver';
import fs from 'fs';
import path from 'path';

export interface ResolveResult {
  path: string | null;
  isExternal: boolean;
}

/**
 * Convert tsconfig path patterns (e.g. "@/*") into prefix strings for matching.
 * A pattern like "@/*" becomes the prefix "@/".
 * A pattern without a wildcard (e.g. "exact-alias") is stored as-is with an
 * empty-string suffix so it matches only exact specifiers.
 */
function extractPathPrefixes(paths: Record<string, string[]>): string[] {
  const prefixes: string[] = [];
  for (const pattern of Object.keys(paths)) {
    const starIdx = pattern.indexOf('*');
    if (starIdx !== -1) {
      prefixes.push(pattern.slice(0, starIdx));
    } else {
      prefixes.push(pattern);
    }
  }
  return prefixes;
}

export class TypeScriptResolver {
  private resolver: ResolverFactory;
  private pathPrefixes: string[];

  constructor(projectRoot: string) {
    const tsconfigPath = path.join(projectRoot, 'tsconfig.json');

    this.resolver = new ResolverFactory({
      tsconfig: {
        configFile: tsconfigPath,
        references: 'auto',
      },
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
      conditionNames: ['import', 'module', 'default'],
      mainFields: ['module', 'main'],
    });

    // Read tsconfig paths to distinguish path aliases from truly external specifiers
    this.pathPrefixes = [];
    try {
      const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, 'utf-8'));
      const paths = tsconfig?.compilerOptions?.paths;
      if (paths && typeof paths === 'object') {
        this.pathPrefixes = extractPathPrefixes(paths);
      }
    } catch {
      // No tsconfig or no paths — all bare specifiers treated as external
    }
  }

  /**
   * Check whether a bare specifier matches one of the tsconfig path patterns.
   */
  private isPathAlias(specifier: string): boolean {
    return this.pathPrefixes.some((prefix) => specifier.startsWith(prefix));
  }

  resolve(specifier: string, fromFile: string): ResolveResult {
    const directory = path.dirname(fromFile);
    const isBare = !specifier.startsWith('.') && !specifier.startsWith('/');

    if (isBare) {
      const isAlias = this.isPathAlias(specifier);

      try {
        const result = this.resolver.sync(directory, specifier);
        if (result.path) {
          return { path: result.path, isExternal: !isAlias };
        }
      } catch {
        // Resolution failed
      }

      // If it's a path alias that failed to resolve, still not external
      if (isAlias) {
        return { path: null, isExternal: false };
      }
      return { path: null, isExternal: true };
    }

    // Relative or absolute specifier
    try {
      const result = this.resolver.sync(directory, specifier);
      if (result.path) {
        return { path: result.path, isExternal: false };
      }
    } catch {
      // Resolution failed
    }

    return { path: null, isExternal: false };
  }
}
