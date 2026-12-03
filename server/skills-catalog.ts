import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Every skill on this computer, with where it lives: the global Pi, agents and Claude Code skill folders, and the
// .pi/skills and .claude/skills folders of projects under the workspace roots. A skill that lives in another
// project is invisible to an agent working elsewhere. The coach gets the whole list, grouped by project with a line
// about each project, and judges by meaning which ones fit the work; nothing here matches words.

export type Skill = {
  name: string;
  description: string;
  path: string;
  modified?: number;
  /** "global", or the name of the project the skill lives in. */
  project: string;
  /** The project's checkout the list uses, for project skills. Clones of one repository count as one project. */
  repo?: string;
  /** Which project it is, the same for all its clones: see projectKey. */
  key?: string;
};
export type Project = {name: string; root: string; about: string; remote?: string};

const CACHE_MS = 10 * 60_000;
const MAX_DEPTH = 4;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor', 'Library', '.cache', '.npm', '.Trash']);
let cache: {at: number; key: string; skills: Skill[]} | undefined;

function frontmatter(file: string): Omit<Skill, 'project'> | undefined {
  try {
    const text = readFileSync(file, 'utf8').slice(0, 4000);
    const head = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
    const name = /^name:\s*(.+)$/m.exec(head)?.[1]?.trim().replace(/^["']|["']$/g, '');
    // Descriptions may be folded over several lines (description: >).
    const description = /^description:\s*>?-?\s*\n?([\s\S]*?)(?:\n[a-z_-]+:|$)/m.exec(head)?.[1]?.replace(/\s+/g, ' ').trim().replace(/^["']|["']$/g, '');
    if (!name) return undefined;
    return {name, description: (description ?? '').slice(0, 300), path: file, modified: statSync(file).mtimeMs};
  } catch {
    return undefined;
  }
}

/**
 * The skills in a skills folder: each subfolder with a SKILL.md, and in a project or skill library, groups of them a
 * couple of levels down, such as skills/servis/pi-dev/SKILL.md. A folder with a SKILL.md is one skill; its own
 * subfolders are its files. Global folders are read one level deep, as Pi and Claude Code read them.
 */
function skillsIn(folder: string, into: Omit<Skill, 'project'>[], levels = 3, depth = 0) {
  if (depth >= levels || !existsSync(folder)) return;
  let entries;
  try {
    entries = readdirSync(folder, {withFileTypes: true});
  } catch {
    return;
  }
  for (const entry of entries) {
    if ((!entry.isDirectory() && !entry.isSymbolicLink()) || entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
    const dir = path.join(folder, entry.name);
    const file = path.join(dir, 'SKILL.md');
    if (existsSync(file)) {
      const skill = frontmatter(file);
      if (skill) into.push(skill);
    } else {
      skillsIn(dir, into, levels, depth + 1);
    }
  }
}

/** Project skill folders under a root, a few levels deep, skipping dependency and build folders. */
function projectSkillFolders(root: string, depth = 0, found: string[] = []) {
  if (depth > MAX_DEPTH || found.length > 400) return found;
  let entries;
  try {
    entries = readdirSync(root, {withFileTypes: true});
  } catch {
    return found;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = path.join(root, entry.name);
    if (entry.name === '.pi' || entry.name === '.claude') {
      if (existsSync(path.join(full, 'skills'))) found.push(path.join(full, 'skills'));
      continue;
    }
    // A repository of skills, such as ~/dev/sai-skills/skills.
    if (entry.name === 'skills') found.push(full);
    if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
    projectSkillFolders(full, depth + 1, found);
  }
  return found;
}

type Checkout = {root: string; main: string; worktree: boolean};
const checkouts = new Map<string, Checkout | null>();

/** The git checkout a path is in, and its main checkout when it is a worktree. Undefined outside a repository. */
export function checkoutOf(target: string, home = os.homedir()): Checkout | undefined {
  let dir = path.resolve(target);
  if (existsSync(dir) && !statSync(dir).isDirectory()) dir = path.dirname(dir);
  const seen: string[] = [];
  let found: Checkout | null = null;
  while (true) {
    if (checkouts.has(dir)) {
      found = checkouts.get(dir)!;
      break;
    }
    seen.push(dir);
    const git = path.join(dir, '.git');
    if (existsSync(git)) {
      if (statSync(git).isDirectory()) found = {root: dir, main: dir, worktree: false};
      else {
        // A worktree: ".git" is a file naming <main>/.git/worktrees/<name>.
        const gitdir = /^gitdir:\s*(.+)$/m.exec(readFileSync(git, 'utf8'))?.[1]?.trim() ?? '';
        const main = gitdir.includes(`${path.sep}.git${path.sep}`) ? gitdir.slice(0, gitdir.indexOf(`${path.sep}.git${path.sep}`)) : dir;
        found = {root: dir, main, worktree: main !== dir};
      }
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir || dir === home) break;
    dir = parent;
  }
  for (const entry of seen) checkouts.set(entry, found);
  return found ?? undefined;
}

/**
 * Which project a checkout is: its origin remote without protocol, user or ".git", so clones of one repository match.
 * A clone of a local checkout is that checkout's project; a checkout without a remote is its own.
 */
export function projectKey(root: string, depth = 0): string {
  const remote = projectProfile(root).remote;
  if (!remote) return root;
  if (remote.startsWith('/')) {
    const origin = depth < 3 ? checkoutOf(remote) : undefined;
    return origin ? projectKey(origin.main, depth + 1) : remote;
  }
  return remote
    .replace(/^[a-z+]+:\/\//i, '')
    .replace(/^[^@/]+@/, '')
    .replace(/^ssh\./, '')
    .replace(/:(?!\d)/, '/')
    .replace(/\.git$/, '')
    .toLowerCase();
}

/** When a checkout was last used with git, to pick the one in use among clones. */
function lastUsed(root: string) {
  for (const file of ['.git/index', '.git/HEAD']) {
    try {
      return statSync(path.join(root, file)).mtimeMs;
    } catch {
      // Try the next one.
    }
  }
  return 0;
}

export function skillCatalog(roots: string[], home = os.homedir(), options: {stale?: boolean} = {}): Skill[] {
  const cacheKey = roots.join('\n') + '\n' + home;
  if (cache && cache.key === cacheKey && (options.stale || Date.now() - cache.at < CACHE_MS)) return cache.skills;
  checkouts.clear();
  profiles.clear();
  // checkout is the main checkout; at is where this copy is, which differs for a worktree.
  type Found = Skill & {worktree: boolean; checkout?: string; at?: string};
  const found: Found[] = [];
  for (const folder of [path.join(home, '.pi/agent/skills'), path.join(home, '.agents/skills'), path.join(home, '.claude/skills')]) {
    const list: Omit<Skill, 'project'>[] = [];
    skillsIn(folder, list, 1);
    found.push(...list.map(skill => ({...skill, project: 'global', worktree: false})));
  }
  for (const root of roots) {
    for (const folder of projectSkillFolders(root)) {
      const checkout = checkoutOf(folder, home);
      // The folder the skills belong to: X for X/.pi/skills, X/.claude/skills and X/skills.
      const owner = path.basename(path.dirname(folder)).startsWith('.') ? path.dirname(path.dirname(folder)) : path.dirname(folder);
      const global = !(checkout && checkout.main !== home) && owner === home;
      const list: Omit<Skill, 'project'>[] = [];
      skillsIn(folder, list, global ? 1 : 3);
      for (const skill of list) {
        if (checkout && checkout.main !== home) found.push({...skill, project: '', key: projectKey(checkout.main), worktree: checkout.worktree, checkout: checkout.main, at: checkout.root});
        // Skills kept in the home folder itself are everyone's; a folder that is not a repository is its own project.
        else if (owner === home) found.push({...skill, project: 'global', worktree: false});
        else found.push({...skill, project: '', key: owner, worktree: false, checkout: owner, at: owner});
      }
    }
  }
  // Each project is listed from one checkout, the one used with git most recently, and its worktrees: a skill only
  // a worktree has is work in progress. Other clones are left out; they are often old. Skills of the same name in
  // different projects are different skills.
  const chosen = new Map<string, string>();
  for (const skill of found) {
    if (!skill.key) continue;
    const current = chosen.get(skill.key);
    if (!current || lastUsed(skill.checkout!) > lastUsed(current)) chosen.set(skill.key, skill.checkout!);
  }
  const best = new Map<string, Found>();
  // The chosen checkout's own copy first, then the newest worktree copy.
  const rank = (skill: Found) => [!skill.key || skill.at === chosen.get(skill.key) ? 1 : 0, skill.modified ?? 0];
  for (const skill of found) {
    if (skill.key && skill.checkout !== chosen.get(skill.key)) continue;
    // Global skills copied into several global folders are one skill. In a project, a skill is its place in the
    // repository, so two skills that share a name in different folders are both listed, and a worktree's copy of
    // a skill is the same skill.
    const id = skill.key ? skill.key + '\n' + path.relative(skill.at!, skill.path) : 'global\n' + skill.name;
    const current = best.get(id);
    if (!current) {
      best.set(id, skill);
      continue;
    }
    const [a, b] = [rank(skill), rank(current)];
    if (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) best.set(id, skill);
  }
  const skills: Skill[] = [...best.values()].map(({worktree, checkout, at, ...skill}) => {
    if (!skill.key) return skill;
    const repo = chosen.get(skill.key) ?? checkout!;
    return {...skill, repo, project: path.basename(repo)};
  });
  skills.sort((a, b) => Number(b.project === 'global') - Number(a.project === 'global') || a.project.localeCompare(b.project) || (a.key ?? '').localeCompare(b.key ?? '') || a.name.localeCompare(b.name));
  cache = {at: Date.now(), key: cacheKey, skills};
  return skills;
}

const profiles = new Map<string, Project>();

/** What a project is, in a line: its manifest's description, else the start of its README or AGENTS.md. */
export function projectProfile(root: string): Project {
  const cached = profiles.get(root);
  if (cached) return cached;
  const read = (name: string) => {
    try {
      return readFileSync(path.join(root, name), 'utf8');
    } catch {
      return '';
    }
  };
  let about = '';
  try {
    about = JSON.parse(read('package.json') || '{}').description ?? '';
  } catch {
    // Not JSON.
  }
  if (!about) about = /^description\s*=\s*["'](.+)["']/m.exec(read('pyproject.toml'))?.[1] ?? '';
  for (const name of ['README.md', 'readme.md', 'AGENTS.md', 'CLAUDE.md']) {
    if (about) break;
    // The first paragraph of prose: no headings, badges, images, html or code.
    const paragraph = read(name)
      .split(/\n\s*\n/)
      .map(block => block.trim())
      .find(block => block && !/^(#|!\[|<|```|\[!\[|---|\|)/.test(block) && /[a-z]{3,}\s+[a-z]{3,}/i.test(block));
    about = paragraph?.replace(/\s+/g, ' ') ?? '';
  }
  const remote = /\[remote "origin"\][^[]*?url\s*=\s*(\S+)/.exec(read('.git/config'))?.[1]?.replace(/^https?:\/\/[^@/]*@/, 'https://');
  const project = {name: path.basename(root), root, about: about.slice(0, 240), remote};
  profiles.set(root, project);
  return project;
}

/** Absolute paths in tool arguments: cd targets, files read and written, commands run by path. */
export function pathsIn(text: string, home = os.homedir()) {
  const found = text.match(/(?:~|\/(?:Users|home|tmp|private|var|opt|srv|workspace))(?:\/[\w.@+-]+)+/g) ?? [];
  return found.map(entry => (entry.startsWith('~') ? path.join(home, entry.slice(1)) : entry));
}

/**
 * The projects an agent is working in: its folder's, then the ones its recent steps touch, most touched first. An
 * agent started in the home folder that works in ~/meta-agent is working in meta-agent.
 */
export function workingProjects(cwd: string, texts: string[], home = os.homedir(), limit = 3): Project[] {
  const counts = new Map<string, number>();
  const own = checkoutOf(cwd, home)?.main;
  for (const text of texts) {
    for (const entry of new Set(pathsIn(text, home))) {
      const checkout = checkoutOf(entry, home);
      if (checkout) counts.set(checkout.main, (counts.get(checkout.main) ?? 0) + 1);
    }
  }
  const touched = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([root]) => root);
  return [...new Set([...(own ? [own] : []), ...touched])].slice(0, limit).map(root => projectProfile(root));
}

/** The skill list for the coach's instructions, grouped by project, with the refs it cites. */
export function catalogText(skills: Skill[]) {
  const lines: string[] = [];
  let group = '';
  skills.forEach((skill, index) => {
    const label = skill.key ?? 'global';
    if (label !== group) {
      group = label;
      if (skill.project === 'global') lines.push('\n## Global skills: available in every project');
      else {
        const project = projectProfile(skill.repo!);
        lines.push(`\n## Skills of the project ${skill.project} (${skill.repo})${project.about ? `: ${project.about}` : ''}`);
      }
    }
    lines.push(`[S${index + 1}] ${skill.name}: ${skill.description.replace(/\s+/g, ' ').slice(0, 180)} (${skill.path})`);
  });
  return lines.join('\n').trim();
}

/** AGENTS.md and CLAUDE.md files that apply in a folder: from the folder up to home, then the global ones. */
export function rulesFor(cwd: string, home = os.homedir(), maxEach = 2500) {
  const files: string[] = [];
  let dir = path.resolve(cwd);
  while (true) {
    for (const name of ['AGENTS.md', 'CLAUDE.md']) {
      const file = path.join(dir, name);
      if (existsSync(file) && statSync(file).isFile()) files.push(file);
    }
    const parent = path.dirname(dir);
    if (parent === dir || dir === home) break;
    dir = parent;
  }
  for (const file of [path.join(home, '.pi/agent/AGENTS.md'), path.join(home, '.claude/CLAUDE.md')]) if (existsSync(file)) files.push(file);
  return [...new Set(files)].map(file => {
    const text = readFileSync(file, 'utf8');
    return {path: file, text: text.length > maxEach ? text.slice(0, maxEach) + '\n[…]' : text};
  });
}
