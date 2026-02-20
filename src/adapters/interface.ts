export interface FileIndex {
  file: string;
  definitions: Array<{
    name: string;
    kind: 'function' | 'class' | 'variable' | 'type' | 'interface' | 'enum' | 'component';
    line: number;
    exported: boolean;
  }>;
  calls: Array<{
    callee: string;
    line: number;
    col: number;
    isHttpCandidate: boolean;
  }>;
  imports: Array<{
    names: string[];
    specifier: string;
    resolvedFile: string | null;
    isExternal: boolean;
  }>;
  jsxElements: Array<{
    component: string;
    line: number;
    props: string[];
  }>;
}

export type ChangeKind = 'none' | 'body_only' | 'calls_changed' | 'exports_changed' | 'imports_changed';

export interface Route {
  method: string;
  path: string;
  file: string;
  line: number;
  handler: string | null;
  discovery: 'filesystem' | 'code_pattern' | 'lsp_trace';
}

export interface Definition {
  file: string;
  line: number;
  col: number;
  symbol: string;
  kind: string;
}

export interface LanguageAdapter {
  id: string;
  extensions: string[];
  parseFile(filePath: string, content: string): FileIndex;
  resolveImport(specifier: string, fromFile: string): string | null;
  treeSitterLanguage(): any; // tree-sitter Language type
  classifyChange(changedNodeTypes: string[]): ChangeKind;
  discoverRoutes(projectRoot: string): Route[];
  isHttpCallCandidate(callee: string): boolean;
}

export interface TypeAwareAdapter extends LanguageAdapter {
  startLSP(projectRoot: string): Promise<any>;
  resolveCallThroughType(file: string, line: number, col: number): Promise<Definition | null>;
}
