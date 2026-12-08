import type { Expression, Program, Statement } from '@oxc-project/types';
import type { ChangelogFrontmatter } from '../index';
import { parseModule } from './esm';

/** A value that only running the code could tell, like `props.x`, a variable, a call or JSX. */
const DYNAMIC = Symbol('dynamic');
type Value = string | number | boolean | null | typeof DYNAMIC | Value[] | { [key: string]: Value };

/** Objects with a spread or a computed key, which may set keys this reader cannot see. */
const open = new WeakSet<object>();

/** Remove parentheses and TypeScript wrappers (`as`, `satisfies`, `!`, `<T>x`). */
function unwrap(node: Expression): Expression {
  let current = node;
  while (
    current.type === 'ParenthesizedExpression' ||
    current.type === 'TSAsExpression' ||
    current.type === 'TSSatisfiesExpression' ||
    current.type === 'TSNonNullExpression' ||
    current.type === 'TSTypeAssertion'
  )
    current = current.expression;
  return current;
}

/** The value of a literal expression, without running code. */
function evaluate(input: Expression): Value {
  const node = unwrap(input);
  switch (node.type) {
    case 'Literal':
      // regular expressions and bigints aren't values of the page controls
      return 'regex' in node || 'bigint' in node ? DYNAMIC : (node.value as Value);
    case 'TemplateLiteral':
      return node.expressions.length === 0 ? (node.quasis[0].value.cooked ?? DYNAMIC) : DYNAMIC;
    case 'UnaryExpression': {
      const value = node.operator === '-' ? evaluate(node.argument) : DYNAMIC;
      return typeof value === 'number' ? -value : DYNAMIC;
    }
    case 'ArrayExpression': {
      const items: Value[] = [];
      for (const element of node.elements) {
        if (!element || element.type === 'SpreadElement') return DYNAMIC;
        const value = evaluate(element);
        if (value === DYNAMIC) return DYNAMIC;
        items.push(value);
      }
      return items;
    }
    case 'ObjectExpression': {
      const out: Record<string, Value> = Object.create(null);
      for (const property of node.properties) {
        if (property.type === 'SpreadElement' || property.computed) {
          // a spread or a computed key may set any key, including the ones before it
          for (const key of Object.keys(out)) out[key] = DYNAMIC;
          open.add(out);
          continue;
        }
        const { key } = property;
        const name =
          key.type === 'Identifier'
            ? key.name
            : key.type === 'Literal' && typeof key.value !== 'object'
              ? String(key.value)
              : undefined;
        if (name === undefined) continue;
        // getters, setters, methods and shorthand properties read code
        out[name] =
          property.kind === 'init' && !property.method && !property.shorthand
            ? evaluate(property.value as Expression)
            : DYNAMIC;
      }
      return out;
    }
    default:
      return DYNAMIC;
  }
}

/** The first declarator of a statement if it declares `frontmatter`, like Fumadocs. */
function frontmatterInit(statement: Statement | null | undefined): Expression | null | undefined {
  if (statement?.type !== 'VariableDeclaration') return;
  const [first] = statement.declarations;
  if (first?.id.type === 'Identifier' && first.id.name === 'frontmatter') return first.init;
}

/** `export const frontmatter = ...`, a top-level statement of an ESM block. */
function fromModule(program: Program) {
  for (const statement of program.body)
    if (statement.type === 'ExportNamedDeclaration') {
      const init = frontmatterInit(statement.declaration);
      if (init !== undefined) return init;
    }
}

/**
 * The frontmatter of Fumadocs MDX's `_frontmatterCode`, an object member wrapping a function:
 * `...((props = {}) => { const frontmatter = ...; return frontmatter; })()` or
 * `_frontmatterCode: (props = {}) => { ... }` for pages of dynamic paths.
 */
function fromFumadocsMembers(program: Program) {
  const [statement] = program.body;
  if (statement?.type !== 'ExpressionStatement') return;
  const object = unwrap(statement.expression);
  if (object.type !== 'ObjectExpression') return;
  for (const member of object.properties) {
    let fn: Expression | undefined;
    if (member.type === 'SpreadElement') {
      const call = unwrap(member.argument);
      if (call.type === 'CallExpression') fn = unwrap(call.callee as Expression);
    } else if (!member.computed) fn = unwrap(member.value as Expression);
    if (fn?.type !== 'ArrowFunctionExpression' && fn?.type !== 'FunctionExpression') continue;
    const body = fn.body;
    if (body?.type !== 'BlockStatement') continue;
    for (const item of body.body) {
      const init = frontmatterInit(item);
      if (init !== undefined) return init;
    }
  }
}

export interface CodeFrontmatter {
  /** The page controls that the code sets to literals, partially for `gitChangelog`. */
  values: ChangelogFrontmatter;
  /** What the code sets that only running it could tell, like `gitChangelog.disableChangelog`. */
  dynamic: string[];
}

const keys = ['gitChangelog', 'authors'] as const;

/**
 * The page controls of frontmatter in code, read statically from its object literal.
 * `undefined` without a frontmatter declaration.
 *
 * @param kind - `module` for an ESM block of the page, `fumadocs` for `_frontmatterCode` of
 *   Fumadocs MDX
 */
export function readCodeFrontmatter(
  code: string,
  kind: 'module' | 'fumadocs',
): CodeFrontmatter | undefined {
  if (!code.includes('frontmatter')) return;
  const named = keys.filter((key) => code.includes(key));
  const program = parseModule(kind === 'module' ? code : `({${code}\n})`);
  if (!program) return kind === 'fumadocs' ? { values: {}, dynamic: [...named] } : undefined;
  const init = kind === 'module' ? fromModule(program) : fromFumadocsMembers(program);
  if (init === undefined) return;
  const object = init && evaluate(init);
  if (!object || typeof object !== 'object' || Array.isArray(object))
    // like `createFrontmatter(props)` or `{ ... }.actual`
    return { values: {}, dynamic: [...named] };

  const result: CodeFrontmatter = { values: {}, dynamic: [] };
  const unseen = (key: (typeof keys)[number]) =>
    !(key in object) && open.has(object) && named.includes(key);
  const { gitChangelog, authors } = object;
  if (gitChangelog === DYNAMIC) result.dynamic.push('gitChangelog');
  else if (typeof gitChangelog === 'boolean') result.values.gitChangelog = gitChangelog;
  else if (gitChangelog && typeof gitChangelog === 'object' && !Array.isArray(gitChangelog)) {
    const options: { disableChangelog?: boolean; disableContributors?: boolean } = {};
    for (const key of ['disableChangelog', 'disableContributors'] as const) {
      const value = gitChangelog[key];
      if (value === DYNAMIC) result.dynamic.push(`gitChangelog.${key}`);
      else if (typeof value === 'boolean') options[key] = value;
      else if (value === undefined && open.has(gitChangelog))
        result.dynamic.push(`gitChangelog.${key}`);
    }
    if (Object.keys(options).length) result.values.gitChangelog = options;
  } else if (unseen('gitChangelog')) result.dynamic.push('gitChangelog');

  if (authors === DYNAMIC) result.dynamic.push('authors');
  else if (Array.isArray(authors))
    result.values.authors = authors.filter((name): name is string => typeof name === 'string');
  else if (unseen('authors')) result.dynamic.push('authors');
  return result;
}
