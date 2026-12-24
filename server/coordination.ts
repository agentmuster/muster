import {canonicalCwd, jobs, type Thread} from './jobs.js';
import {fingerprint, git, readRecord, storeRecord} from './continuity.js';
import {redact} from './redact.js';
import {projectOf} from './projects.js';

function live(t: Thread) {
  return !!jobs.working(t.id) || !!t.background?.items.some((i) => i.active && i.state === 'running');
}
export function hunks(diff: string) {
  const edits = new Map<string, {file: string; at: number; before: string; after: string}>();
  let file = '',
    at = 0,
    before: string[] = [],
    after: string[] = [];
  const flush = () => {
    if (file && at > 0 && before.length)
      edits.set(fingerprint([file, at, before]), {file, at, before: before.join('\n'), after: after.join('\n')});
    before = [];
    after = [];
    at = 0;
  };
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      flush();
      file = '';
    } else if (!at && line.startsWith('+++ b/')) file = line.slice(6);
    else if (line.startsWith('@@ ')) {
      flush();
      at = Number(line.match(/^@@ -(\d+)/)?.[1]);
    } else if (at && line.startsWith('-')) before.push(line.slice(1));
    else if (at && line.startsWith('+')) after.push(line.slice(1));
  }
  flush();
  return edits;
}
async function state(t: Thread) {
  const cwd = canonicalCwd(t.cwd);
  const root = canonicalCwd(await git(cwd, 'rev-parse', '--show-toplevel'));
  const [revision, branch, diff] = await Promise.all([
    git(root, 'rev-parse', 'HEAD'),
    git(root, 'branch', '--show-current'),
    git(root, 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '-U0', 'HEAD', '--'),
  ]);
  const worker = {
    id: t.id,
    title: t.title,
    branch: branch || revision.slice(0, 8),
    run: t.run?.id,
    background: t.background?.items.filter((i) => i.active).map((i) => i.title),
  };
  return {worker, revision, root, edits: hunks(diff)};
}
export async function coordination(t: Thread, body: any) {
  const repo = projectOf(t.cwd)?.key;
  const matches = Array.from(jobs.threads.values()).filter((s) => s.id !== t.id && live(s) && repo && projectOf(s.cwd)?.key === repo);
  const alerts = [];
  let unavailable = 0;
  if (live(t) && matches.length) {
    const source = await state(t);
    for (const task of matches.slice(0, 20)) {
      const other = await state(task).catch(() => undefined);
      if (!other || other.root === source.root) {
        unavailable++;
        continue;
      }
      if (!live(task) || !live(t)) continue;
      for (const [key, edit] of source.edits) {
        const changed = other.edits.get(key);
        if (!changed || edit.after === changed.after) continue;
        const sides = [
          {...source.worker, edit: redact(edit.after).slice(0, 260)},
          {...other.worker, edit: redact(changed.after).slice(0, 260)},
        ];
        const id = fingerprint([
          repo,
          key,
          ...[source, other].map((s) => fingerprint([s.worker, s.root, s.revision, s.edits.get(key)])).sort(),
        ]);
        if (body.dismiss === id) storeRecord('resolved:' + id, true);
        if (readRecord('resolved:' + id, false)) continue;
        alerts.push({
          id,
          sides,
          file: edit.file,
          line: edit.at,
          before: redact(edit.before).slice(0, 260),
          sameBase: source.revision === other.revision,
        });
        if (alerts.length >= 12) break;
      }
      if (alerts.length >= 12) break;
    }
  }
  if (body.review && !alerts.some((a) => a.id === body.review && a.sides.some((s) => s.id === body.worker)))
    throw Error('The workers or edits changed. Check again.');
  return {active: live(t), others: matches.length, unavailable: unavailable + Math.max(0, matches.length - 20), alerts};
}
