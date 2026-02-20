import { createRequire } from 'node:module';
import type { ChangeKind } from '../adapters/interface.js';

const require = createRequire(import.meta.url);
const Parser = require('tree-sitter');
const TypeScript = require('tree-sitter-typescript');

type SyntaxNode = {
  type: string;
  text: string;
  childCount: number;
  child(index: number): SyntaxNode;
  parent: SyntaxNode | null;
  startPosition: { row: number; column: number };
  endPosition: { row: number; column: number };
};

type Tree = {
  rootNode: SyntaxNode;
};

/** Node types that indicate import-related changes. */
const IMPORT_TYPES = new Set(['import_statement', 'import_declaration']);

/** Node types that indicate export-related changes. */
const EXPORT_TYPES = new Set(['export_statement', 'export_declaration']);

/** Node types that indicate call-expression changes. */
const CALL_TYPES = new Set(['call_expression']);

/**
 * Structural differ that uses tree-sitter to classify the kind of change
 * between two versions of a source file.
 */
export class StructuralDiffer {
  private parser: InstanceType<typeof Parser>;

  constructor(language: 'typescript' | 'tsx') {
    this.parser = new Parser();
    const grammar = language === 'tsx' ? TypeScript.tsx : TypeScript.typescript;
    this.parser.setLanguage(grammar);
  }

  /**
   * Classify the change between two file contents.
   *
   * Parses both contents with tree-sitter, then recursively compares the ASTs
   * to find structural differences. Walks ancestor chains of differing nodes
   * to determine which category of change occurred.
   */
  classify(oldContent: string, newContent: string): ChangeKind {
    const oldTree: Tree = this.parser.parse(oldContent);
    const newTree: Tree = this.parser.parse(newContent);

    // Collect all differing nodes from the new tree
    const changedNodes: SyntaxNode[] = [];
    this.collectDifferences(oldTree.rootNode, newTree.rootNode, changedNodes);

    if (changedNodes.length === 0) {
      return 'none';
    }

    // Classify by walking ancestor chains of changed nodes
    let hasImport = false;
    let hasExport = false;
    let hasCall = false;

    for (const node of changedNodes) {
      const significantTypes = this.getSignificantAncestorTypes(node);
      if (significantTypes.import) hasImport = true;
      if (significantTypes.export) hasExport = true;
      if (significantTypes.call) hasCall = true;
    }

    // Priority: imports > exports > calls > body_only
    if (hasImport) return 'imports_changed';
    if (hasExport) return 'exports_changed';
    if (hasCall) return 'calls_changed';
    return 'body_only';
  }

  /**
   * Recursively compare two AST nodes and collect leaf-level differences
   * from the new tree into the changedNodes array.
   */
  private collectDifferences(
    oldNode: SyntaxNode | null,
    newNode: SyntaxNode | null,
    changedNodes: SyntaxNode[],
  ): void {
    // If the new node exists but old doesn't, the whole subtree is new
    if (oldNode === null && newNode !== null) {
      changedNodes.push(newNode);
      return;
    }

    // If old exists but new doesn't, something was removed — record nothing
    // from new tree (we classify based on what's in the new tree's context)
    if (newNode === null) {
      return;
    }

    // Both nodes exist — compare them
    if (oldNode!.type !== newNode.type || oldNode!.childCount !== newNode.childCount) {
      // Structural difference: the subtree rooted at newNode is changed
      changedNodes.push(newNode);
      return;
    }

    // If both are leaf nodes, compare their text
    if (oldNode!.childCount === 0 && newNode.childCount === 0) {
      if (oldNode!.text !== newNode.text) {
        changedNodes.push(newNode);
      }
      return;
    }

    // Recurse into children
    for (let i = 0; i < newNode.childCount; i++) {
      this.collectDifferences(oldNode!.child(i), newNode.child(i), changedNodes);
    }
  }

  /**
   * Walk the ancestor chain of a node to find significant node types
   * (import, export, call).
   */
  private getSignificantAncestorTypes(node: SyntaxNode): {
    import: boolean;
    export: boolean;
    call: boolean;
  } {
    const result = { import: false, export: false, call: false };
    let current: SyntaxNode | null = node;

    while (current !== null) {
      if (IMPORT_TYPES.has(current.type)) result.import = true;
      if (EXPORT_TYPES.has(current.type)) result.export = true;
      if (CALL_TYPES.has(current.type)) result.call = true;
      current = current.parent;
    }

    // Also check descendant nodes for the case where the changed node
    // is a parent containing call expressions, etc.
    this.checkDescendants(node, result);

    return result;
  }

  /**
   * Check descendants of a changed node for significant types.
   * This handles cases where a structural change introduces a subtree
   * containing call expressions, imports, etc.
   */
  private checkDescendants(
    node: SyntaxNode,
    result: { import: boolean; export: boolean; call: boolean },
  ): void {
    if (IMPORT_TYPES.has(node.type)) result.import = true;
    if (EXPORT_TYPES.has(node.type)) result.export = true;
    if (CALL_TYPES.has(node.type)) result.call = true;

    for (let i = 0; i < node.childCount; i++) {
      this.checkDescendants(node.child(i), result);
    }
  }
}
