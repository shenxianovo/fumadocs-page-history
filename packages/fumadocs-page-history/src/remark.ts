import type { Root } from 'mdast';
import type { Plugin } from 'unified';
import { createFooter, createFrontmatterReader, type GitChangelogOptions } from './plugins/shared';
import type { ChangelogFrontmatter } from './index';
import { createWorkspaceWrapper } from './plugins/workspace';

export type { GitChangelogOptions } from './plugins/shared';

/** Append Git history to every Markdown/MDX document at compile time. */
export const remarkGitChangelog: Plugin<[GitChangelogOptions], Root> = function (options) {
  const footer = createFooter(options);
  const wrap = createWorkspaceWrapper(options);
  const readFrontmatter = createFrontmatterReader();
  return async (tree, file) => {
    // Fumadocs MDX moves frontmatter in code out of the document; other compilers keep it as ESM.
    const code = (file.data as { _frontmatterCode?: unknown })._frontmatterCode;
    const frontmatter = readFrontmatter(
      file.path,
      file.data.frontmatter as ChangelogFrontmatter | undefined,
      typeof code === 'string'
        ? { fumadocs: code }
        : {
            modules: tree.children.flatMap((node) =>
              node.type === 'mdxjsEsm' ? [node.value] : [],
            ),
          },
    );
    // The nodes themselves: plugins like remarkInclude track embedded sources by node identity.
    const children = await wrap(file.path, tree);
    if (children) tree.children = children;
    const headingHooks = (this?.data?.() as { headingHooks?: unknown[] } | undefined)?.headingHooks;
    const nodes = await footer(file.path, frontmatter, tree, {
      hasHeadingHooks: Array.isArray(headingHooks) && headingHooks.length > 0,
    });
    if (!nodes) return;
    for (const node of nodes) {
      if (node.type === 'mdxjsEsm') tree.children.unshift(node);
      else tree.children.push(node);
    }
  };
};
