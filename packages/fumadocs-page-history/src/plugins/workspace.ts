import path from 'node:path';
import { readFile } from 'node:fs/promises';
import type { Root, RootContent, List } from 'mdast';
import type { SourceRange } from '../index';
import type { MdxjsEsm, MdxJsxFlowElement } from 'mdast-util-mdx';
import { createHistoryReader } from '../git';
import { resolveContentPath } from '../paths';
import { sourceHash } from '../workspace/inline';
import { expressionAttribute as attr, type GitChangelogOptions } from './shared';
import { esmBindings, rootEsm } from './esm';
import { normalizeWorkspaceEndpoint } from '../endpoint';
import { paragraphText } from '../workspace/text';

export function createWorkspaceWrapper(options: GitChangelogOptions) {
  let reader: ReturnType<typeof createHistoryReader> | undefined;
  return async (
    file: string,
    tree: Root,
    {
      astro = false,
      materialize = false,
    }: {
      astro?: boolean;
      /** Copy the nodes first, for trees of live handles like Sätteri's. */
      materialize?: boolean;
    } = {},
  ): Promise<RootContent[] | undefined> => {
    if (!options.workspaceChanges || process.env.NODE_ENV !== 'development') return;
    const absolute = path.resolve(file);
    if (options.filter && !options.filter(absolute)) return;
    reader ??= createHistoryReader({
      ...options,
      repository: {
        ...options.repository,
        directory: options.repository.directory ?? path.dirname(absolute),
      },
    });
    const gitPath = await resolveContentPath(absolute, await reader.getRoot(), options.content);
    const source = await readFile(absolute, 'utf8');
    const components = [
      'GitPageChanges',
      'GitChangeBlock',
      'GitChangeText',
      'GitChangeList',
      'GitChangeTight',
    ] as const;
    // Names the module declares, see the footer: Astro islands render local components with Astro.
    const locals = esmBindings(rootEsm(tree));
    let localPrefix = '_FumadocsInlineChanges';
    const localNames = (prefix: string) => [
      prefix,
      ...components.slice(1).map((name) => prefix + name.slice('GitChange'.length)),
    ];
    while (localNames(localPrefix).some((name) => locals.has(name))) localPrefix += '_';
    const useNamespace =
      astro && components.some((name) => locals.has(name)) && !locals.has('FumadocsPageHistory');
    const names = components.map((name, i) => [
      name,
      astro ? `${useNamespace ? 'FumadocsPageHistory.' : ''}${name}` : localNames(localPrefix)[i],
    ]);
    const [provider, block, textComponent, listComponent, tightComponent] = names.map(
      ([, local]) => local,
    );
    const imports: RootContent[] = [];
    const ranges: SourceRange[] = [];
    const children: RootContent[] = [];
    const working = materialize ? (JSON.parse(JSON.stringify(tree)) as Root) : tree;
    function wrap(node: RootContent, list?: List, itemIndex = 0): RootContent {
      if (!node.position) return node;
      const index = ranges.length;
      const text = paragraphText(node);
      ranges.push({
        start: node.position.start.line,
        end: node.position.end.line,
        ...(node.type === 'list' ? { kind: 'list' as const } : {}),
        ...(list ? { kind: 'listItem' as const, listStart: list.position!.start.line } : {}),
        ...(text !== undefined ? { text } : {}),
      });
      if (node.type === 'list') {
        return {
          type: 'mdxJsxFlowElement',
          name: listComponent,
          attributes: [
            // Island mode spreads attributes into React props where a `key` field triggers a React 19 error.
            ...(astro ? [] : [attr('key', index)]),
            attr('index', index),
            attr('ordered', !!node.ordered),
            attr('start', node.start ?? 1),
            attr(
              'className',
              node.children.some((item) => typeof item.checked === 'boolean')
                ? 'contains-task-list'
                : '',
            ),
          ],
          children: node.children.map((item, i) => wrap(item, node, i)),
        } as MdxJsxFlowElement;
      }
      if (text !== undefined) {
        let offset = 0;
        function decorate(parent: { children: unknown[] }) {
          parent.children = parent.children.map((entry) => {
            const child = entry as { type: string; value?: string; children?: unknown[] };
            if (child.type === 'text' || child.type === 'inlineCode') {
              const value = child.value ?? '';
              const start = offset;
              offset += value.length;
              return {
                type: 'mdxJsxTextElement',
                name: textComponent,
                attributes: [
                  attr('index', index),
                  attr('start', start),
                  attr('value', value),
                  attr('code', child.type === 'inlineCode'),
                ],
                children: [],
              };
            }
            if (child.children) decorate(child as { children: unknown[] });
            return child;
          });
        }
        decorate(node as { children: unknown[] });
      }
      if (node.type === 'table') {
        for (const row of node.children)
          if (row.position) {
            row.data ??= {};
            row.data.hProperties = {
              ...row.data.hProperties,
              'data-git-row-start': row.position.start.line,
              'data-git-row-end': row.position.end.line,
            };
          }
      }
      let content: MdxJsxFlowElement['children'] = [node] as MdxJsxFlowElement['children'];
      if (node.type === 'listItem' && list) {
        const first = node.children[0];
        if (typeof node.checked === 'boolean' && first?.type === 'paragraph') {
          first.children.unshift(
            {
              type: 'mdxJsxTextElement',
              name: 'input',
              attributes: [
                attr('type', 'checkbox'),
                attr('disabled', true),
                attr('checked', node.checked),
              ],
              children: [],
            },
            { type: 'text', value: ' ' },
          );
        }
        const loose = list.spread || list.children.some((item) => item.spread);
        // A tight item renders its text without <p>. The paragraph itself stays, with its
        // position, so search records and processed Markdown read it like any other page.
        content = node.children.map((child) =>
          loose || child.type !== 'paragraph'
            ? child
            : ({
                type: 'mdxJsxFlowElement',
                name: tightComponent,
                attributes: [],
                children: [child],
              } as MdxJsxFlowElement),
        );
      }
      return {
        type: 'mdxJsxFlowElement',
        name: block,
        attributes: [
          ...(astro ? [] : [attr('key', index)]),
          attr('index', index),
          ...(node.type === 'table' ? [attr('table', true)] : []),
          ...(list
            ? [
                attr('listItem', true),
                ...(list.ordered ? [attr('value', (list.start ?? 1) + itemIndex)] : []),
                ...(node.type === 'listItem' && typeof node.checked === 'boolean'
                  ? [attr('className', 'task-list-item')]
                  : []),
              ]
            : []),
        ],
        children: content,
      } as MdxJsxFlowElement;
    }
    for (const node of working.children) {
      if (node.type === 'mdxjsEsm' || node.type === 'yaml' || node.type === 'toml')
        imports.push(node);
      else children.push(wrap(node));
    }
    const moduleName = 'fumadocs-page-history/ui';
    const esm: MdxjsEsm | undefined = astro
      ? undefined
      : {
          type: 'mdxjsEsm',
          value: `import { ${names.map(([name, local]) => `${name} as ${local}`).join(', ')} } from '${moduleName}';`,
          data: {
            estree: {
              type: 'Program',
              sourceType: 'module',
              body: [
                {
                  type: 'ImportDeclaration',
                  attributes: [],
                  source: { type: 'Literal', value: moduleName },
                  specifiers: names.map(([name, local]) => ({
                    type: 'ImportSpecifier',
                    imported: { type: 'Identifier', name },
                    local: { type: 'Identifier', name: local },
                  })),
                },
              ],
            },
          },
        };
    const endpoint = normalizeWorkspaceEndpoint(
      typeof options.workspaceChanges === 'object' ? options.workspaceChanges.endpoint : undefined,
    );
    return [
      ...imports,
      ...(esm ? [esm] : []),
      {
        type: 'mdxJsxFlowElement',
        name: provider,
        attributes: [
          attr('sourcePath', gitPath),
          attr('sourceHash', sourceHash(source)),
          attr('ranges', ranges),
          attr('endpoint', endpoint),
        ],
        children,
      } as MdxJsxFlowElement,
    ];
  };
}
