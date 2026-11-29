import { x } from 'tinyexec';
import path from 'node:path';
import { normalizeRepositoryPath } from '../paths';
import { createGitHubResolver, type GitHubOptions } from './github';
import { createPathHistoryReader } from './history';
import type { HistoryAuthor, HistoryCommit, Repository } from '../index';

export type { GitHubOptions } from './github';

export type AuthorMapping = {
  githubUsername: string;
  displayName?: string;
  avatar?: string;
  url?: string;
  i18n?: Record<string, string>;
} & ({ gitName: string; gitEmail?: string } | { gitName?: string; gitEmail: string });

export interface HistoryOptions {
  repository: Repository;
  authorMappings?: readonly AuthorMapping[];
  /** Optional build-time GitHub account lookup. Disabled unless configured. */
  github?: GitHubOptions;
  /** Exclude bot identities from attribution, while keeping their commits. Default: true. */
  excludeBots?: boolean;
  /** Optional cap on the page history. Defaults to the complete history. */
  maxGitLogCount?: number;
  /** Additional historical paths, relative to the Git root. Build-time only.
   * Receives the normalized repository-relative source path; the current path
   * is always included. No extension or migration paths are guessed.
   */
  getHistoryPaths?: (sourcePath: string) => readonly string[];
  getCommitURL?: (commit: HistoryCommit) => string;
  getReleaseTagURL?: (tag: string, commit: HistoryCommit) => string;
}

const normalize = (value: string) => value.trim().toLocaleLowerCase('en-US');

function validMapping(author: AuthorMapping) {
  return !!(author.githubUsername?.trim() && (author.gitName?.trim() || author.gitEmail?.trim()));
}

function prepareMappings(mappings: readonly AuthorMapping[]) {
  return mappings.map((author) => {
    if (!validMapping(author))
      throw new Error(
        'Each author mapping needs githubUsername and at least one of gitName or gitEmail.',
      );
    return {
      author,
      name: author.gitName === undefined ? undefined : normalize(author.gitName),
      email: author.gitEmail === undefined ? undefined : normalize(author.gitEmail),
    };
  });
}

function findMappedAuthor(
  name: string,
  email: string,
  mappings: ReturnType<typeof prepareMappings>,
) {
  if (!mappings.length) return;
  const normalizedName = normalize(name);
  const normalizedEmail = normalize(email);
  let nameMatch: AuthorMapping | undefined;
  for (const entry of mappings) {
    if (entry.name !== undefined && entry.name !== normalizedName) continue;
    if (entry.email === normalizedEmail) return entry.author;
    if (entry.email === undefined) nameMatch ??= entry.author;
  }
  return nameMatch;
}

export function mapAuthor(
  name: string,
  email: string,
  authorMappings: readonly AuthorMapping[] = [],
): HistoryAuthor {
  return publicAuthor(name, email, findMappedAuthor(name, email, prepareMappings(authorMappings)));
}

function publicAuthor(name: string, email: string, author?: AuthorMapping): HistoryAuthor {
  // Once mapped, matched Git identities use the account's public identity.
  const username = author
    ? author.githubUsername
    : email.match(/^(?:\d+\+)?([a-z\d](?:[a-z\d-]*[a-z\d])?)@users\.noreply\.github\.com$/i)?.[1];
  const profile = username ? `https://github.com/${encodeURIComponent(username)}` : undefined;
  const avatarUrl = author?.avatar ?? (profile ? `${profile}.png` : undefined);
  const url = author?.url ?? profile;
  return {
    name: author?.displayName ?? author?.githubUsername ?? name,
    ...(avatarUrl ? { avatarUrl } : {}),
    ...(url ? { url } : {}),
    ...(author?.i18n ? { i18n: author.i18n } : {}),
  };
}

function repositoryURL(value: string): string {
  const url = new URL(value);
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'repository.url must be an HTTP(S) repository URL without credentials, query, or fragment.',
    );
  }
  return url.href.replace(/\/$/, '');
}

/** Parse the six NUL-delimited fields emitted by readPageHistory. */
export function parseGitLog(
  output: string,
  options: Pick<HistoryOptions, 'repository' | 'authorMappings' | 'excludeBots' | 'getCommitURL'>,
): HistoryCommit[] {
  const repositoryUrl = repositoryURL(options.repository.url);
  function* records() {
    if (!output.trim()) return;
    const fields = output.split('\0');
    if (fields.pop()?.trim() || fields.length % 6 !== 0)
      throw new Error('Incomplete Git history record.');
    for (let index = 0; index < fields.length; index += 6) yield fields.slice(index, index + 6);
  }
  return parseRecords(records(), options, repositoryUrl).commits;
}

