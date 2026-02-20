import { parseSync } from 'oxc-parser';
import type { FileIndex } from '../interface.js';

/**
 * Builds a mapping from byte offset to { line, col } using the source text.
 * Lines are 1-based, columns are 0-based.
 */
function buildLineMap(source: string): (offset: number) => { line: number; col: number } {
  const lineStarts: number[] = [0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === '\n') {
      lineStarts.push(i + 1);
    }
  }

  return (offset: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return { line: lo + 1, col: offset - lineStarts[lo] };
  };
}

// Patterns for HTTP candidate detection
const HTTP_DIRECT_CALLEES = new Set(['fetch', 'axios', 'ky', 'got']);
const HTTP_METHODS = new Set(['get', 'post', 'put', 'delete', 'patch']);
const HTTP_OBJECT_PATTERNS = /(?:client|api|http|request)/i;

function isHttpCandidate(callee: string): boolean {
  if (HTTP_DIRECT_CALLEES.has(callee)) return true;

  const dotIdx = callee.lastIndexOf('.');
  if (dotIdx === -1) return false;

  const obj = callee.slice(0, dotIdx);
  const method = callee.slice(dotIdx + 1);

  if (HTTP_DIRECT_CALLEES.has(obj) && HTTP_METHODS.has(method)) return true;
  if (HTTP_METHODS.has(method) && HTTP_OBJECT_PATTERNS.test(obj)) return true;

  return false;
}

function getCalleeString(node: any): string | null {
  if (node.type === 'Identifier') {
    return node.name;
  }
  if (node.type === 'MemberExpression' && !node.computed) {
    const obj = getCalleeString(node.object);
    const prop = node.property?.name;
    if (obj && prop) return `${obj}.${prop}`;
  }
  return null;
}

function isPascalCase(name: string): boolean {
  return /^[A-Z]/.test(name);
}

function nodeContainsJsx(node: any): boolean {
  if (!node || typeof node !== 'object') return false;
  if (node.type === 'JSXElement' || node.type === 'JSXFragment') return true;

  for (const key of Object.keys(node)) {
    if (key === 'parent') continue;
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (item && typeof item === 'object') {
          if (nodeContainsJsx(item)) return true;
        }
      }
    } else if (child && typeof child === 'object') {
      if (nodeContainsJsx(child)) return true;
    }
  }

  return false;
}

