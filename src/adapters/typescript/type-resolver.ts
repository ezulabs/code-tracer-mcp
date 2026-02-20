import { Project, Node, type Identifier } from 'ts-morph';
import path from 'path';
import type { Definition } from '../interface.js';
import type { GraphStore } from '../../graph/store.js';

/**
 * Classify a ts-morph Node into a human-readable kind string.
 */
function classifyNode(node: Node): string {
  if (Node.isFunctionDeclaration(node) || Node.isFunctionExpression(node) || Node.isArrowFunction(node)) return 'function';
  if (Node.isClassDeclaration(node)) return 'class';
  if (Node.isMethodDeclaration(node)) return 'method';
  if (Node.isInterfaceDeclaration(node)) return 'interface';
  if (Node.isTypeAliasDeclaration(node)) return 'type';
  if (Node.isVariableDeclaration(node)) return 'variable';
  return 'unknown';
}

/**
 * Safely extract the name from a ts-morph Node.
 * Falls back to the symbol name or the provided fallback text.
 */
function getNodeName(node: Node, fallback: string): string {
  // Many definition nodes have a getName() method (FunctionDeclaration, ClassDeclaration, etc.)
  // Use a type-safe duck-type check instead of Node.isNamedNode which doesn't exist in v27.
  const namedNode = node as Node & { getName?: () => string };
  if (typeof namedNode.getName === 'function') {
    const name = namedNode.getName();
    if (name) return name;
  }
  // Fallback: try the symbol
  const sym = node.getSymbol();
  if (sym) return sym.getName();
  return fallback;
}

/**
 * Background type precision resolver using ts-morph.
 *
 * The Code Tracer uses AST-first parsing (oxc-parser) for speed. But some edges
 * cannot be fully resolved by AST alone -- method dispatch through interfaces,
 * overloaded functions, etc. The TypeResolver runs in the background to upgrade
 * these edges with type precision.
 */
export class TypeResolver {
  private project: Project | null = null;
  private projectRoot: string;

  constructor(projectRoot: string) {
    this.projectRoot = projectRoot;
  }

  /**
   * Lazily initialize the ts-morph Project.
   * This is expensive (~1-2s) so we defer it until first use.
   */
  private ensureProject(): Project {
    if (!this.project) {
      this.project = new Project({
        tsConfigFilePath: path.join(this.projectRoot, 'tsconfig.json'),
        skipAddingFilesFromTsConfig: false,
      });
    }
    return this.project;
  }

  /**
   * Resolve a call expression at file:line:col to its target definition.
   * Returns null if resolution fails or the target cannot be determined.
   */
  async resolveCallTarget(file: string, line: number, col: number): Promise<Definition | null> {
    try {
      const project = this.ensureProject();
      const absPath = path.resolve(this.projectRoot, file);
      const sourceFile = project.getSourceFile(absPath);
      if (!sourceFile) return null;

      // Convert 1-based line:col to a character position
      const pos = sourceFile.compilerNode.getPositionOfLineAndCharacter(line - 1, col);
      const nodeAtPos = sourceFile.getDescendantAtPos(pos);
      if (!nodeAtPos) return null;

      // Navigate up to find a call expression
      let current: Node | undefined = nodeAtPos;
      while (current && !Node.isCallExpression(current)) {
        current = current.getParent();
      }

      if (current && Node.isCallExpression(current)) {
        // Get the callee of the call expression and find its identifier
        const callee = current.getExpression();
        const calleeText = callee.getText();
        let identifier: Identifier | undefined;

        if (Node.isIdentifier(callee)) {
          identifier = callee;
        } else if (Node.isPropertyAccessExpression(callee)) {
          // For `obj.method()`, the name is the identifier on the right
          identifier = callee.getNameNode();
        }

        if (!identifier) return null;

        let defs: Node[] = [];
        try {
          defs = identifier.getDefinitionNodes();
        } catch {
          // getDefinitionNodes can throw for some node types
        }
        if (defs.length === 0) return null;

        const def = defs[0];
        const defFile = def.getSourceFile().getFilePath();

        // Skip node_modules definitions
        if (defFile.includes('node_modules')) return null;

        const relFile = path.relative(this.projectRoot, defFile);

        return {
          file: relFile,
          line: def.getStartLineNumber(),
          col: 0,
          symbol: getNodeName(def, calleeText),
          kind: classifyNode(def),
        };
      }

      // Not in a call expression -- try to resolve the identifier directly
      if (Node.isIdentifier(nodeAtPos)) {
        let defs: Node[] = [];
        try {
          defs = nodeAtPos.getDefinitionNodes();
        } catch {
          // getDefinitionNodes can throw for some node types
        }
        if (defs.length > 0) {
          const def = defs[0];
          const defFile = def.getSourceFile().getFilePath();

          // Skip node_modules definitions
          if (defFile.includes('node_modules')) return null;

          const relFile = path.relative(this.projectRoot, defFile);
          return {
            file: relFile,
            line: def.getStartLineNumber(),
            col: 0,
            symbol: getNodeName(def, nodeAtPos.getText()),
            kind: classifyNode(def),
          };
        }
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Run a background precision pass over graph edges.
   * Finds edges with resolution='ast' and attempts to upgrade them to 'type'.
   */
  async startPrecisionPass(graph: GraphStore, files: string[]): Promise<{
    upgraded: number;
    failed: number;
    skipped: number;
  }> {
    let upgraded = 0;
    let failed = 0;
    let skipped = 0;

    // Collect edges that are candidates for upgrade
    const edgesToUpgrade: Array<{
      source: string;
      target: string;
      sourceFile: string;
      sourceLine: number;
      sourceCol: number;
    }> = [];

    graph.forEachEdge((_key, attrs, source, _target) => {
      if (attrs.resolution !== 'ast') {
        skipped++;
        return;
      }

      const sourceNode = graph.getNode(source);
      if (!sourceNode) {
        skipped++;
        return;
      }

      // Only attempt resolution for files in our scope
      if (!files.some(f => sourceNode.file === f || sourceNode.file.endsWith('/' + f))) {
        skipped++;
        return;
      }

      edgesToUpgrade.push({
        source,
        target: _target,
        sourceFile: sourceNode.file,
        sourceLine: sourceNode.line,
        sourceCol: sourceNode.col,
      });
    });

    for (const edge of edgesToUpgrade) {
      try {
        const resolved = await this.resolveCallTarget(
          edge.sourceFile,
          edge.sourceLine,
          edge.sourceCol,
        );
        if (resolved) {
          upgraded++;
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
    }

    return { upgraded, failed, skipped };
  }

  /**
   * Clean up ts-morph project resources.
   */
  dispose(): void {
    this.project = null;
  }
}
