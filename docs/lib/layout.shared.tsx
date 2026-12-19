import type { BaseLayoutProps } from 'fumadocs-ui/layouts/shared';

export function baseOptions(): BaseLayoutProps {
  return {
    nav: { title: 'Page History' },
    githubUrl: 'https://github.com/shenxianovo/fumadocs-page-history',
    links: [
      { text: 'Documentation', url: '/docs', active: 'nested-url' },
      { text: 'Demo', url: '/docs/demo' },
    ],
  };
}
