import {readFileSync, statSync} from 'node:fs';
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
 * The projects work happened in: its folder's, then the ones its tool calls keep touching through file paths, most
 * touched first. A project touched once in passing, such as a file read for reference, is not what the work is about.
 */
export function rankProjects(cwd: string, callArgs: string[], home = os.homedir(), limit = 3): ProjectRef[] {
  const counts = new Map<string, {ref: ProjectRef; count: number}>();
  const own = projectOf(cwd, home);
  for (const args of callArgs) {
    // Paths come first in a call's arguments; the rest is often a whole file being written.
    for (const entry of new Set(pathsIn(args.slice(0, 1500), home))) {
      const ref = projectOf(entry, home);
      if (!ref) continue;
      const entryCount = counts.get(ref.key) ?? {ref: {key: ref.key, name: ref.name}, count: 0};
      entryCount.count++;
      counts.set(ref.key, entryCount);
    }
  }
  const touched = [...counts.values()].filter(entry => entry.ref.key !== own?.key && entry.count >= 3).sort((a, b) => b.count - a.count);
  return [...(own ? [{key: own.key, name: own.name}] : []), ...touched.map(entry => entry.ref)].slice(0, limit);
}

/** The projects a thread works in. A thread started in the home folder that edits ~/muster is a Muster thread. */
export function threadProjects(thread: ThreadLike, home = os.homedir()): ProjectRef[] {
  const stamp = `${thread.updated}:${thread.messages.length}`;
  const cached = tagged.get(thread.id);
  if (cached?.stamp === stamp) return cached.projects;
  const args = thread.messages.flatMap(message => (message?.toolCalls ?? []).map((call: any) => String(call?.function?.arguments ?? '')));
  const projects = rankProjects(thread.cwd, args, home);
  tagged.set(thread.id, {stamp, projects});
  return projects;
}

// Tool calls in Pi (toolCall), Claude Code (tool_use) and Codex (function_call and the like) session files.
const CALL_TYPES = new Set(['toolCall', 'tool_use', 'function_call', 'custom_tool_call', 'local_shell_call']);
const CALL_HINT = /"type":\s*"(?:toolCall|tool_use|function_call|custom_tool_call|local_shell_call)"/;
const MAX_SESSION_BYTES = 80 * 1024 * 1024;
const sessionCache = new Map<string, {stamp: string; projects: ProjectRef[]}>();

function collectCalls(value: any, out: string[], depth = 0) {
  if (depth > 8 || !value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectCalls(item, out, depth + 1);
    return;
  }
  if (CALL_TYPES.has(value.type)) {
    const args = value.arguments ?? value.input ?? value.action ?? '';
    out.push((typeof args === 'string' ? args : JSON.stringify(args)).slice(0, 1500));
    return;
  }
  for (const item of Object.values(value)) if (item && typeof item === 'object') collectCalls(item, out, depth + 1);
}

/** The projects a Pi, Claude Code or Codex session worked in, from its folder and the paths its tool calls use. */
export function sessionProjects(file: string, cwd: string, home = os.homedir()): ProjectRef[] {
  let stamp = '';
  try {
    const info = statSync(file);
    stamp = `${info.mtimeMs}:${info.size}`;
    if (info.size > MAX_SESSION_BYTES) return rankProjects(cwd, [], home);
  } catch {
    return rankProjects(cwd, [], home);
  }
  const cached = sessionCache.get(file);
  if (cached?.stamp === stamp) return cached.projects;
  const args: string[] = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!CALL_HINT.test(line.slice(0, 200_000))) continue;
    try {
      collectCalls(JSON.parse(line), args);
    } catch {
      // A partly written last line.
    }
  }
  const projects = rankProjects(cwd, args, home);
  if (sessionCache.size > 5000) sessionCache.clear();
  sessionCache.set(file, {stamp, projects});
  return projects;
}

// A lesson's scope: "global", a folder, or "projects:" and the keys of the projects it applies in, comma-separated.
const PROJECTS = 'projects:';

export const projectsScope = (keys: string[]) => (keys.length ? PROJECTS + [...new Set(keys)].join(',') : 'global');

/** The project keys a scope names: its list, or the project of its folder. */
export function scopeProjects(scope: string, home = os.homedir()): string[] {
  if (scope.startsWith(PROJECTS)) return scope.slice(PROJECTS.length).split(',').filter(Boolean);
  if (scope === 'global' || !path.isAbsolute(scope)) return [];
  const project = projectOf(scope, home);
  return project ? [project.key] : [];
}

/** A checkout of a project Muster has seen, to look for its rules and lessons. */
export const projectRoot = (key: string) => checkouts.find(entry => entry.project.key === key)?.project.root;

/** A project's name from its key: the repository name of a remote, else the folder name. */
export const nameOfKey = (key: string) => projectName(key, key);

/** Projects seen so far, from thread and session folders and the paths agents touch. */
export function knownProjects(): ProjectRef[] {
  const seen = new Map<string, ProjectRef>();
  for (const entry of checkouts) if (!seen.has(entry.project.key)) seen.set(entry.project.key, {key: entry.project.key, name: entry.project.name});
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether a lesson with this scope applies to work in these folders. */
export function scopeCovers(scope: string, folders: string[], home = os.homedir()) {
  if (scope === 'global') return true;
  const keys = scopeProjects(scope, home);
  return folders.some(folder => {
    if (!scope.startsWith(PROJECTS) && (folder === scope || folder.startsWith(scope + path.sep))) return true;
    const key = projectOf(folder, home)?.key;
    return !!key && keys.includes(key);
  });
}

/** The name to show for a lesson's scope. */
export function scopeName(scope: string, home = os.homedir()) {
  if (scope === 'global') return 'Everywhere';
  if (scope.startsWith(PROJECTS)) return scopeProjects(scope).map(nameOfKey).join(', ');
  return projectOf(scope, home)?.name ?? scope.split('/').filter(Boolean).slice(-2).join('/');
}

/**
 * The owner's scope as typed in Learnings: empty for everywhere, a folder, or project names separated by commas.
 * Throws for a name Muster has not seen.
 */
export function parseScope(text: string, extra: ProjectRef[] = [], home = os.homedir()) {
  const value = text.trim();
  if (!value || value === 'global' || /^everywhere$/i.test(value)) return 'global';
  if (value.startsWith(PROJECTS)) return value;
  if (path.isAbsolute(value) || value.startsWith('~')) return value.startsWith('~') ? path.join(home, value.slice(1)) : value;
  const known = [...knownProjects(), ...extra];
  const keys = value.split(',').map(name => name.trim()).filter(Boolean).map(name => {
    const match = known.find(project => project.name.toLowerCase() === name.toLowerCase() || project.key === name);
    if (!match) throw Object.assign(new Error(`No project named ${name}. Use a project's name, or a folder path.`), {status: 400});
    return match.key;
  });
  return projectsScope(keys);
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
