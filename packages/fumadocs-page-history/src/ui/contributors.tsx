import { asMarkdown } from 'fumadocs-core/server';
import type { HistoryAuthor, HistoryCommit } from '../index';
import type { GitChangelogLabels } from '../labels';
import { GitContributorsClient } from './contributors-client';
import { contributorsMarkdown } from './markdown';

export interface GitContributorsProps {
  commits: readonly HistoryCommit[];
  /** Public author metadata, including authors resolved from frontmatter on the server. */
  authors?: readonly HistoryAuthor[];
  locale?: string;
  hideContributorsHeader?: boolean;
  id?: string;
  className?: string;
  /** Fixed heading text in place of the translated labels. */
  labels?: GitChangelogLabels;
}

/** Not a client module, see `GitChangelog`: answers processed Markdown before any hook runs. */
export function GitContributors(props: GitContributorsProps) {
  const target = asMarkdown();
  if (target) return target === 'search' ? null : contributorsMarkdown(props);
  return <GitContributorsClient {...props} />;
}