function authorTime(sha: string, authoredAt: string, committedAt: string): number {
  const time = Date.parse(authoredAt);
  if (
    !/^(?:[\da-f]{40}|[\da-f]{64})$/i.test(sha) ||
    !Number.isFinite(time) ||
    !Number.isFinite(Date.parse(committedAt))
  )
    throw new Error('Invalid Git history record.');
  return time;
}

function parseRecords(
  records: Iterable<string[]>,
  options: Parameters<typeof parseGitLog>[1],
  repositoryUrl: string,
) {
  const unresolved = new Map<HistoryAuthor, { sha: string; email: string }>();
  const commits: HistoryCommit[] = [];
  let mappings: ReturnType<typeof prepareMappings> | undefined;
  for (const [rawSha, authoredAt, committedAt, name, email, body] of records) {
    const sha = rawSha.trim();
    authorTime(sha, authoredAt, committedAt);
    const identities = [{ name, email }];
    for (const match of body.matchAll(
      /^[\t ]*Co-authored-by:[\t ]*(.*?)[\t ]*<([^<>\r\n]+)>[\t ]*\r?$/gim,
    )) {
      identities.push({ name: match[1].trim(), email: match[2].trim() });
    }
    const authors: HistoryAuthor[] = [];
    for (const identity of identities) {
      if (options.excludeBots !== false && /\[bot\]/i.test(identity.name + identity.email))
        continue;
      mappings ??= prepareMappings(options.authorMappings ?? []);
      const mapping = findMappedAuthor(identity.name, identity.email, mappings);
      const author = publicAuthor(identity.name, identity.email, mapping);
      if (identity === identities[0] && !author.url && !mapping)
        unresolved.set(author, { sha, email });
      if (!authors.some((entry) => entry.name === author.name && entry.url === author.url))
        authors.push(author);
    }
    // Identity emails are lookup keys, not fields in the public result.
    const publicMessage = body.replace(/^[\t ]*Co-authored-by:.*(?:\r?\n|$)/gim, '').trim();
    const [message, ...description] = publicMessage.split(/\r?\n/);
    const commit: HistoryCommit = {
      sha,
      shortSha: sha.slice(0, 7),
      date: authoredAt,
      authoredAt,
      committedAt,
      message,
      description: description.join('\n').trim(),
      authors,
      url: `${repositoryUrl}/commit/${sha}`,
      repositoryUrl,
    };
    if (options.getCommitURL) {
      commit.url = options.getCommitURL(commit);
      // A user callback can update the mappings before the next commit.
      mappings = undefined;
    }
    commits.push(commit);
  }
  return { commits, unresolved };
}

/** Node/build-time API. Each standalone call reads a fresh repository snapshot. */
export async function readPageHistory(
  sourcePath: string,
  options: HistoryOptions,
): Promise<HistoryCommit[]> {
  return createHistoryReader(options).read(sourcePath);
}

