import { fileURLToPath } from 'node:url';
import type { MdastPluginDefinition } from 'satteri';
import { createFooter, createFrontmatterReader, type GitChangelogOptions } from './plugins/shared';
import type { ChangelogFrontmatter } from './index';
import { createWorkspaceWrapper } from './plugins/workspace';

export type { GitChangelogOptions } from './plugins/shared';

/** Sätteri counterpart of remarkGitChangelog, with the same options. */
export function gitChangelog(options: GitChangelogOptions): MdastPluginDefinition {
  const footer = createFooter(options);
  const wrap = createWorkspaceWrapper(options);
  const readFrontmatter = createFrontmatterReader();
  return {
    name: 'git-changelog',
    // Positions locate workspace changes, and the authored frontmatter in code that
    // `@fumadocs/astro` removes from the ESM. Fumadocs' remarkStructure enables them by default.
    options: { position: true },
    async after(root, ctx) {
      const file = ctx.fileURL ? fileURLToPath(ctx.fileURL) : '';
      const data = ctx.data as {
        frontmatter?: ChangelogFrontmatter;
        astro?: { frontmatter?: ChangelogFrontmatter };
        headingHooks?: unknown[];
        _frontmatterCode?: string;
      };
      const astro = Boolean(data.astro);
      // Fumadocs MDX moves frontmatter in code into data. `@fumadocs/astro` removes it from the
      // ESM while compiling, so read the authored block from the source when it has a position.
      const code =
        typeof data._frontmatterCode === 'string'
          ? { fumadocs: data._frontmatterCode }
          : !ctx.source.includes('frontmatter')
            ? {}
            : {
                modules: root.children.flatMap((node) => {
                  if (node.type !== 'mdxjsEsm') return [];
                  const start = node.position?.start.offset;
                  const end = node.position?.end.offset;
                  return [
                    start !== undefined && end !== undefined
                      ? ctx.source.slice(start, end)
                      : node.value,
                  ];
                }),
              };
      const frontmatter = readFrontmatter(file, data.frontmatter ?? data.astro?.frontmatter, code);
      const hasHeadingHooks = Array.isArray(data.headingHooks) && data.headingHooks.length > 0;
      // Sätteri nodes are live handles: copy them before removing and reinserting them.
      const children = await wrap(file, root, { astro, materialize: true });
      if (children) {
        for (const child of [...root.children]) ctx.removeNode(child);
        for (const child of children) ctx.appendChild(root, child);
      }
      const nodes = await footer(file, frontmatter, root, { hasHeadingHooks, astro });
      if (!nodes) return;
      for (const node of nodes) {
        if (node.type === 'mdxjsEsm') ctx.prependChild(root, node);
        else ctx.appendChild(root, node);
      }
    },
  };
}
