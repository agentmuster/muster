import type {Thread} from './jobs.js';
import {jobs} from './jobs.js';
import {checkout, fingerprint, readRecord, storeRecord} from './continuity.js';
import {redact} from './redact.js';
import type {Rule} from './practice-extension.js';
import {readFileSync} from 'node:fs';
import {DATA} from './security.js';
import path from 'node:path';

export type Attempts = {
  key: string;
  count: number;
  command: string;
  error: string;
  dismissed?: boolean;
  stamp: string;
  run?: string;
  at: number;
};
const pending = new Map<string, Promise<void>>();
export function observe(t: Thread, command: string, error: string, failed: boolean, run?: string) {
  const last = pending.get(t.id);
  const job = async () => {
    const key = 'failures:' + t.id;
    const prev = readRecord<Attempts | null>(key, null);
    if (!failed || !command || /\b(poll|sleep|watch|retry|until)\b/i.test(command)) {
      if (prev) storeRecord(key, null);
      return;
    }
    const {stamp} = await checkout(t.cwd);
    if (!stamp) return;
    const signature = fingerprint([stamp, run, command, error.slice(0, 500)]);
    const same = prev?.key === signature;
    const item: Attempts = {
      key: signature,
      command: redact(command).slice(0, 150),
      error: redact(error).slice(0, 240),
      count: same ? prev.count + 1 : 1,
      dismissed: same && prev.dismissed,
      stamp,
      run,
      at: Date.now(),
    };
    storeRecord(key, item);
    if (item.count === 3 && run === t.run?.id) {
      jobs.notifyRepeated(
        t,
        'The same tool call failed three times on unchanged files. Open Check what changed → Repeated failures to inspect it.',
      );
    }
  };
  const p = (last || Promise.resolve()).then(job).catch(() => {
    console.warn('Could not record repeated tool activity.');
  });
  pending.set(t.id, p);
  void p.finally(() => {
    if (pending.get(t.id) === p) pending.delete(t.id);
  });
  return p;
}
export async function repeated(t: Thread, body: any) {
  await pending.get(t.id);
  const key = 'failures:' + t.id;
  const item = readRecord<Attempts | null>(key, null);
  if (
    !item ||
    (!t.run?.task && item.run !== t.run?.id) ||
    item.count < 3 ||
    item.dismissed ||
    item.stamp !== (await checkout(t.cwd)).stamp
  )
    return {};
  if (body.dismiss === item.key) {
    storeRecord(key, {...item, dismissed: true});
    return {};
  }
  const rule = readRecord<{active?: Rule}>('practice:' + t.cwd, {}).active;
  let suggestion = '';
  if (rule && rule.from === item.command) {
    try {
      if (JSON.parse(readFileSync(path.join(DATA, 'setup.json'), 'utf8')).scope === rule.scope) suggestion = rule.to;
    } catch {}
  }
  return {item, suggestion, active: !!jobs.working(t.id)};
}
