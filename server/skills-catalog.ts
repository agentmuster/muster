import {existsSync, readdirSync, readFileSync, statSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Every skill on this computer, with where it lives: the global Pi, agents and Claude Code skill folders, and the
// .pi/skills and .claude/skills folders of projects under the workspace roots. A skill that lives in another
// project is invisible to an agent working elsewhere; the coach uses this list to point the agent at it.

export type Skill = {name: string; description: string; path: string; modified?: number};

const CACHE_MS = 10 * 60_000;
const MAX_DEPTH = 4;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'vendor', 'Library', '.cache', '.npm', '.Trash']);
let cache: {at: number; roots: string; skills: Skill[]} | undefined;

function frontmatter(file: string): Skill | undefined {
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

function skillsIn(folder: string, into: Skill[]) {
  if (!existsSync(folder)) return;
  for (const entry of readdirSync(folder, {withFileTypes: true})) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    const file = path.join(folder, entry.name, 'SKILL.md');
    if (existsSync(file)) {
      const skill = frontmatter(file);
      if (skill) into.push(skill);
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

export function skillCatalog(roots: string[], home = os.homedir()): Skill[] {
  const key = roots.join('\n');
  if (cache && cache.roots === key && Date.now() - cache.at < CACHE_MS) return cache.skills;
  const skills: Skill[] = [];
  for (const folder of [path.join(home, '.pi/agent/skills'), path.join(home, '.agents/skills'), path.join(home, '.claude/skills')]) {
    skillsIn(folder, skills);
  }
  for (const root of roots) for (const folder of projectSkillFolders(root)) skillsIn(folder, skills);
  // The same skill copied into several projects and worktrees is listed once: its most recently updated copy.
  const newest = new Map<string, Skill>();
  for (const skill of skills) {
    const current = newest.get(skill.name);
    if (!current || (skill.modified ?? 0) > (current.modified ?? 0)) newest.set(skill.name, skill);
  }
  const unique = [...newest.values()];
  cache = {at: Date.now(), roots: key, skills: unique};
  return unique;
}

/** Words for matching: split on anything but letters and digits, plural s dropped. */
const words = (text: string) => (text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).map(word => (word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word));

/** The skills whose name (counted twice) or description share the most words with the text. */
export function relevantSkills(skills: Skill[], text: string, limit = 25) {
  const wanted = new Set(words(text));
  const hits = (value: string) => new Set(words(value).filter(word => wanted.has(word))).size;
  return skills
    .map(skill => ({skill, score: hits(skill.name) * 2 + hits(skill.description)}))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(entry => entry.skill);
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
