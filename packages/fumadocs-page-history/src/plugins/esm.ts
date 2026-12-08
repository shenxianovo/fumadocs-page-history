import { parse } from '@fumari/oxc-wasm';
import type { BindingPattern, BindingRestElement, Program, Statement } from '@oxc-project/types';

/** Parse code into ESTree like Fumadocs does, `undefined` on a syntax error. */
export function parseModule(code: string): Program | undefined {
  try {
    return parse(code, 'tsx');
  } catch {
    return undefined;
  }
}

function declare(statement: Statement | null | undefined, out: Set<string>) {
  if (!statement) return;
  if (statement.type === 'VariableDeclaration') {
    for (const { id } of statement.declarations) bindings(id, out);
  } else if (
    (statement.type === 'FunctionDeclaration' || statement.type === 'ClassDeclaration') &&
    statement.id
  )
    out.add(statement.id.name);
}

/** The names a binding pattern declares, like `{ a, b: [c] }`. */
function bindings(node: BindingPattern | BindingRestElement | null, out: Set<string>) {
  switch (node?.type) {
    case 'Identifier':
      out.add(node.name);
      break;
    case 'ObjectPattern':
      for (const property of node.properties)
        bindings(property.type === 'RestElement' ? property.argument : property.value, out);
      break;
    case 'ArrayPattern':
      for (const element of node.elements) bindings(element, out);
      break;
    case 'RestElement':
      bindings(node.argument, out);
      break;
    case 'AssignmentPattern':
      bindings(node.left, out);
      break;
  }
}

/** An `mdxjsEsm` node: unified has its ESTree, Sätteri only its code. */
export interface EsmNode {
  value?: string;
  data?: { estree?: unknown } | null;
}

/**
 * The names declared by the ESM of a document: imports and top-level declarations, like the
 * `locals` of `@fumadocs/astro`, whose island renders those components with Astro.
 */
export function esmBindings(nodes: Iterable<EsmNode>): Set<string> {
  const out = new Set<string>();
  for (const node of nodes) {
    const code = node.value ?? '';
    const program =
      (node.data?.estree as Program | undefined) ?? (code.trim() ? parseModule(code) : undefined);
    if (!program) {
      // Unparsable code: treat every identifier in it as taken, which never hides a binding.
      for (const [name] of code.matchAll(/[A-Za-z_$][\w$]*/g)) out.add(name);
      continue;
    }
    for (const statement of program.body) {
      if (statement.type === 'ImportDeclaration')
        for (const specifier of statement.specifiers) out.add(specifier.local.name);
      else if (
        statement.type === 'ExportNamedDeclaration' ||
        statement.type === 'ExportDefaultDeclaration'
      )
        declare(statement.declaration as Statement | null, out);
      else declare(statement, out);
    }
  }
  return out;
}

/** The `mdxjsEsm` nodes at the root of a document, where ESM always is. */
export function rootEsm(tree: { children: readonly { type: string }[] }): EsmNode[] {
  return tree.children.filter((node) => node.type === 'mdxjsEsm') as EsmNode[];
}
