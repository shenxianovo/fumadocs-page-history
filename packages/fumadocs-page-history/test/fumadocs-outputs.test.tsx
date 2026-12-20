import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compile } from '@mdx-js/mdx';
import { VFile } from 'vfile';
import { createFrontmatterReader } from '../src/plugins/shared';
import { remarkInclude } from 'fumadocs-core/mdx-plugins/remark-include';
import { remarkShow } from 'fumadocs-core/mdx-plugins/remark-show';
import { remarkHeading } from 'fumadocs-core/mdx-plugins/remark-heading';
import { remarkStructure } from 'fumadocs-core/mdx-plugins/remark-structure';
import { remarkLLMs } from 'fumadocs-core/mdx-plugins/remark-llms';
import { rehypeToc } from 'fumadocs-core/mdx-plugins/rehype-toc';
import { jsxComponents, renderToMarkdown } from 'fumadocs-core/server';
import { compileMdx } from '@fumadocs/satteri/compile';
import { applySatteriPreset } from '@fumadocs/satteri/preset';
import { remarkLlms } from '@fumadocs/satteri/remark-llms';
import remarkGfm from 'remark-gfm';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ElementType, ReactNode } from 'react';
import type { MdastPluginDefinition } from 'satteri';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { remarkGitChangelog, type GitChangelogOptions } from '../src/remark';
import { gitChangelog } from '../src/satteri';

// Pipelines in the order of Fumadocs 16.20 (Fumadocs MDX and @fumadocs/satteri): remarkShow
// first, user plugins before remarkStructure, processed Markdown last.
const cwd = mkdtempSync(path.join(tmpdir(), 'history-outputs-'));
const git = (...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Writer',
      '-c',
      'user.email=w@example.test',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, stdio: 'pipe' },
  );
git('init');
const documents = {
  'list.mdx': `# Title

- Read [guide](/x) and **bold** \`code\` ![image](/i.png) <b>jsx</b> end
- multi
  line
- [ ] task
- Parent
  - Nested
1. one
2. two

- loose

- items
`,
  'search.mdx': `# Search

- Edition {props.edition}
- A {/* note */} B
- Sample <Card title="Kit">label</Card>
- First line
      more indent
`,
  'include.mdx': '# Host\n\n<include>./embedded.mdx</include>\n',
  'embedded.mdx': '## Embedded heading\n\nAn included [guide](/guide).\n',
  'show.mdx': `# Guide

Shared intro.

<show when={props.framework === 'next'}>
## Next setup

Only for Next.js.
</show>

- tight item
`,
  'plain.mdx': `# Guide

Shared intro.

- tight item
`,
  'manual.mdx': `# Manual

Before.

<GitChangelog commits={[{ sha: '${'b'.repeat(40)}', shortSha: 'bbbbbbb', date: '2026-01-02T00:00:00Z', authoredAt: '2026-01-02T00:00:00Z', committedAt: '2026-01-02T00:00:00Z', message: 'Manual entry', description: '', authors: [{ name: 'Alex' }], url: 'https://example.com/b' }]} />
`,
};
for (const [name, content] of Object.entries(documents))
  writeFileSync(path.join(cwd, name), content);
// A 1×1 PNG, so Sätteri's remarkImage replaces the image like in a real site.
writeFileSync(
  path.join(cwd, 'i.png'),
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==',
    'base64',
  ),
);
git('add', '.');
git('commit', '-m', 'Add pages');
afterAll(() => rmSync(cwd, { recursive: true, force: true }));

const settings: GitChangelogOptions = {
  repository: { directory: cwd, url: 'https://github.com/example/docs' },
};

interface Outputs {
  code: string;
  structuredData: unknown;
  module: {
    default: ElementType;
    toc: unknown;
    structuredData: unknown;
    _markdown: string | ElementType;
  };
}

const specifiers = [
  'react/jsx-runtime',
  'fumadocs-core/server',
  'fumadocs-core/mdx-plugins/remark-heading.runtime',
];

