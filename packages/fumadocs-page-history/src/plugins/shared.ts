import path from 'node:path';
import { valueToEstree } from 'estree-util-value-to-estree';
import type { Heading, Nodes, Root } from 'mdast';
import GithubSlugger from 'github-slugger';
import { toString } from 'mdast-util-to-string';
import type { MdxjsEsm, MdxJsxFlowElement } from 'mdast-util-mdx';
import { createHistoryReader, resolveAuthors, type HistoryOptions } from '../git';
import { shouldShowChangelog, shouldShowContributors, type ChangelogFrontmatter } from '../index';
import type { GitChangelogProps } from '../ui/changelog';
import { resolveContentPath, type ContentLocation } from '../paths';
import { headingLabel } from '../labels';
import { readCodeFrontmatter } from './frontmatter';
import { esmBindings, rootEsm } from './esm';

export interface FooterContext {
  /** Fumadocs >= 16.20 registers headingHooks via rehype-toc instead of parsing `[toc]`. */
  hasHeadingHooks?: boolean;
  /** Compile for `@fumadocs/astro`: omit ESM component imports and use plain text TOC labels. */
  astro?: boolean;
}

export interface GitChangelogOptions extends HistoryOptions {
  /** Inline HEAD-to-working-source changes in local development only. */
  workspaceChanges?: boolean | { endpoint?: string };
  /** Optional location mapping for documents copied outside their checkout. */
  content?: ContentLocation;
  /** Select documents by their absolute source path. Defaults to every document. */
  filter?: (filePath: string) => boolean;
  /**
   * Serializable UI defaults, shared by every injected footer. A function receives the absolute
   * source path, for per-page settings like the `locale` and `labels` of each language.
   */
  display?: DisplayOptions | ((filePath: string) => DisplayOptions | undefined);
}

export type DisplayOptions = Omit<GitChangelogProps, 'commits' | 'authors' | 'repository'>;

/**
 * Page controls from declarative frontmatter, overridden by literal values of frontmatter in
 * code (`export const frontmatter = {...}`), which is never run at compile time.
 */
