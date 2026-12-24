import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {jobs, type Thread} from './jobs.js';
import {checkout, readRecord, storeRecord, fingerprint, messages} from './continuity.js';
import {terminals} from './terminal.js';
import {redact} from './redact.js';
import {decisions} from './decisions.js';

async function client(name: 'codex' | 'claude') {
  const paths = (process.env.PATH || '')
    .split(path.delimiter)
    .filter((dir) => path.isAbsolute(dir))
    .map((dir) => path.join(dir, name));
  if (name === 'codex') paths.push('/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex');
  for (const file of new Set(paths)) {
    if (!existsSync(file)) continue;
    try {
      const v = await promisify(execFile)(file, ['--version'], {timeout: 3500});
      if (v.stdout.trim()) return file;
    } catch {}
  }
}
export async function handoff(t: Thread, body: any, owner: string) {
  const [codex, claude, local, record] = await Promise.all([client('codex'), client('claude'), checkout(t.cwd), decisions(t, {})]);
  const key = 'handoff:' + t.id;
  const version = fingerprint([t.id, t.cwd, t.messages.length, local.stamp, record.version]);
  const saved = readRecord<{version: string; text: string; id?: string; target?: string}>(key, {version: '', text: ''});
  const last =
    messages(t)
      .filter((m) => m.role === 'user')
      .at(-1)?.text || t.title;
  const base = redact(
    [
      last.slice(0, 800),
      record.approved && 'Decision: ' + record.approved,
      local.branch && 'Verify ' + local.branch + ' at ' + local.revision.slice(0, 8) + ' before acting.',
    ]
      .filter(Boolean)
      .join('\n'),
  );
  if (body.mode === 'save') {
    const text = String(body.text || '').trim();
    if (!text || text.length > 4000 || body.version !== version) throw Error('Review the new version of this task.');
    storeRecord(key, {version, text, target: body.target});
    return {version};
  }
  if (body.mode === 'open') {
    const target = body.target;
    const text = String(body.text || '').trim();
    if (!['codex', 'claude', 'pi'].includes(target) || !text || text.length > 4000 || version !== body.version)
      throw Error('Review the destination and current task again.');
    const same = saved.version === version && saved.text === text && saved.target === target;
    if (
      same &&
      saved.id &&
      (target === 'pi'
        ? jobs.threads.has(saved.id)
        : terminals.sessions.get(saved.id)?.exited === undefined && terminals.sessions.has(saved.id))
    )
      return {id: saved.id};
    storeRecord(key, {version, text, target});
    let id: string;
    if (target === 'pi') id = jobs.create(t.cwd, [], false).id;
    else {
      const file = target === 'codex' ? codex : claude;
      if (!file) throw Error('CLI unavailable. The draft is saved.');
      id = terminals.create(t.cwd, owner, file).id;
    }
    storeRecord(key, {version, text, target, id});
    return {id};
  }
  return {
    version,
    codex: !!codex,
    claude: !!claude,
    enabled: terminals.enabled(),
    text: saved.version === version ? saved.text : base,
    prior: saved.version !== version && saved.text && !saved.id ? saved.text : undefined,
    target: saved.version === version ? saved.target : undefined,
  };
}