export class TypeScriptParser {
  parse(filePath: string, content: string): FileIndex {
    const ext = filePath.slice(filePath.lastIndexOf('.'));
    let lang: 'ts' | 'tsx' | 'js' | 'jsx';
    switch (ext) {
      case '.tsx': lang = 'tsx'; break;
      case '.jsx': lang = 'jsx'; break;
      case '.js': lang = 'js'; break;
      default: lang = 'ts'; break;
    }

    const result = parseSync(filePath, content, {
      lang,
      sourceType: 'module',
    });

    const program = result.program;
    const loc = buildLineMap(content);

    const definitions: FileIndex['definitions'] = [];
    const calls: FileIndex['calls'] = [];
    const imports: FileIndex['imports'] = [];
    const jsxElements: FileIndex['jsxElements'] = [];

    // Collect function/arrow body AST nodes for single-pass component detection
    const functionBodies = new Map<string, any>();

    // Walk the AST
    const walk = (node: any, exported: boolean = false) => {
      if (!node || typeof node !== 'object') return;

      switch (node.type) {
        case 'ImportDeclaration': {
          const specifier = node.source?.value;
          if (specifier) {
            const names: string[] = [];
            for (const spec of (node.specifiers ?? [])) {
              if (spec.type === 'ImportSpecifier') {
                names.push(spec.local?.name ?? spec.imported?.name);
              } else if (spec.type === 'ImportDefaultSpecifier') {
                names.push(spec.local?.name ?? 'default');
              } else if (spec.type === 'ImportNamespaceSpecifier') {
                names.push(`* as ${spec.local?.name}`);
              }
            }
            imports.push({
              names,
              specifier,
              resolvedFile: null,
              isExternal: !specifier.startsWith('.') && !specifier.startsWith('/'),
            });
          }
          return;
        }

        case 'ExportNamedDeclaration': {
          if (node.declaration) {
            walk(node.declaration, true);
          }
          return;
        }

        case 'ExportDefaultDeclaration': {
          if (node.declaration) {
            walk(node.declaration, true);
          }
          return;
        }

        case 'FunctionDeclaration': {
          const name = node.id?.name;
          if (name) {
            const pos = loc(node.start);
            definitions.push({
              name,
              kind: 'function',
              line: pos.line,
              exported,
            });
            // Collect body for component detection later
            if (node.body) {
              functionBodies.set(name, node.body);
            }
          }
          walkChildren(node, false);
          return;
        }

        case 'ClassDeclaration': {
          const name = node.id?.name;
          if (name) {
            const pos = loc(node.start);
            definitions.push({
              name,
              kind: 'class',
              line: pos.line,
              exported,
            });
          }
          walkChildren(node, false);
          return;
        }

        case 'VariableDeclaration': {
          for (const declarator of (node.declarations ?? [])) {
            const name = declarator.id?.name;
            if (name) {
              const init = declarator.init;
              const isArrow = init?.type === 'ArrowFunctionExpression';
              const isFnExpr = init?.type === 'FunctionExpression';
              const kind = (isArrow || isFnExpr) ? 'function' : 'variable';
              const pos = loc(declarator.start);
              definitions.push({
                name,
                kind: kind as FileIndex['definitions'][0]['kind'],
                line: pos.line,
                exported,
              });
              // Collect body for component detection
              if (isArrow || isFnExpr) {
                functionBodies.set(name, init.body);
              }
            }
            if (declarator.init) {
              walk(declarator.init, false);
            }
          }
          return;
        }

        case 'TSInterfaceDeclaration': {
          const name = node.id?.name;
          if (name) {
            const pos = loc(node.start);
            definitions.push({
              name,
              kind: 'interface',
              line: pos.line,
              exported,
            });
          }
          return;
        }

        case 'TSTypeAliasDeclaration': {
          const name = node.id?.name;
          if (name) {
            const pos = loc(node.start);
            definitions.push({
              name,
              kind: 'type',
              line: pos.line,
              exported,
            });
          }
          return;
        }

        case 'TSEnumDeclaration': {
          const name = node.id?.name;
          if (name) {
            const pos = loc(node.start);
            definitions.push({
              name,
              kind: 'enum',
              line: pos.line,
              exported,
            });
          }
          return;
        }

        case 'CallExpression': {
          const callee = getCalleeString(node.callee);
          if (callee) {
            const pos = loc(node.start);
            calls.push({
              callee,
              line: pos.line,
              col: pos.col,
              isHttpCandidate: isHttpCandidate(callee),
            });
          }
          walkChildren(node, false);
          return;
        }

        case 'NewExpression': {
          const newCallee = getCalleeString(node.callee);
          if (newCallee) {
            const pos = loc(node.start);
            calls.push({
              callee: newCallee,
              line: pos.line,
              col: pos.col,
              isHttpCandidate: false,
            });
          }
          walkChildren(node, false);
          return;
        }

        case 'JSXOpeningElement': {
          const elemName = getJsxElementName(node.name);
          if (elemName && isPascalCase(elemName)) {
            const pos = loc(node.start);
            const props: string[] = [];
            for (const attr of (node.attributes ?? [])) {
              if (attr.type === 'JSXAttribute' && attr.name?.name) {
                props.push(attr.name.name);
              }
            }
            jsxElements.push({
              component: elemName,
              line: pos.line,
              props,
            });
          }
          return;
        }

        case 'JSXElement': {
          if (node.openingElement) walk(node.openingElement, false);
          for (const child of (node.children ?? [])) {
            walk(child, false);
          }
          return;
        }

        default: {
          walkChildren(node, false);
          return;
        }
      }
    };

    const walkChildren = (node: any, exported: boolean) => {
      for (const key of Object.keys(node)) {
        if (key === 'parent') continue;
        const child = node[key];
        if (Array.isArray(child)) {
          for (const item of child) {
            if (item && typeof item === 'object' && item.type) {
              walk(item, exported);
            }
          }
        } else if (child && typeof child === 'object' && child.type) {
          walk(child, exported);
        }
      }
    };

    // Walk top-level body
    for (const stmt of (program.body ?? [])) {
      walk(stmt, false);
    }

    // Promote PascalCase functions containing JSX to 'component' kind
    for (const def of definitions) {
      if (def.kind === 'function' && isPascalCase(def.name)) {
        const body = functionBodies.get(def.name);
        if (body && nodeContainsJsx(body)) {
          def.kind = 'component';
        }
      }
    }

    return {
      file: filePath,
      definitions,
      calls,
      imports,
      jsxElements,
    };
  }
}

function getJsxElementName(name: any): string | null {
  if (!name) return null;
  if (name.type === 'JSXIdentifier') return name.name;
  if (name.type === 'JSXMemberExpression') {
    const obj = getJsxElementName(name.object);
    const prop = name.property?.name;
    if (obj && prop) return `${obj}.${prop}`;
  }
  return null;
}