export function createFrontmatterReader() {
  // The values reported per file: a dev server warns again once they change.
  const reported = new Map<string, string>();
  return (
    filePath: string,
    frontmatter: ChangelogFrontmatter = {},
    code: { fumadocs?: string; modules?: string[] } = {},
  ) => {
    const result =
      code.fumadocs !== undefined
        ? readCodeFrontmatter(code.fumadocs, 'fumadocs')
        : code.modules
            ?.map((block) => readCodeFrontmatter(block, 'module'))
            .find((item) => item !== undefined);
    const dynamic = [...(result?.dynamic ?? [])].sort();
    const key = dynamic.join(', ');
    if (!dynamic.length) reported.delete(filePath);
    else if (reported.get(filePath) !== key) {
      reported.set(filePath, key);
      const plural = dynamic.length > 1;
      console.warn(
        `[fumadocs-page-history] ${dynamic.map((name) => `\`${name}\``).join(', ')} in the frontmatter code of ${filePath} ${plural ? 'are' : 'is'} not a literal and ${plural ? 'are' : 'is'} ignored when compiling. Use literal values, or set ${plural ? 'them' : 'it'} in YAML frontmatter.`,
      );
    }
    if (!result) return frontmatter;
    const merged = { ...frontmatter, ...result.values };
    // Code objects override YAML per section, so expand a YAML boolean into both sections first.
    if (typeof result.values.gitChangelog === 'object') {
      const declared = frontmatter.gitChangelog;
      merged.gitChangelog = {
        ...(declared === false
          ? { disableChangelog: true, disableContributors: true }
          : typeof declared === 'object'
            ? declared
            : {}),
        ...result.values.gitChangelog,
      };
    }
    return merged;
  };
}

/**
 * Anchors the page already uses: heading slugs and explicit ids. Prose that merely
 * mentions "Git history" must not push the footer anchors to `git-history-1`.
 */
function collectIds(tree: Root): Set<string> {
  const ids = new Set<string>();
  // Mirror Fumadocs' per-page slugger, which suffixes repeated headings.
  const slugger = new GithubSlugger();
  function visit(node: Nodes) {
    const id = (node.data as { hProperties?: { id?: unknown } } | undefined)?.hProperties?.id;
    if (typeof id === 'string') ids.add(id);
    else if (node.type === 'heading') {
      // Headings not yet processed by remark-heading may carry a `[#custom-id]` suffix.
      const text = toString(node);
      ids.add(/\[#([^\]\s]+)\]\s*$/.exec(text)?.[1] ?? slugger.slug(text.trim()));
    }
    if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
      for (const attribute of node.attributes)
        if (
          attribute.type === 'mdxJsxAttribute' &&
          attribute.name === 'id' &&
          typeof attribute.value === 'string'
        )
          ids.add(attribute.value);
    } else if (node.type === 'html') {
      for (const [, value] of node.value.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) ids.add(value);
    }
    if ('children' in node) for (const child of node.children) visit(child as Nodes);
  }
  visit(tree);
  return ids;
}

/** A JSX attribute whose value is an expression of a serializable value. */
export function expressionAttribute(name: string, value: unknown) {
  return {
    type: 'mdxJsxAttribute' as const,
    name,
    value: {
      type: 'mdxJsxAttributeValueExpression' as const,
      value: JSON.stringify(value),
      data: {
        estree: {
          type: 'Program' as const,
          sourceType: 'module' as const,
          body: [{ type: 'ExpressionStatement' as const, expression: valueToEstree(value) }],
        },
      },
    },
  };
}

/** Build-time only: no Git options, author mappings, or Node imports enter the generated module. */
export function createFooter(options: GitChangelogOptions) {
  let reader: ReturnType<typeof createHistoryReader> | undefined;
  const reported = new Set<string>();
  return async function footer(
    filePath: string,
    frontmatter: ChangelogFrontmatter,
    tree: Root,
    context: FooterContext = {},
  ): Promise<(MdxjsEsm | Heading | MdxJsxFlowElement)[] | undefined> {
    if (!filePath) throw new Error('Git changelog requires a source file path.');
    const absolutePath = path.resolve(filePath);
    if (options.filter && !options.filter(absolutePath)) return;
    const display =
      (typeof options.display === 'function' ? options.display(absolutePath) : options.display) ??
      {};
    const showChangelog = shouldShowChangelog(frontmatter);
    const showContributors =
      shouldShowContributors(frontmatter) && display.showContributors !== false;
    if (!showChangelog && !showContributors) return;

    reader ??= createHistoryReader({
      ...options,
      repository: {
        ...options.repository,
        directory: options.repository.directory ?? path.dirname(absolutePath),
      },
    });
    const root = await reader.getRoot();
    const gitPath = await resolveContentPath(absolutePath, root, options.content);
    const commits = await reader.read(gitPath);
    const authors = resolveAuthors(frontmatter.authors ?? [], options.authorMappings);
    // New, untracked documents have no published history to show yet.
    if (commits.length === 0 && authors.length === 0) {
      if (process.env.NODE_ENV === 'development' && !reported.has(absolutePath)) {
        reported.add(absolutePath);
        console.info(
          `[fumadocs-page-history] No Git history for ${gitPath}; skipping the footer. New pages show history after their first commit. Restart the dev server after Git-only changes.`,
        );
      }
      return;
    }

    const { hasHeadingHooks = false, astro = false } = context;
    // Names the module declares: a page may import its own `GitChangelog`, which the
    // `@fumadocs/astro` island renders with Astro instead of the MDX components.
    const locals = esmBindings(rootEsm(tree));
    const component = showChangelog ? 'GitChangelog' : 'GitContributors';
    let localName = '_FumadocsGitChangelog';
    while (locals.has(localName) || locals.has(`${localName}Label`)) localName += '_';
    const labelName = `${localName}Label`;
    const elementName = astro
      ? locals.has(component) && !locals.has('FumadocsPageHistory')
        ? `FumadocsPageHistory.${component}`
        : component
      : localName;
    const takenIds = collectIds(tree);
    const uniqueId = (base: string) => {
      let id = base;
      while (takenIds.has(id)) id += '-1';
      return id;
    };
    const historyId = display.id ?? uniqueId('git-history');
    const contributorsId =
      (showChangelog ? display.contributorsId : display.id) ?? uniqueId('git-contributors');
    // A data TOC (`@fumadocs/astro`) freezes its titles as text at compile time, so the page
    // headings render the same resolved text instead of the runtime translations.
    const labels = astro
      ? {
          contributors: headingLabel('contributors', display.locale, display.labels),
          history: headingLabel('history', display.locale, display.labels),
        }
      : display.labels;
    const headings: Heading[] = [];
    function addHeading(section: 'contributors' | 'history', id: string) {
      headings.push({
        type: 'heading',
        depth: 2,
        data: { hProperties: { id, ...(hasHeadingHooks ? { 'data-fd-toc': 'only' } : {}) } },
        children: [
          astro
            ? { type: 'text', value: labels![section]! }
            : {
                type: 'mdxJsxTextElement',
                name: labelName,
                attributes: [{ type: 'mdxJsxAttribute', name: 'section', value: section }],
                // Text, not an attribute: in TOC titles, Sätteri escapes string attributes twice,
                // and `@fumadocs/satteri` before 0.8 drops elements with expression attributes.
                children:
                  labels?.[section] !== undefined ? [{ type: 'text', value: labels[section] }] : [],
              },
          // Legacy Fumadocs (< 16.20) strips `[toc]` in rehype-toc instead of reading data-fd-toc.
          ...(hasHeadingHooks ? [] : [{ type: 'text' as const, value: '[toc]' }]),
        ],
      });
    }
    if (showContributors && !display.hideContributorsHeader)
      addHeading('contributors', contributorsId);
    if (showChangelog && !display.hideChangelogHeader) addHeading('history', historyId);
    const props = showChangelog
      ? {
          ...display,
          labels,
          commits,
          authors,
          repository: { url: options.repository.url },
          showContributors,
          id: historyId,
          contributorsId,
        }
      : {
          commits,
          authors,
          locale: display.locale,
          hideContributorsHeader: display.hideContributorsHeader,
          id: contributorsId,
          className: display.className,
          labels,
        };
    const moduleName = 'fumadocs-page-history/ui';
    const esm: MdxjsEsm | undefined = astro
      ? undefined
      : {
          type: 'mdxjsEsm',
          value: `import { ${component} as ${localName}, GitChangelogLabel as ${labelName} } from '${moduleName}';`,
          data: {
            estree: {
              type: 'Program',
              sourceType: 'module',
              body: [
                {
                  type: 'ImportDeclaration',
                  attributes: [],
                  source: { type: 'Literal', value: moduleName },
                  specifiers: [
                    {
                      type: 'ImportSpecifier',
                      imported: { type: 'Identifier', name: component },
                      local: { type: 'Identifier', name: localName },
                    },
                    {
                      type: 'ImportSpecifier',
                      imported: { type: 'Identifier', name: 'GitChangelogLabel' },
                      local: { type: 'Identifier', name: labelName },
                    },
                  ],
                },
              ],
            },
          },
        };
    return [
      ...(esm ? [esm] : []),
      ...headings,
      {
        type: 'mdxJsxFlowElement',
        name: elementName,
        attributes: Object.entries(props)
          .filter(([, value]) => value !== undefined)
          .map(([name, value]) => expressionAttribute(name, value)),
        children: [],
      },
    ];
  };
}
