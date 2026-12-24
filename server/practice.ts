import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {DATA} from './security.js';
import {fingerprint, folder, readRecord, storeRecord} from './continuity.js';
import {advise, type Rule} from './practice-extension.js';
import type {Thread} from './jobs.js';
type Case = {failed: string; then: string; at: number; engine: string};
type Installed = {active?: Rule; previous?: Rule; ignored?: string[]};
const running = new Map<string, AbortController>();
export function replay(cases: Case[], scope: string) {
  const train = cases.slice(0, -1);
  const test = cases.at(-1)!;
  const first = train[0];
  const rule = {from: first.failed, to: first.then, version: fingerprint([cases, scope]), installed: 0, scope};
  const checks = [
    {name: 'Earlier failures', ok: train.every((x) => advise(rule, x.failed) === x.then)},
    {name: 'Held-out session', ok: advise(rule, test.failed) === test.then},
    {name: 'Different command stays quiet', ok: !advise(rule, test.failed + ' --watch') && !advise(rule, test.then)},
  ];
  return {rule, checks, passed: cases.length >= 3 && checks.every((c) => c.ok)};
}
export async function practice(t: Thread, body: any) {
  const key = 'practice:' + t.cwd;
  const scope = () => JSON.parse(readFileSync(path.join(DATA, 'setup.json'), 'utf8')).scope;
  const stamp = scope();
  const state = () => readRecord<Installed>(key, {});
  const current = state();
  if (body.mode === 'cancel') {
    running.get(t.id)?.abort();
    return {};
  }
  if (body.mode === 'undo') {
    if (!current.active || body.version !== current.active.version) throw Error('Rule changed. Refresh first.');
    storeRecord(key, {...current, active: current.previous, previous: undefined});
    return {};
  }
  if (running.has(t.id)) throw Error('Already reading this project.');
  const controller = new AbortController();
  running.set(t.id, controller);
  try {
    const {stdout} = await promisify(execFile)(
      process.env.PYTHON || 'python3',
      [path.join(import.meta.dirname, '../engine/repeated.py'), t.cwd],
      {timeout: 90000, signal: controller.signal, maxBuffer: 3_000_000},
    );
    if (scope() !== stamp || fingerprint(state()) !== fingerprint(current)) throw Error('Scope or rules changed. Refresh.');
    const result = JSON.parse(stdout);
    const options = result.candidates
      .map((cases: Case[]) => ({...replay(cases, stamp), cases}))
      .filter((c: any) => !current.ignored?.includes(c.rule.version));
    if (body.mode === 'approve' || body.mode === 'ignore') {
      const match = options.find((c: any) => c.rule.version === body.version);
      if (!match || (body.mode === 'approve' && !match.passed)) throw Error('Expired report. Rerun the comparison.');
      if (body.mode === 'ignore') storeRecord(key, {...current, ignored: [...(current.ignored || []), body.version]});
      else if (current.active?.version !== body.version)
        storeRecord(key, {...current, previous: current.active, active: {...match.rule, installed: Date.now()}});
      return {};
    }
    const active = current.active?.scope === stamp ? current.active : undefined;
    let events = [];
    try {
      events = readFileSync(path.join(folder, fingerprint(key) + '.json.events'), 'utf8')
        .trim()
        .split('\n')
        .map((x) => JSON.parse(x))
        .filter((x) => x.version === active?.version && x.at >= active!.installed)
        .slice(-20);
    } catch {}
    return {active, events, options, patterns: result.patterns, sessions: result.sessions};
  } finally {
    running.delete(t.id);
  }
}
