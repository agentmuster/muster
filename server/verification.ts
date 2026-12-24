import {execFile} from 'node:child_process';
import {killTree} from './process-tree.js';
import type {Thread} from './jobs.js';
import {checkout, readRecord, storeRecord, fingerprint} from './continuity.js';
type Result = {at: number; revision: string; stamp: string; env: string; code: number | null; result: string; count: number};
const active = new Map<string, () => void>();
export async function verification(t: Thread, body: any) {
  const key = 'test:' + t.id;
  const machine = 'Node ' + process.version + ' · ' + process.platform + ' ' + process.arch;
  const start = await checkout(t.cwd);
  const approval = fingerprint(['node --test', t.id, t.cwd, machine, start.stamp]);
  if (body.mode === 'cancel') {
    active.get(t.id)?.();
    return {};
  }
  if (body.mode === 'run') {
    if (!start.stamp || body.approval !== approval) throw Error('Checkout changed. Refresh and confirm again.');
    if (active.has(t.id)) throw Error('A check is running.');
    const result: Result = {
      revision: start.revision,
      stamp: start.stamp,
      env: machine,
      at: Date.now(),
      result: 'Interrupted',
      code: null,
      count: 0,
    };
    storeRecord(key, result);
    let cancelled = false;
    const child = execFile(process.execPath, ['--test', '--test-reporter=tap'], {
      cwd: t.cwd,
      timeout: 120000,
      maxBuffer: 4e6,
      env: {PATH: process.env.PATH, HOME: process.env.HOME, CI: '1'},
    });
    const cancel = () => {
      cancelled = true;
      if (child.pid) killTree(child.pid);
    };
    active.set(t.id, cancel);
    try {
      let output = '';
      child.stdout?.on('data', (s) => {
        if (output.length < 4e6) output += s;
      });
      await new Promise<void>((resolve) => {
        child.once('close', (code) => {
          result.code = code;
          resolve();
        });
        child.once('error', () => resolve());
      });
      result.count = Number(output.match(/^# pass (\d+)\s*$/m)?.[1] || 0);
      const end = await checkout(t.cwd);
      result.result = cancelled
        ? 'Cancelled'
        : result.code === null
          ? 'Interrupted'
          : result.code !== 0
            ? 'Failed'
            : !result.count
              ? 'No passing tests'
              : end.stamp !== start.stamp
                ? 'Changed during run'
                : 'Passed';
      storeRecord(key, result);
    } finally {
      active.delete(t.id);
    }
  }
  const current = await checkout(t.cwd);
  const last = readRecord<Result | null>(key, null);
  return {
    last,
    approval,
    available: !!current.stamp,
    active: active.has(t.id),
    env: machine,
    revision: current.revision,
    dirty: current.files.length,
    stale: !!last && (!current.stamp || current.stamp !== last.stamp || last.env !== machine),
  };
}
