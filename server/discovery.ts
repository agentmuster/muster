import {lstat, opendir} from 'node:fs/promises';
import path from 'node:path';
import type {Discovery, SourceCheck} from '../shared/setup.js';

// Match engine/indexer.py's roots. Never open a transcript, follow links, or expose file names.
// Bound the work even for a large or constantly changing tree.
async function count(roots: string[], limit: number): Promise<SourceCheck> {
  let files = 0,
    entries = 0,
    present = false,
    incomplete = false;
  const pending: string[] = [];
  for (const root of roots) {
    try {
      if ((await lstat(root)).isDirectory()) {
        present = true;
        pending.push(root);
      } else incomplete = true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') incomplete = true;
    }
  }
  while (pending.length) {
    const folder = pending.pop()!;
    try {
      for await (const item of await opendir(folder)) {
        if (++entries > limit) return {files, state: 'partial'};
        if (item.isDirectory()) pending.push(path.join(folder, item.name));
        else if (item.isFile() && item.name.endsWith('.jsonl')) files++;
      }
    } catch {
      incomplete = true;
    }
  }
  return {files, state: incomplete ? 'partial' : present ? 'checked' : 'missing'};
}

export async function discoverHistory(home: string, data: string, limit = 25000): Promise<Discovery> {
  const [pi, claude, codex, muster] = await Promise.all([
    count([path.join(home, '.pi/agent/sessions')], limit),
    count([path.join(home, '.claude/projects')], limit),
    count(
      ['sessions', 'archived_sessions'].map(dir => path.join(home, '.codex', dir)),
      limit,
    ),
    count([path.join(data, 'threads')], limit),
  ]);
  return {pi, claude, codex, muster};
}
