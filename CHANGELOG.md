# Changelog

## [Unreleased]

## [0.5.4] - 2026-12-20

- Fix `display.labels` leaving blank titles in the table of contents with `@fumadocs/satteri` 0.6 and 0.7 (Fumadocs 16.17–16.18).
- Fix the install table recommending `@fumadocs/satteri` 0.8 for Fumadocs 16.18.3–16.18.4; it needs 16.19, so use 0.7 there.

## [0.5.3] - 2026-12-19

- Support Fumadocs 17: `fumadocs-core` and `fumadocs-ui` peer ranges now accept `^16.17.0 || ^17.0.0`, so installing on 17 no longer reports unmet peer dependencies. Fumadocs 16.17+ keeps working unchanged.
- Document which `@fumadocs/satteri` and `satteri` versions to install for each Fumadocs release, now that the latest `@fumadocs/satteri` requires Fumadocs 17.

## [0.5.2] - 2026-12-09

- Fix `remarkGitChangelog` rejecting direct calls in TypeScript (`TS2684`); it is now typed as a function that accepts an optional unified processor as `this`.
- Fix a partial `gitChangelog` object in frontmatter code re-enabling sections that YAML `gitChangelog: false` turned off; each code field now overrides only its own section.
- Set the `width` and `height` of contributor avatars to 36px to match the 0.5.1 CSS, so pages without the preset CSS no longer show 28px avatars.

## [0.5.1] - 2026-12-09

- Restore 36px contributor avatars and 1rem contributor names (from 28px and 0.875rem in 0.4.2).
- Fix `remarkGitChangelog` throwing `Cannot read properties of undefined (reading 'data')` when its transformer is called directly instead of through a unified processor.

## [0.5.0] - 2026-12-08

- Support Fumadocs 16.20+ and `@fumadocs/satteri` 0.9+ `headingHooks` (`data-fd-toc: 'only'`) in both `remarkGitChangelog` and `gitChangelog`, preventing literal `[toc]` markers from appearing in headings and tables of contents when registered in default preset plugin arrays while retaining `[toc]` compatibility for Fumadocs 16.17–16.19.
- Support `satteri` 0.11 in `peerDependencies` (`^0.10.5 || ^0.11.0`) and request Sätteri source positions for workspace changes and Astro frontmatter in code.
- Add `@fumadocs/astro` island support in `fumadocs-page-history/satteri`: read declarative YAML/TOML frontmatter from `ctx.data.astro.frontmatter`, render data-mode TOC labels and the page headings with the same compile-time text (`display.labels`, else the bundled Chinese text for Simplified Chinese `display.locale` values, else English), omit `mdxjsEsm` component imports and spread `key` attributes inside Astro islands (falling back to a namespaced component on local name collisions), preserve `toml` frontmatter and handle `+++` TOML diffs in workspace changes, normalize relative workspace endpoints consistently on client and server, and export `gitChangelogComponents` from `fumadocs-page-history/ui` for hydrating history and inline diffs inside `FumadocsIsland`.
- Add `display.labels` (`{ contributors, history }`) to fix the section heading text in both the page and the table of contents, and accept `display` as a function of the source path for per-page settings such as each language's `locale` and `labels`.
- Read `gitChangelog` and `authors` from frontmatter in code (`export const frontmatter = { ... }`, including Fumadocs MDX and `@fumadocs/astro`) as literal values. Literal section controls override their YAML counterparts individually. Dynamic controls keep their declarative defaults and produce a build warning.
- Preserve static and runtime search records for tight lists with `workspaceChanges`, including page props, inline MDX and the configured `remarkStructure` record types.
- Render `GitChangelog` and `GitContributors` as processed Markdown under React Server Components (`renderToMarkdown()` / `getText('processed')`) and omit them from component search records.
- Expose `gitChangelogComponents` from a server-importable UI entry point and keep the client boundaries on the interactive components.
- Add `createWorkspacePlugin` to `fumadocs-page-history/workspace` for serving `/api/page-changes` through Vite's development middleware in frameworks without a server route or adapter (such as static Astro sites and React Router SPA).

## [0.4.3] - 2026-11-29

