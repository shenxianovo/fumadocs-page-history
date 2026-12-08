import { renderToMarkdown } from 'fumadocs-core/server';
import { expect, it, vi } from 'vitest';
import { GitChangelog, GitContributors } from '../dist/ui/index.js';

// The RSC bundler replaces 'use client' exports with opaque references.
const reference = vi.hoisted(() => (name: string) => ({
  $$typeof: Symbol.for('react.client.reference'),
  $$id: `fumadocs-page-history/ui#${name}`,
}));
vi.mock('../dist/ui/changelog-client.js', () => ({
  GitChangelogClient: reference('GitChangelogClient'),
}));
vi.mock('../dist/ui/contributors-client.js', () => ({
  GitContributorsClient: reference('GitContributorsClient'),
}));

it('renders both footer Markdown forms before crossing their RSC client boundary', async () => {
  const props = { commits: [], authors: [{ name: 'Alex' }] };
  for (const Component of [GitChangelog, GitContributors]) {
    expect(Component(props)).toMatchObject({
      type: { $$typeof: Symbol.for('react.client.reference') },
    });
    const element = <Component {...props} />;
    const markdown = await renderToMarkdown(element, { target: 'markdown' });
    expect(markdown).toBe(
      Component === GitChangelog
        ? '## Contributors\n\n- Alex\n\n## Page history\n\nNo history yet.'
        : '## Contributors\n\n- Alex',
    );
    expect(await renderToMarkdown(element, { target: 'search' })).toBe('');
  }
});
