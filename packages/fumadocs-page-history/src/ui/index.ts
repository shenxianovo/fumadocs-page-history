import { GitChangelog } from './changelog';
import { GitContributors } from './contributors';
import { GitChangeTight } from './tight';
import { GitChangelogLabel } from './label';
import { GitChangeBlock, GitChangeList, GitChangeText, GitPageChanges } from './workspace';

export { GitChangelog } from './changelog';
export type { GitChangelogProps } from './changelog';
export { GitContributors } from './contributors';
export type { GitContributorsProps } from './contributors';

export { GitChangeTight } from './tight';
export { GitChangelogLabel } from './label';
export type { GitChangelogLabels } from '../labels';
export {
  GitPageChanges,
  GitPageChangesView,
  GitChangeBlock,
  GitChangeText,
  GitChangeList,
} from './workspace';
export type { GitPageChangesProps } from './workspace';

const componentMap = {
  GitChangelog,
  GitContributors,
  GitChangelogLabel,
  GitPageChanges,
  GitChangeBlock,
  GitChangeText,
  GitChangeList,
  GitChangeTight,
};

/** Component map for MDX runtimes that resolve injected tags from collection components (such as `@fumadocs/astro`). */
export const gitChangelogComponents = {
  ...componentMap,
  FumadocsPageHistory: componentMap,
};