type Compiler = 'remark' | 'satteri' | 'astro';
async function compilePage(
  compiler: Compiler,
  name: keyof typeof documents,
  {
    runtime = false,
    workspaceChanges = false,
    headingsOnly = false,
    display = undefined as GitChangelogOptions['display'],
  } = {},
): Promise<Outputs> {
  const filePath = path.join(cwd, name);
  const source = documents[name];
  const options = { ...settings, workspaceChanges, display };
  const structureOptions = headingsOnly ? { types: ['heading' as const] } : {};
  let code: string;
  let structuredData: unknown;
  if (compiler === 'remark') {
    const file = new VFile({
      value: source,
      path: filePath,
      data: { frontmatter: {}, unstable_runtimeOutputs: runtime },
    });
    code = String(
      await compile(file, {
        outputFormat: 'program',
        remarkPlugins: [
          remarkShow,
          remarkInclude,
          remarkGfm,
          remarkHeading,
          [remarkGitChangelog, options],
          [remarkStructure, { exportAs: 'structuredData', ...structureOptions }],
          () => (tree, vfile) => remarkLLMs()(tree, vfile, () => undefined),
        ],
        rehypePlugins: [rehypeToc],
      }),
    );
    structuredData = file.data.structuredData;
  } else {
    const result = await compileMdx({
      source,
      filePath,
      format: 'mdx',
      frontmatter: compiler === 'astro' ? undefined : {},
      environment: 'bundler',
      options: await applySatteriPreset({
        mdastPlugins: (plugins) => [
          ...plugins.slice(0, -1),
          gitChangelog(options),
          plugins.at(-1)!,
          remarkLlms(),
        ],
        remarkStructureOptions: structureOptions,
        rehypeCodeOptions: false,
        remarkImageOptions: { publicDir: cwd, useImport: false },
        data: {
          unstable_runtimeOutputs: runtime,
          ...(compiler === 'astro' ? { astro: { frontmatter: {} } } : {}),
        },
      })('bundler'),
    });
    code = result.code;
    structuredData = result.data.structuredData;
  }
  let executable = code.replaceAll(
    'fumadocs-page-history/ui',
    import.meta.resolve('../dist/ui/index.js'),
  );
  for (const specifier of specifiers)
    executable = executable.replaceAll(`"${specifier}"`, `"${import.meta.resolve(specifier)}"`);
  const module = (await import(
    `data:text/javascript,${encodeURIComponent(executable)}`
  )) as Outputs['module'];
  return { code, structuredData, module };
}