/** Reuse repository metadata within one build. Create a new reader for each build. */
export function createHistoryReader(options: HistoryOptions) {
  const run = async (args: string[], cwd: string) =>
    (await x('git', args, { throwOnError: true, nodeOptions: { cwd } })).stdout;
  let root: Promise<string> | undefined;
  const getRoot = () =>
    (root ??= run(
      ['rev-parse', '--show-toplevel'],
      options.repository.directory ?? process.cwd(),
    ).then((v) => v.trim()));
  const git = async (args: string[]) => run(['--literal-pathspecs', ...args], await getRoot());
  const readPathHistory = createPathHistoryReader(git);
  const resolveGitHub = options.github
    ? createGitHubResolver(repositoryURL(options.repository.url), options.github, getRoot)
    : undefined;
  let ready: Promise<void> | undefined;
  async function checkCheckout() {
    if ((await git(['rev-parse', '--is-shallow-repository'])).trim() === 'true')
      throw new Error(
        'Complete page history requires a full checkout. Run git fetch --unshallow; CI must use fetch-depth: 0.',
      );
  }
  async function loadTags() {
    const output = await git([
      'for-each-ref',
      '--format=%(objectname)%09%(*objectname)%09%(refname:strip=2)',
      'refs/tags',
    ]);
    const bySha = new Map<string, { name: string; order: number }[]>();
    for (const [order, line] of output.trim().split('\n').filter(Boolean).entries()) {
      const [object, peeled, name] = line.split('\t');
      const sha = peeled || object;
      const tags = bySha.get(sha);
      if (tags) tags.push({ name, order });
      else bySha.set(sha, [{ name, order }]);
    }
    return bySha;
  }
  let tagIndex: ReturnType<typeof loadTags> | undefined;

  async function read(sourcePath: string): Promise<HistoryCommit[]> {
    if (
      options.maxGitLogCount !== undefined &&
      (!Number.isSafeInteger(options.maxGitLogCount) || options.maxGitLogCount < 1)
    ) {
      throw new Error('maxGitLogCount must be a positive safe integer.');
    }
    const normalizeSource = (source: string) =>
      normalizeRepositoryPath(path.normalize(source).split(path.sep).join('/'));
    const source = normalizeSource(sourcePath);
    const sources = new Set([
      source,
      ...(options.getHistoryPaths?.(source) ?? []).map(normalizeSource),
    ]);
    const repositoryUrl = repositoryURL(options.repository.url);
    await (ready ??= checkCheckout());
    const [tags, records] = await Promise.all([
      (tagIndex ??= loadTags()),
      readPathHistory([...sources]),
    ]);
    // Rank the complete, rename-aware history before parsing commit bodies.
    // Custom callbacks can observe every record and even change its sort key.
    // Keep lazy mapping validation on that same full path for invalid options.
    const limit = options.maxGitLogCount;
    const canLimitRecords =
      limit !== undefined &&
      records.length > limit &&
      !options.getCommitURL &&
      !options.getReleaseTagURL &&
      (options.authorMappings ?? []).every(validMapping);
    const selected = canLimitRecords
      ? records
          .map((record) => ({ record, time: authorTime(record[0], record[1], record[2]) }))
          .sort((a, b) => b.time - a.time || a.record[0].localeCompare(b.record[0]))
          .slice(0, limit)
          .map(({ record }) => record)
      : records;
    const parsed = parseRecords(selected, options, repositoryUrl);
    const commits = new Map(parsed.commits.map((commit) => [commit.sha, commit]));
    // Preserve Git's ref order, including calls to custom release URL builders.
    const matched = [...commits.values()].flatMap((commit) =>
      (tags.get(commit.sha) ?? []).map((tag) => ({ commit, ...tag })),
    );
    for (const { commit, name } of matched.sort((a, b) => a.order - b.order)) {
      (commit.tags ??= []).push({
        name,
        url:
          options.getReleaseTagURL?.(name, commit) ??
          `${repositoryUrl}/releases/tag/${encodeURIComponent(name)}`,
      });
    }
    const ordered = [...commits.values()];
    if (!canLimitRecords)
      ordered.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.sha.localeCompare(b.sha));
    const result =
      canLimitRecords || options.maxGitLogCount === undefined
        ? ordered
        : ordered.slice(0, options.maxGitLogCount);
    if (resolveGitHub) {
      await Promise.all(
        result.flatMap((commit) =>
          commit.authors.map(async (author) => {
            const identity = parsed.unresolved.get(author);
            if (!identity) return;
            const username = await resolveGitHub(identity.sha, identity.email);
            if (username) {
              author.url = `https://github.com/${username}`;
              author.avatarUrl = `${author.url}.png`;
            }
          }),
        ),
      );
    }
    return result;
  }
  return { getRoot, read };
}

/** Resolve explicit frontmatter contributors through the same public account mappings. */
export function resolveAuthors(
  names: readonly string[],
  authorMappings: readonly AuthorMapping[] = [],
): HistoryAuthor[] {
  return names.map((name) => {
    const mapping = authorMappings.find((entry) =>
      [entry.githubUsername, entry.displayName, entry.gitName].some(
        (value) => value !== undefined && normalize(value) === normalize(name),
      ),
    );
    return mapping
      ? mapAuthor(mapping.gitName ?? name, mapping.gitEmail ?? '', [mapping])
      : mapAuthor(name, '', authorMappings);
  });
}