- Generate page history faster: skip linear commit ranges that do not change the page, look up tags by commit SHA, stop copying records that are already limited to `maxGitLogCount`, and resolve file paths asynchronously during compilation. The generated history is unchanged. Writing the GitHub author cache no longer issues a redundant cleanup after the file is renamed into place.

## [0.4.2] - 2026-10-23

- Keep commit hashes visible on small screens so every history entry still links to its commit; the decorative commit icon is hidden instead. Label the history toggle Collapse history while expanded, show the sort button only when the list is visible, and give the toggle and sort button separate ghost-button hovers.

  Mark inline workspace changes with `<ins>` and `<del>`, strike through removed words, and give changed blocks a solid (added) or dashed (removed) edge bar that bleeds into the page gutter, so changes remain distinguishable without color while text keeps its normal alignment.

- Present contributors and page history as compact page metadata: smaller avatars, tighter spacing, and no divider between the sections, while preserving the section headings' size and weight. With `commitsRelativeTime`, commit rows older than a week show their date instead of repeating labels such as "last week". Relative dates are hidden until hydration instead of flashing the server's UTC date, and date formatters are reused across renders.

- Keep the default `#git-history` and `#git-contributors` anchors unless a heading or an explicit `id` on the page already uses them. Previously, any prose, code, or link that mentioned "Git history" moved the anchor to `#git-history-1`.

- Style commit-description images in the preset stylesheet instead of Tailwind utility classes, so the preset no longer asks Tailwind to scan the package output. Label added and removed blocks as groups that screen readers announce, instead of ignored labels and one page landmark per removal, and avoid a development key warning when page content is streamed from Server Components.

## [0.4.1] - 2026-10-23

- Compare workspace list changes per item so unchanged entries are not repeated. Preserve list numbering and task checkboxes, and keep added and removed content aligned with the surrounding text.

## [0.4.0] - 2026-10-22

- Add opt-in inline document changes in local development. Compare HEAD with the working source, including staged edits, and mark changed words in paragraphs without repeating shared context. Highlight new table rows individually and use block-level fallbacks for complex content. Refresh Git-only changes without restarting the documentation server.

  Keep both revisions of rewritten paragraphs complete, with stronger highlights on changed words. Preserve shared English and Chinese text, highlight link-only destination changes without repeating paragraphs, and retain deleted GFM tables. Include saved interactive examples on the published Demo and separate setup guides from configuration reference documentation.

## [0.3.3] - 2026-10-16

- Exclude pure PR merges that retain a page unchanged from any parent, preventing duplicate history entries and contributor credit for merging alone. Keep branch creation, renames, and independent merge edits; filter merges before applying history limits. Share Git combined-diff results across pages during each build.

## [0.3.2] - 2026-10-16

- Preserve page creation and relevant merge commits while following renames across branches, without mixing in template copies or unrelated reused paths. Add the build-time `getHistoryPaths` option to combine explicitly mapped migration history in the compiler plugins and standalone reader, with shared SHA deduplication, date ordering, tags, and author resolution.

  Keep the history header's hover and keyboard focus highlight in one compact strip spanning its text and controls, with vertical padding above and below.

## [0.3.1] - 2026-10-14

- Show author names beside inline avatars and keep date separators with their dates when long commit messages wrap. Allow multiple inline authors to wrap without overflowing the history panel.

## [0.3.0] - 2026-10-13

- Replace flat repository and registry settings with `repository` and explicit `authorMappings`. Support copied content through declarative locations with native path resolution. Explain missing history in development, use the reader's browser time zone after hydration, and reorganize setup, localization, configuration, and troubleshooting documentation.

  This changes the configuration interface: consumers must update repository, account-mapping, and manual UI settings. The public commit URL context is now `repositoryUrl`; time zones are detected automatically.

## [0.2.0] - 2026-10-13

- Rename the package and repository to fumadocs-page-history. Update installation instructions, import paths, build-time component injection, and documentation branding to Page History.

## [0.1.1] - 2026-10-13

- Align release tag labels with the surrounding commit text, including wrapped history rows.
- Use horizontal Git commit icons in the page history list.