describe.each(['remark', 'satteri'] as const)('%s with Fumadocs 16.20 outputs', (compiler) => {
  const build = (name: keyof typeof documents, options?: Parameters<typeof compilePage>[2]) =>
    compilePage(compiler, name, options);
  it.each([false, true])(
    'keeps tight list items in search records with workspace changes (runtime outputs: %s)',
    async (runtime) => {
      vi.stubEnv('NODE_ENV', 'development');
      try {
        const plain = await build('list.mdx', { runtime });
        const workspace = await build('list.mdx', { runtime, workspaceChanges: true });
        expect(workspace.code).toContain('GitPageChanges');
        const contents = (workspace.structuredData as { contents: { content: string }[] }).contents;
        expect(contents.map((item) => item.content)).toEqual([
          'Read guide and **bold** `code`  jsx end',
          'multi\nline',
          'task',
          'Parent',
          'Nested',
          'one',
          'two',
          'loose',
          'items',
        ]);
        expect(workspace.structuredData).toEqual(plain.structuredData);
        // The rendered tight items still have no paragraph wrapper.
        const html = renderToStaticMarkup(<workspace.module.default />);
        expect(html).toContain('multi');
        expect(html).not.toMatch(/<li[^>]*><p>(?:multi|one|task)/);
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it('keeps <show> branches, their TOC, search records and processed Markdown per page props', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    try {
      const { module, code } = await build('show.mdx', { runtime: true, workspaceChanges: true });
      expect(code).toContain('GitPageChanges');
      const toc = module.toc as (props: object) => { url: string }[];
      const records = module.structuredData as (props: object) => { content: unknown }[];
      const Markdown = module._markdown as ElementType;
      for (const framework of ['next', 'astro']) {
        const shown = framework === 'next';
        const props = { framework };
        const urls = toc(props).map((item) => item.url);
        expect(urls.includes('#next-setup')).toBe(shown);
        expect(urls.slice(-2)).toEqual(['#git-contributors', '#git-history']);
        const text = records(props).map((record) => String(record.content));
        expect(text.includes('Only for Next.js.')).toBe(shown);
        expect(text).toContain('tight item');
        const markdown = await renderToMarkdown(<Markdown {...props} />);
        expect(markdown.includes('Only for Next.js.')).toBe(shown);
        const html = renderToStaticMarkup(<module.default {...props} />);
        expect(html.includes('Only for Next.js.')).toBe(shown);
        expect(html).toContain('Shared intro.');
        expect(html).toContain('data-git-changelog');
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ['static', false, false],
    ['function', true, false],
    ['function with workspace changes', true, true],
  ])(
    'keeps the footer and workspace markup out of processed Markdown (%s)',
    async (_, runtime, workspaceChanges) => {
      vi.stubEnv('NODE_ENV', workspaceChanges ? 'development' : 'production');
      try {
        const { module, code, structuredData } = await build('plain.mdx', {
          runtime,
          workspaceChanges,
          display: { labels: { contributors: 'Fixed people', history: 'Fixed log' } },
        });
        expect(code).toContain('fumadocs-page-history/ui');
        expect(JSON.stringify(structuredData)).not.toContain('Fixed');
        const markdown =
          typeof module._markdown === 'string'
            ? module._markdown
            : await renderToMarkdown(<module._markdown />);
        expect(markdown).toContain('Shared intro.');
        expect(markdown).toContain('- tight item');
        for (const leak of [
          'GitChangelog',
          'GitPageChanges',
          'Git',
          '[toc]',
          'sourceHash',
          'Writer',
          'Fixed',
        ])
          expect(markdown).not.toContain(leak);
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it('renders a hand-written <GitChangelog /> as Markdown without calling hooks', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { module } = await build('manual.mdx', { runtime: true });
      const ui = await import('../dist/ui/index.js');
      const Markdown = module._markdown as ElementType;
      const markdown = await renderToMarkdown(<Markdown components={ui.gitChangelogComponents} />);
      expect(markdown).toContain('Before.');
      expect(markdown).toContain('## Contributors\n\n- Alex');
      expect(markdown).toContain(
        '## Page history\n\n- [`bbbbbbb`](https://example.com/b) Manual entry (2026-01-02)',
      );
      expect(markdown).not.toContain('commits={');
      // Like `renderStructuredData()` of Fumadocs: records render for the search target.
      const records = (module.structuredData as (props: object) => { content: ReactNode }[])({
        components: jsxComponents(
          ui.gitChangelogComponents as unknown as Record<string, ElementType>,
        ),
      });
      const search = await Promise.all(
        records.map((record) => renderToMarkdown(record.content, { target: 'search' })),
      );
      expect(search.join('\n')).toContain('Before.');
      expect(search.join('\n')).not.toContain('Manual entry');
      expect(search.join('\n')).not.toContain('GitChangelog');
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });
});

describe.each(['remark', 'satteri', 'astro'] as const)(
  '%s tight list search records',
  (compiler) => {
    it.each([false, true])(
      'matches the original static and runtime records (headings only: %s)',
      async (headingsOnly) => {
        vi.stubEnv('NODE_ENV', 'development');
        try {
          const ui = await import('../dist/ui/index.js');
          const components = {
            ...ui.gitChangelogComponents,
            p: ({ children }: { children?: ReactNode }) => <p data-custom="">{children}</p>,
            Card: ({ title, children }: { title: string; children?: ReactNode }) => (
              <span>
                {title} {children}
              </span>
            ),
          };
          const build = (workspaceChanges: boolean, runtime: boolean) =>
            compilePage(compiler, 'search.mdx', { runtime, workspaceChanges, headingsOnly });
          for (const runtime of [false, true]) {
            const plain = await build(false, runtime);
            const workspace = await build(true, runtime);
            expect(workspace.code).toContain('GitChangeTight');
            expect(workspace.structuredData).toEqual(plain.structuredData);
            if (headingsOnly)
              expect(plain.structuredData).toMatchObject({
                contents: [],
                headings: [{ content: 'Search' }],
              });
            if (!runtime) {
              expect(workspace.module.structuredData).toEqual(plain.module.structuredData);
              continue;
            }
            const records = async ({ module }: Outputs, edition: string) => {
              const get = module.structuredData as (props: object) => { content: ReactNode }[];
              return Promise.all(
                get({ components, edition }).map(async (record) => ({
                  ...record,
                  content: await renderToMarkdown(record.content, { target: 'search' }),
                })),
              );
            };
            for (const edition of ['Pro', 'Lite']) {
              const actual = await records(workspace, edition);
              expect(actual).toEqual(await records(plain, edition));
              if (!headingsOnly) {
                expect(actual).toHaveLength(5);
                expect(actual.map((item) => item.content)).toContain(`Edition ${edition}`);
              }
            }
            const html = renderToStaticMarkup(
              <workspace.module.default components={components} edition="Pro" />,
            );
            const list = html.match(/<ul\b[^>]*>[\s\S]*?<\/ul>/)?.[0] ?? '';
            expect(list.match(/<li\b/g)).toHaveLength(4);
            expect(list).not.toContain('<p');
            expect(html).toContain('Pro');
            expect(html).toContain('label');
          }
        } finally {
          vi.unstubAllEnvs();
        }
      },
    );
  },
);

it('preserves the source of remarkInclude nodes for remarkStructure', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  try {
    const plain = await compilePage('remark', 'include.mdx');
    const workspace = await compilePage('remark', 'include.mdx', { workspaceChanges: true });
    expect(workspace.structuredData).toEqual(plain.structuredData);
    expect(workspace.structuredData).toMatchObject({
      contents: [{ content: 'An included guide.' }],
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

describe.each(['remark', 'satteri'] as const)('%s frontmatter in code', (compiler) => {
  const page = path.join(cwd, 'list.mdx');
  /** Fumadocs MDX passes frontmatter in code as data; other pipelines keep it as ESM. */
  async function footer(
    source: string,
    { data = {}, astro = false }: { data?: Record<string, unknown>; astro?: boolean } = {},
  ) {
    if (compiler === 'remark') {
      const file = new VFile({ value: source, path: page, data: { frontmatter: {}, ...data } });
      return String(
        await compile(file, { remarkPlugins: [remarkHeading, [remarkGitChangelog, settings]] }),
      );
    }
    // Like `@fumadocs/astro`, which removes the declaration from the ESM while compiling.
    const removeFrontmatter: MdastPluginDefinition = {
      name: 'remove-frontmatter-code',
      mdxjsEsm(node, ctx) {
        ctx.setField(
          node,
          'value',
          node.value.replace('frontmatter = { gitChangelog: false }, ', ''),
        );
      },
    };
    return (
      await compileMdx({
        source,
        filePath: page,
        format: 'mdx',
        environment: 'bundler',
        options: {
          ...(await applySatteriPreset({
            remarkStructureOptions: astro ? false : {},
            mdastPlugins: (plugins) =>
              astro
                ? [removeFrontmatter, ...plugins, gitChangelog(settings)]
                : [...plugins.slice(0, -1), gitChangelog(settings), plugins.at(-1)!],
            rehypeCodeOptions: false,
          })('bundler')),
          data: { ...data, ...(astro ? { astro: { frontmatter: {} } } : {}) },
        },
      })
    ).code;
  }

  it('reads literal controls from frontmatter in code, without running it', async () => {
    const disabled = await footer(
      'import { Rocket } from "./icons";\n\nexport const frontmatter = { title: "Hi", icon: <Rocket label="a, b" />, gitChangelog: false };\n\n# Page\n',
    );
    expect(disabled).not.toContain('GitChangelog');
    const withAuthors = await footer(
      'export const frontmatter = {\n  authors: ["Alex"],\n  gitChangelog: { disableChangelog: true },\n};\n\n# Page\n',
    );
    expect(withAuthors).toContain('GitContributors');
    expect(withAuthors).toContain('Alex');
    expect(withAuthors).not.toContain('Page history');
  });

  it('reads Fumadocs MDX frontmatter code from file data, over YAML frontmatter', async () => {
    const code = await footer('\n\n# Page\n', {
      data: {
        frontmatter: { gitChangelog: true },
        _frontmatterCode:
          '...((props = {}) => {\nconst frontmatter = { gitChangelog: false, title: `${props.slug}` }\nreturn frontmatter;\n})()',
      },
    });
    expect(code).not.toContain('GitChangelog');
  });

  if (compiler === 'satteri')
    it('reads the authored declaration that @fumadocs/astro removes from the ESM', async () => {
      const code = await footer(
        'export const frontmatter = { gitChangelog: false }, keep = 1;\n\n# Page\n',
        {
          astro: true,
        },
      );
      expect(code).not.toContain('GitChangelog');
      expect(code).toMatch(/export const keep\s*=\s*1/);
      expect(code).not.toContain('export const frontmatter');
    });

  it('ignores values that only running the code could tell, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const code = await footer(
        'export const frontmatter = { gitChangelog: props.lang === "en" };\n\n# Page\n',
      );
      expect(code).toContain('GitChangelog');
      expect(warn).toHaveBeenCalledOnce();
      expect(String(warn.mock.calls[0][0])).toContain('`gitChangelog`');
    } finally {
      warn.mockRestore();
    }
  });
});

it('merges only literal code controls over declarative settings', () => {
  const read = createFrontmatterReader();
  const controls = (fields: string) => ({
    modules: [`export const frontmatter = { gitChangelog: { ${fields} } }`],
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    expect(read('page', { gitChangelog: false }, controls('disableChangelog: props.x'))).toEqual({
      gitChangelog: false,
    });
    expect(
      read(
        'page',
        { gitChangelog: { disableChangelog: false, disableContributors: true } },
        controls('disableChangelog: true, disableContributors: props.x'),
      ),
    ).toEqual({ gitChangelog: { disableChangelog: true, disableContributors: true } });
    // A YAML `false` turns off both sections; a partial code object overrides only its own field.
    expect(
      read(
        'page',
        { gitChangelog: false },
        controls('disableChangelog: props.x, disableContributors: true'),
      ),
    ).toEqual({ gitChangelog: { disableChangelog: true, disableContributors: true } });
    expect(read('page', { gitChangelog: false }, controls('disableContributors: false'))).toEqual({
      gitChangelog: { disableChangelog: true, disableContributors: false },
    });
  } finally {
    warn.mockRestore();
  }
});

it('reads only the exported literal initializer from TypeScript frontmatter', () => {
  const read = createFrontmatterReader();
  const from = (code: string) => read('page.mdx', {}, { modules: [code] });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    expect(
      from(
        [
          'export const note = "export const frontmatter = { gitChangelog: false }";',
          '// export const frontmatter = { gitChangelog: false }',
          'export function example() { const frontmatter = { gitChangelog: false }; return frontmatter; }',
        ].join('\n'),
      ),
    ).toEqual({});
    expect(
      from(String.raw`export const frontmatter: { run?: () => void } = ({
      pattern: /}/, authors: ["\u4e2d"], gitChangelog: false
    })`),
    ).toEqual({ gitChangelog: false, authors: ['中'] });
    expect(warn).not.toHaveBeenCalled();
    expect(
      from(
        'export const frontmatter = { gitChangelog: false, actual: { gitChangelog: true } }.actual',
      ),
    ).toEqual({});
    expect(warn).toHaveBeenCalledOnce();
  } finally {
    warn.mockRestore();
  }
});

it('warns again for changed dynamic controls when the same file is recompiled', async () => {
  const plugin = gitChangelog(settings);
  const page = path.join(cwd, 'plain.mdx');
  const compileControls = (fields: string) =>
    compileMdx({
      filePath: page,
      source: `export const frontmatter = { ${fields} };\n\n# Page`,
      format: 'mdx',
      options: { mdastPlugins: [plugin] },
    });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await compileControls('gitChangelog: props.x');
    await compileControls('gitChangelog: props.x');
    expect(warn).toHaveBeenCalledTimes(1);
    await compileControls('authors: props.authors');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[1][0]).toContain('`authors`');
    await compileControls('authors: []');
    await compileControls('authors: props.authors');
    expect(warn).toHaveBeenCalledTimes(3);
  } finally {
    warn.mockRestore();
  }
});
