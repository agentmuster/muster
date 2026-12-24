import {compareContext} from '../shared/recovery.js';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {readFileSync, mkdirSync, statSync} from 'node:fs';
import path from 'node:path';
import {modules} from './modules.js';
import {DATA} from './security.js';
import {writePrivate} from './account.js';
import {canonicalCwd, jobs, type Thread} from './jobs.js';
import type {Checkout, Finding, Review} from '../shared/continuity.js';
import type {EvidenceReader} from '../packages/module-sdk/index.ts';

const exec = promisify(execFile);
export const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const folder = path.join(DATA, 'continuity');
export function readRecord<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(readFileSync(path.join(folder, fingerprint(key) + '.json'), 'utf8'));
  } catch {
    return fallback;
  }
}
export function storeRecord(key: string, value: unknown) {
  mkdirSync(folder, {recursive: true, mode: 0o700});
  writePrivate(path.join(folder, fingerprint(key) + '.json'), JSON.stringify(value));
}
export async function git(cwd: string, ...args: string[]) {
  return (
    await exec('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', ...args], {cwd, timeout: 4500, maxBuffer: 4e6})
  ).stdout.trimEnd();
}
export async function checkout(cwd: string): Promise<Checkout> {
  const root = canonicalCwd(cwd);
  try {
    const repoRoot = canonicalCwd(await git(root, 'rev-parse', '--show-toplevel'));
    const [branch, revision, status, remote] = await Promise.all([
      git(root, 'branch', '--show-current'),
      git(root, 'rev-parse', 'HEAD'),
      git(repoRoot, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--no-renames'),
      git(root, 'remote', 'get-url', 'origin').catch(() => ''),
    ]);
    const files = status
      .split('\0')
      .filter(Boolean)
      .map((f) => f.slice(3));
    const changes = files.map((file) => {
      try {
        const info = statSync(path.join(repoRoot, file));
        return [file, info.size, info.mtimeMs, info.ctimeMs];
      } catch {
        return [file, 'missing'];
      }
    });
    const repo = remote.match(/^(?:https:\/\/|git@|ssh:\/\/git@)github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/i)?.[1] || '';
    return {
      repo,
      branch: branch || 'Detached HEAD',
      revision,
      files: files.slice(0, 100),
      stamp: fingerprint([root, branch, revision, status, changes]),
    };
  } catch {
    return {repo: '', branch: '', revision: '', files: [], stamp: ''};
  }
}
export function messages(t: Thread) {
  return t.messages
    .filter((m) => ['assistant', 'user'].includes(m.role))
    .map((m) => ({
      role: m.role,
      id: m.id,
      text:
        typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((p: any) => p.text || '').join(' ') : '',
    }));
}
const pr = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/([1-9]\d*)$/;
type Pull = Awaited<ReturnType<EvidenceReader['inspect']>>;
export function prFinding(link: string, p: Pull, target: string): Finding {
  const match = link.match(pr);
  if (!match || p.repository !== match[1] || p.number !== Number(match[2]) || p.target !== target || !/^[a-f0-9]{40}$/.test(p.head))
    throw Error('Unverified PR');
  const label = 'PR #' + p.number;
  if (p.state !== 'merged')
    return {
      label,
      url: link,
      state: 'changed',
      detail: p.state === 'open' ? 'Open · review before continuing' : 'Closed without a verified merge',
    };
  return {
    label,
    url: link,
    state: p.included === true ? 'confirmed' : 'unknown',
    detail:
      p.included === true ? 'Merge reached ' + target + ' · ' + p.head.slice(0, 8) : 'Merged elsewhere · target inclusion unverified',
  };
}
export async function review(t: Thread, body: any): Promise<Review> {
  const cwd = canonicalCwd(t.cwd),
    key = 'checkpoint:' + t.id;
  const local = await checkout(cwd);
  const old = readRecord<Checkout | undefined>(key, undefined);
  const reader = modules.reader();
  const texts = messages(t)
    .map((m) => m.text)
    .concat(t.context.map((c: any) => c.text || ''))
    .join('\n');
  const links = [...new Set(texts.match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*\b/g) || [])].slice(-10);
  const facts: Finding[] = [];
  const short = local.revision.slice(0, 8);
  const changed = old && old.stamp !== local.stamp;
  if (!local.stamp) facts.push({state: 'unknown', label: 'Local checkout', detail: 'No readable Git revision in this folder.'});
  else {
    facts.push({
      state: changed ? 'changed' : 'confirmed',
      label: local.branch + ' · ' + short,
      detail: changed
        ? 'Changed since ' + old.revision.slice(0, 8)
        : old
          ? 'Same checkout as your last review'
          : 'First checkpoint for this task',
    });
    if (local.files.length)
      facts.push({
        state: 'changed',
        label: local.files.length + ' local change' + (local.files.length === 1 ? '' : 's'),
        detail: local.files.slice(0, 6).join(' · '),
      });
    const reverts = await git(cwd, 'log', '-30', '--format=%s', '--grep=^Revert').catch(() => '');
    if (reverts) facts.push({state: 'changed', label: 'Check for a reversal', detail: reverts.split('\n')[0].slice(0, 130)});
  }
  const target = String(body.target || 'main');
  const requested: string[] = Array.isArray(body.links) ? body.links : [];
  if (requested.length > 10 || !/^[-\w./]{1,120}$/.test(target) || target.includes('..'))
    throw Error('Check the branch or number of links.');
  const pulls: Finding[] = [];
  let checkedBuild = false;
  for (const link of new Set(requested)) {
    const m = typeof link === 'string' && link.match(pr);
    if (!m || !local.repo || local.repo.toLowerCase() !== m[1].toLowerCase())
      throw Error('Choose a PR from this checkout’s GitHub repository.');
    try {
      if (!reader) throw Error('No reader');
      const p: Pull = await modules.callProvider(reader, 'evidence', 'inspect', {repository: m[1], number: Number(m[2]), target});
      pulls.push(prFinding(link, p, target));
      if (!checkedBuild && local.revision === p.head && !local.files.length && p.checks?.length) {
        for (const c of p.checks.slice(0, 6))
          facts.push({
            label: String(c.name).slice(0, 80),
            state: c.result === 'success' ? 'confirmed' : 'changed',
            detail: String(c.result).slice(0, 50) + ' · ' + short,
          });
        checkedBuild = true;
      }
    } catch {
      pulls.push({state: 'unknown', label: 'PR #' + m[2], detail: 'Unavailable · check module access and retry', url: link});
    }
  }
  facts.push(...pulls);
  if (links.some((l) => !requested.includes(l)))
    facts.push({state: 'unknown', label: 'Linked pull requests', detail: 'Select the links below to check GitHub.'});
  const tested = texts.match(/(?:tested|built)(?:\s+(?:at|on|revision|commit))?\s+([a-f0-9]{7,40})\b/i)?.[1];
  if (!checkedBuild)
    facts.push({
      label: 'Build evidence',
      state: 'unknown',
      detail: tested ? 'Earlier report · ' + tested + '. Verify the current checkout.' : 'No matching result verified here.',
    });
  const unresolved = pulls.find((p) => p.state !== 'confirmed');
  const next = !local.stamp
    ? 'Confirm the working folder before continuing.'
    : unresolved
      ? 'Recheck ' + unresolved.label + ' before acting. ' + unresolved.detail + '.'
      : local.files.length
        ? 'Inspect the local changes before relying on earlier tests.'
        : facts.some((f) => f.state === 'changed')
          ? 'Review changed evidence before continuing.'
          : 'Check build and test coverage for ' + short + ' before continuing the task.';
  const version = fingerprint([local, facts, target, texts]);
  if (body.accept) {
    if (body.accept !== version || local.stamp !== (await checkout(cwd)).stamp)
      throw Error('Evidence changed. Refresh before creating a draft.');
    storeRecord(key, local);
  }
  return {at: Date.now(), checkout: local, previous: old?.revision, links, reader: !!reader, facts, next, version};
}
export async function continuity(id: string, body: any, owner: string) {
  const t = jobs.get(id);
  canonicalCwd(t.cwd);
  if (body.op === 'recovery') {
    const {currentItems} = await import('./memory.js');
    if (t.recovery) return {...t.recovery, items: currentItems(t, t.recovery.items)};
    const turns = messages(t);
    const idx = turns.map((m) => m.role === 'assistant' && m.text.startsWith('Summary of earlier conversation:')).lastIndexOf(true);
    const summary = idx < 0 ? '' : turns[idx].text.slice(32, 4032);
    return {
      run: t.run?.id || '',
      at: t.updated,
      summary,
      reason: summary ? 'Saved Pi summary' : 'Visible history only',
      items: currentItems(t, compareContext(idx < 0 ? turns : turns.slice(0, idx), summary)),
    };
  }
  if (body.op === 'practice') return (await import('./practice.js')).practice(t, body);
  if (body.op === 'decisions') return (await import('./decisions.js')).decisions(t, body);
  if (body.op === 'verification') return (await import('./verification.js')).verification(t, body);
  if (body.op === 'handoff') return (await import('./handoff.js')).handoff(t, body, owner);
  if (body.op === 'repeated') return (await import('./repetition.js')).repeated(t, body);
  if (body.op === 'memory') return (await import('./memory.js')).memory(t, body);
  if (body.op === 'coordination') return (await import('./coordination.js')).coordination(t, body);
  if (body.op === 'review') return review(t, body);
  throw Error('Unknown review action');
}
