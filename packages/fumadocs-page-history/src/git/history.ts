type Git = (args: string[]) => Promise<string>;
type Revision = { sha: string; parents: string[]; index: number; linearEnd: number };
type PathHistory = {
  changes: Map<string, { record: string[]; status: string }>;
  positions: number[];
};

/** Keep a path identity per ancestry edge instead of --follow's global path. */
export function createPathHistoryReader(git: Git) {
  async function loadGraph() {
    const output = await git(['rev-list', '--parents', 'HEAD']);
    const revisions = output
      .trim()
      .split('\n')
      .map((line, index) => {
        const [sha, ...parents] = line.split(' ');
        return { sha, parents, index, linearEnd: index };
      });
    // Adjacent entries can be skipped together only if every edge between
    // them is a sole-parent edge. A merge or unrelated next entry ends the run.
    for (let i = revisions.length - 2; i >= 0; i--) {
      const revision = revisions[i];
      if (revision.parents.length === 1 && revision.parents[0] === revisions[i + 1].sha)
        revision.linearEnd = revisions[i + 1].linearEnd;
    }
    return { revisions, bySha: new Map(revisions.map((revision) => [revision.sha, revision])) };
  }
  let graph: ReturnType<typeof loadGraph> | undefined;
  const renames = new Map<string, Promise<Map<string, string>>>();
  function getRenames(parent: string, sha: string) {
    const key = `${parent}:${sha}`;
    let result = renames.get(key);
    if (!result) {
      result = git([
        'diff-tree',
        '-r',
        '-z',
        '--no-commit-id',
        '--name-status',
        '--no-renames',
        '--find-renames=50%',
        '--diff-filter=R',
        parent,
        sha,
        '--',
      ]).then((output) => {
        const paths = output.split('\0');
        const result = new Map<string, string>();
        for (let i = 0; i + 2 < paths.length; i += 3) result.set(paths[i + 2], paths[i + 1]);
        return result;
      });
      renames.set(key, result);
    }
    return result;
  }

  const mergeChanges = new Map<string, Promise<Set<string>>>();
  function getMergeChanges(sha: string) {
    let result = mergeChanges.get(sha);
    if (!result) {
      // Git's combined diff lists only paths changed relative to every parent.
      // Share the repository-wide result between all pages in this reader.
      result = git([
        'diff-tree',
        '-r',
        '-c',
        '--no-commit-id',
        '--name-only',
        '-z',
        '--no-renames',
        sha,
        '--',
      ]).then((output) => new Set(output.split('\0').filter(Boolean)));
      mergeChanges.set(sha, result);
    }
    return result;
  }

  const histories = new Map<string, Promise<PathHistory>>();
  function getPathHistory(source: string, head: string, bySha: Map<string, Revision>) {
    let history = histories.get(source);
    if (!history) {
      history = git([
        'log',
        '--no-follow',
        '--full-history',
        '--diff-merges=first-parent',
        '--no-renames',
        '--no-show-signature',
        '--root',
        '--name-status',
        '-z',
        '--format=%x00%H%x00%aI%x00%cI%x00%an%x00%ae%x00%B',
        head,
        '--',
        source,
      ]).then((output) => {
        // NUL framing preserves arbitrary filenames and commit messages. Every
        // record begins with an empty field, six metadata fields, then changes.
        const fields = output.split('\0');
        const changes: PathHistory['changes'] = new Map();
        let i = 0;
        while (i < fields.length - 1) {
          if (fields[i++] !== '' || i + 6 > fields.length)
            throw new Error('Incomplete Git path history record.');
          const record = fields.slice(i, i + 6);
          i += 6;
          while (i < fields.length - 1 && fields[i] !== '') {
            const status = fields[i++].trim();
            const file = fields[i++];
            if (!/^[ADMTUXB]$/.test(status) || file === undefined)
              throw new Error('Invalid Git path history change.');
            if (file === source) changes.set(record[0], { record, status });
          }
        }
        const positions = Array.from(changes.keys(), (sha) => bySha.get(sha)!.index).sort(
          (a, b) => a - b,
        );
        return { changes, positions };
      });
      histories.set(source, history);
    }
    return history;
  }

  return async function read(sources: readonly string[]): Promise<string[][]> {
    const { revisions, bySha } = await (graph ??= loadGraph());
    const head = revisions[0].sha;
    const pending = sources.map((source) => ({ source, sha: head }));
    const visited = new Map<string, Set<string>>();
    const records = new Map<string, string[]>();

    function nextRelevant(sha: string, history: PathHistory): Revision {
      const revision = bySha.get(sha)!;
      if (revision.index === revision.linearEnd || history.changes.has(sha)) return revision;
      // First change at or after this commit in rev-list order.
      let low = 0;
      let high = history.positions.length;
      while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (history.positions[mid] < revision.index) low = mid + 1;
        else high = mid;
      }
      return revisions[Math.min(history.positions[low] ?? Infinity, revision.linearEnd)];
    }

    // Memoize only nodes reached by merge presence checks, for this page.
    const presence = new Map<PathHistory, Map<string, boolean>>();
    function exists(sha: string, history: PathHistory): boolean {
      let cached = presence.get(history);
      if (!cached) {
        cached = new Map();
        presence.set(history, cached);
      }
      const trail: string[] = [];
      let current: string | undefined = sha;
      let present = false;
      while (current) {
        const revision = nextRelevant(current, history);
        const known = cached.get(revision.sha);
        if (known !== undefined) {
          present = known;
          break;
        }
        trail.push(revision.sha);
        const change = history.changes.get(revision.sha);
        if (change) {
          present = change.status !== 'D';
          break;
        }
        current = revision.parents[0];
      }
      for (const entry of trail) cached.set(entry, present);
      return present;
    }

    while (pending.length > 0) {
      const { source, sha: start } = pending.pop()!;
      const history = await getPathHistory(source, head, bySha);
      if (history.changes.size === 0) continue;
      const { sha, parents } = nextRelevant(start, history);
      let seen = visited.get(source);
      if (!seen) {
        seen = new Set();
        visited.set(source, seen);
      }
      if (seen.has(sha)) continue;
      seen.add(sha);
      const change = history.changes.get(sha);
      if (change && (parents.length < 2 || (await getMergeChanges(sha)).has(source)))
        records.set(sha, change.record);

      for (const parent of parents) {
        let previous = source;
        // For a single parent, name-status already tells us when the file
        // appeared. At a merge, presence must be checked for each edge.
        if (
          parents.length === 1
            ? change?.status === 'A'
            : exists(sha, history) && !exists(parent, history)
        ) {
          const renamed = (await getRenames(parent, sha)).get(source);
          if (!renamed) continue;
          previous = renamed;
        }
        pending.push({ source: previous, sha: parent });
      }
    }
    return [...records.values()];
  };
}
