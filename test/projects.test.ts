import {test, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'muster-projects-')));
const home = path.join(dir, 'home');
const repo = (root: string, remote?: string) => {
  mkdirSync(path.join(root, '.git'), {recursive: true});
  writeFileSync(path.join(root, '.git', 'config'), remote ? `[remote "origin"]\n\turl = ${remote}\n` : '');
};
// One repository in two clones (one over ssh, one over https), a worktree of it, another repository, and a plain folder.
const server = path.join(home, 'dev', 'fa-server');
const clone = path.join(home, 'staging', 'server-staging');
const worktree = path.join(home, 'wt', 'fa-server-fix');
const muster = path.join(home, 'muster');
repo(server, 'git@bitbucket.org:acme/fa-server.git');
repo(clone, 'https://bitbucket.org/acme/fa-server');
mkdirSync(worktree, {recursive: true});
writeFileSync(path.join(worktree, '.git'), `gitdir: ${path.join(server, '.git', 'worktrees', 'fix')}\n`);
repo(muster, 'https://github.com/agentmuster/muster.git');
mkdirSync(path.join(home, 'notes'), {recursive: true});
mkdirSync(path.join(server, 'src'), {recursive: true});
after(() => rmSync(dir, {recursive: true, force: true}));

const {projectOf, scopeCovers, scopeName, threadProjects} = await import('../server/projects.js');

test('a project is a repository: clones and worktrees are one project; home and plain folders are none', () => {
  const a = projectOf(path.join(server, 'src'), home);
  assert.deepEqual([a?.key, a?.name], ['bitbucket.org/acme/fa-server', 'fa-server']);
  assert.equal(projectOf(clone, home)?.key, a?.key, 'a clone over https');
  assert.equal(projectOf(worktree, home)?.key, a?.key, 'a worktree');
  assert.equal(projectOf(home, home), undefined);
  assert.equal(projectOf(path.join(home, 'notes'), home), undefined);
  const dotted = path.join(home, 'dev', 'zyden.dev');
  repo(dotted, 'git@example.com:acme/zyden-dev.git');
  assert.equal(projectOf(dotted, home)?.name, 'zyden-dev', 'a folder whose name looks like a file');
  assert.equal(projectOf(path.join(dotted, 'README.md'), home)?.name, 'zyden-dev');
  repo(path.join(home, '.nvm'), 'https://github.com/nvm-sh/nvm.git');
  assert.equal(projectOf(path.join(home, '.nvm', 'versions'), home), undefined, 'tools cloned into hidden folders are not projects');
});

test('threads are tagged with their folder\'s project, then projects their steps keep touching', () => {
  const edits = (root: string, n: number) => Array.from({length: n}, (_, i) => ({toolCalls: [{function: {arguments: JSON.stringify({path: `${root}/web/file${i}.ts`})}}]}));
  const inServer = {id: 'a', cwd: path.join(server, 'src'), updated: 1, messages: edits(muster, 1)};
  assert.deepEqual(threadProjects(inServer, home).map(p => p.name), ['fa-server'], 'one look at another project is not working in it');
  const fromHome = {id: 'b', cwd: home, updated: 1, messages: [...edits(muster, 4), ...edits(clone, 3)]};
  assert.deepEqual(threadProjects(fromHome, home).map(p => p.name), ['muster', 'fa-server']);
  assert.deepEqual(threadProjects({id: 'c', cwd: path.join(home, 'notes'), updated: 1, messages: []}, home), []);
});

test('a lesson for a folder applies in every checkout of its project', () => {
  assert(scopeCovers(server, [path.join(clone, 'lib')], home), 'the clone');
  assert(scopeCovers(server, [worktree], home), 'the worktree');
  assert(!scopeCovers(server, [muster], home));
  assert(scopeCovers('global', [muster], home));
  assert(scopeCovers(path.join(home, 'notes'), [path.join(home, 'notes', 'x')], home), 'a plain folder still covers what is inside it');
  assert.equal(scopeName(clone, home), 'fa-server');
  assert.equal(scopeName('global', home), 'Everywhere');
});
