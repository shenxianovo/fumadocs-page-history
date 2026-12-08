import { asMarkdown } from 'fumadocs-core/server';
import type { HistoryAuthor, HistoryCommit, Repository } from '../index';
import type { GitChangelogLabels } from '../labels';
import { GitChangelogClient } from './changelog-client';
import { changelogMarkdown } from './markdown';

export interface GitChangelogProps {
  commits: readonly HistoryCommit[];
  authors?: readonly HistoryAuthor[];
  locale?: string;
  defaultExpanded?: boolean;
  showContributors?: boolean;
  hideChangelogHeader?: boolean;
  hideChangelogNoChangesText?: boolean;
  hideContributorsHeader?: boolean;
  hideSortBy?: boolean;
  displayAuthorsInsideCommitLine?: boolean;
  commitsRelativeTime?: boolean;
  numCommitHashLetters?: number;
  /** Needed for issue links in manually supplied commits without repositoryUrl. */
  repository?: Pick<Repository, 'url'>;
  id?: string;
  contributorsId?: string;
  className?: string;
  /** Fixed heading text in place of the translated labels. */
  labels?: GitChangelogLabels;
}

/**
 * Not a client module: under React Server Components, `renderToMarkdown()` of
 * `fumadocs-core/server` only runs server functions and serializes client references as JSX.
 * This wrapper answers processed Markdown itself, before the client component and its hooks.
 */
export function GitChangelog(props: GitChangelogProps) {
  const target = asMarkdown();
  // Search records leave the history out; `true` is the Markdown target before Fumadocs 16.19.
  if (target) return target === 'search' ? null : changelogMarkdown(props);
  return <GitChangelogClient {...props} />;
}
