import {statSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {checkoutOf, pathsIn, projectKey, projectProfile} from './skills-catalog.js';

// Projects: what an agent works on, across the folders it lives in. A project is a git repository, known by its
// origin remote, so its clones and worktrees are one project. Threads are tagged with the projects they work in,
// and lessons scoped to a folder apply in every checkout of that folder's project. Folders outside a repository,
// and the home folder itself, belong to no project.

export type ProjectRef = {key: string; name: string};

/** A project's name: the repository's name from its remote, else its folder's. */
export function projectName(key: string, root: string) {
  return key.includes('/') && !key.startsWith('/') ? key.split('/').pop()! : path.basename(root);
}

/**
 * Repositories that hold tools rather than work: anything in a hidden folder of the home folder (~/.nvm, a skill
 * cloned into ~/.pi) and system folders (Homebrew in /usr/local or /opt).
 */
function toolCheckout(root: string, home: string) {
  if (root === home || root.startsWith(home + path.sep)) return path.relative(home, root).split(path.sep).some(part => part.startsWith('.'));
  return /^\/(usr|opt|Library|System|Applications)\//.test(root + '/');
}

const isFolder = (entry: string) => {
  try {
    return statSync(entry).isDirectory();
  } catch {
    return false;
  }
};

type Found = (ProjectRef & {root: string}) | undefined;
const known = new Map<string, Found>();
/** Checkouts found so far, longest first: a path inside one is matched without touching the disk. */
let checkouts: {root: string; project: ProjectRef & {root: string}}[] = [];

/** The project a folder or file is in, if any. Answers are remembered; a folder rarely changes repository. */
export function projectOf(folder: string, home = os.homedir()): Found {
  if (!folder || !path.isAbsolute(folder)) return undefined;
  const id = home + '\n' + folder;
  if (known.has(id)) return known.get(id);
  const inside = checkouts.find(entry => folder === entry.root || folder.startsWith(entry.root + path.sep));
  // A file is in its folder's project. A name like zyden.dev can be a folder, so only an existing folder keeps it.
  const looksLikeFile = /\.[A-Za-z0-9]{1,8}$/.test(path.basename(folder)) && !isFolder(folder);
  const found = inside ? inside.project : findProject(looksLikeFile ? path.dirname(folder) : folder, home);
  if (known.size > 50_000) known.clear();
  known.set(id, found);
  return found;
}

function findProject(folder: string, home: string): Found {
  const checkout = checkoutOf(folder, home);
  if (!checkout || checkout.main === home || toolCheckout(checkout.main, home)) return undefined;
  const key = projectKey(checkout.main);
  const project = {key, name: projectName(key, checkout.main), root: checkout.main};
  checkouts = [...checkouts, {root: checkout.root, project}].sort((a, b) => b.root.length - a.root.length);
  return project;
}

type ThreadLike = {id: string; cwd: string; updated: number; messages: any[]};
const tagged = new Map<string, {stamp: string; projects: ProjectRef[]}>();

/**
 * The projects a thread works in: the one its folder is in, then the ones its steps touch through file paths, most
 * touched first. A thread started in the home folder that edits ~/muster is a Muster thread.
 */
export function threadProjects(thread: ThreadLike, home = os.homedir()): ProjectRef[] {
  const stamp = `${thread.updated}:${thread.messages.length}`;
  const cached = tagged.get(thread.id);
  if (cached?.stamp === stamp) return cached.projects;
  const counts = new Map<string, {ref: ProjectRef; count: number}>();
  const own = projectOf(thread.cwd, home);
  const add = (ref: ProjectRef | undefined, weight = 1) => {
    if (!ref) return;
    const entry = counts.get(ref.key) ?? {ref: {key: ref.key, name: ref.name}, count: 0};
    entry.count += weight;
    counts.set(ref.key, entry);
  };
  for (const message of thread.messages) {
    for (const call of message?.toolCalls ?? []) {
      // Paths come first in a call's arguments; the rest is often a whole file being written.
      for (const entry of new Set(pathsIn(String(call?.function?.arguments ?? '').slice(0, 1500), home))) add(projectOf(entry, home));
    }
  }
  // A project touched once in passing, such as a file read for reference, is not what the thread is about.
  const touched = [...counts.values()].filter(entry => entry.ref.key !== own?.key && entry.count >= 3).sort((a, b) => b.count - a.count);
  const projects = [...(own ? [{key: own.key, name: own.name}] : []), ...touched.map(entry => entry.ref)].slice(0, 3);
  tagged.set(thread.id, {stamp, projects});
  return projects;
}

/** Whether a lesson scoped to `scope` ('global' or a folder) applies to work in these folders. */
export function scopeCovers(scope: string, folders: string[], home = os.homedir()) {
  if (scope === 'global') return true;
  const project = projectOf(scope, home);
  return folders.some(folder => {
    if (folder === scope || folder.startsWith(scope + path.sep)) return true;
    return !!project && projectOf(folder, home)?.key === project.key;
  });
}

/** The name to show for a lesson's scope. */
export function scopeName(scope: string, home = os.homedir()) {
  if (scope === 'global') return 'Everywhere';
  return projectOf(scope, home)?.name ?? scope.split('/').filter(Boolean).slice(-2).join('/');
}

export {projectProfile};

const queue = new Map<string, () => void>();
let draining = false;

/**
 * The thread list's version: a thread whose tags are not worked out yet gets its folder's project now, or its last
 * tags, and the full tags are worked out in the background, one thread per tick, for the next look.
 */
export function threadProjectsSoon(thread: ThreadLike, home = os.homedir()): ProjectRef[] {
  const stamp = `${thread.updated}:${thread.messages.length}`;
  const cached = tagged.get(thread.id);
  if (cached?.stamp === stamp) return cached.projects;
  queue.set(thread.id, () => void threadProjects(thread, home));
  if (!draining) {
    draining = true;
    const next = () => {
      const [id, work] = queue.entries().next().value ?? [];
      if (!id) {
        draining = false;
        return;
      }
      queue.delete(id);
      work!();
      setImmediate(next);
    };
    setImmediate(next);
  }
  if (cached) return cached.projects;
  const own = projectOf(thread.cwd, home);
  return own ? [{key: own.key, name: own.name}] : [];
}
