import {mkdirSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {writePrivate} from './account.js';
import {askWithTool} from './oneshot.js';
import {redact} from './redact.js';
import {DATA} from './security.js';
import {catalogText, type Skill} from './skills-catalog.js';

// Toolsmith, the skill watcher: after a run where the agent struggled, a second model reads how the work went and notes where
// a skill fell short, such as a missing command, an outdated step or a procedure the agent had to work out by trial
// and error. Notes on the same skill collect into a proposal. When the owner approves one, an agent thread improves
// the skill: a short SKILL.md, and a CLI script for anything mechanical. Nothing changes a skill without approval.

const DIR = path.join(DATA, 'skills');
const FILE = path.join(DIR, 'watch.json');
const MAX_FINDINGS = 300;
const MAX_LINES = 140;

export type Fix = 'script' | 'skill' | 'both';
export type Finding = {
  id: string;
  /** Proposal key: the skill's SKILL.md path, or "new:<name>" for a skill that should exist. */
  key: string;
  skill: string;
  thread: string;
  threadTitle: string;
  at: number;
  gap: string;
  fix: Fix;
  change: string;
};
export type Proposal = {
  key: string;
  skill: string;
  path?: string;
  findings: Finding[];
  fix: Fix;
  /** The thread improving it, once the owner approved. */
  improving?: string;
};
type Store = {findings: Finding[]; dismissed: Record<string, number>; improving: Record<string, string>; checked: Record<string, number>};

const load = (): Store => {
  try {
    const raw = JSON.parse(readFileSync(FILE, 'utf8'));
    return {findings: raw.findings ?? [], dismissed: raw.dismissed ?? {}, improving: raw.improving ?? {}, checked: raw.checked ?? {}};
  } catch {
    return {findings: [], dismissed: {}, improving: {}, checked: {}};
  }
};
const save = (store: Store) => {
  mkdirSync(DIR, {recursive: true, mode: 0o700});
  writePrivate(FILE, JSON.stringify(store, null, 2));
};

type Message = {id?: string; role: string; content?: unknown; toolCalls?: {id: string; function?: {name: string; arguments: string}; name?: string; args?: unknown}[]; toolCallId?: string};

const text = (content: unknown) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part: any) => (part?.type === 'text' ? part.text : '')).join('\n')
      : '';
const oneLine = (value: string, max: number) => {
  const flat = value.replace(/\s+/g, ' ').trim();
  return flat.length > max ? flat.slice(0, max) + '…' : flat;
};
/** A tool result that failed: Pi marks errors, and shell commands report their exit code. */
export const failed = (result: string) => /^Error:/.test(result) || /Command exited with code [1-9]|command not found|No such file or directory|Traceback \(most recent/.test(result.slice(-600));

/**
 * The last run of a thread as numbered steps: each tool call with what it did and, for failures, why. From the owner's
 * last message on, so the watcher sees what was asked and how it went.
 */
export function runDigest(messages: Message[]) {
  let start = messages.length - 1;
  while (start > 0 && messages[start].role !== 'user') start--;
  const run = messages.slice(Math.max(start, 0));
  const results = new Map<string, string>();
  for (const message of run) if (message.role === 'tool' && message.toolCallId) results.set(message.toolCallId, text(message.content));
  const ask = oneLine(text(run[0]?.content), 1200);
  const steps: string[] = [];
  let errors = 0;
  let calls = 0;
  const skillFiles = new Set<string>();
  for (const message of run) {
    if (message.role !== 'assistant') continue;
    for (const call of message.toolCalls ?? []) {
      calls++;
      const name = call.function?.name ?? call.name ?? 'tool';
      const args = call.function?.arguments ?? JSON.stringify(call.args ?? {});
      for (const match of args.matchAll(/[\w./~-]*\/skills\/[\w.-]+(?:\/[\w./-]*)?/g)) skillFiles.add(match[0]);
      const result = results.get(call.id) ?? '';
      const bad = failed(result);
      if (bad) errors++;
      steps.push(`[${steps.length + 1}] ${name} ${oneLine(args, 260)} → ${bad ? 'FAILED: ' + oneLine(result.slice(-400), 260) : 'ok'}`);
    }
  }
  const reply = [...run].reverse().find(message => message.role === 'assistant' && text(message.content).trim());
  // Keep the start and the end of a long run; the middle is mostly repetition.
  const shown = steps.length > MAX_LINES ? [...steps.slice(0, MAX_LINES / 2), `… ${steps.length - MAX_LINES} steps left out …`, ...steps.slice(-MAX_LINES / 2)] : steps;
  return {ask, steps: shown, errors, calls, skillFiles: [...skillFiles], reply: oneLine(text(reply?.content), 800)};
}

/** Worth a look: the run used a skill, or it struggled. Most runs are neither and cost nothing. */
export const worthWatching = (digest: ReturnType<typeof runDigest>) =>
  digest.calls >= 4 && (digest.errors >= 2 || digest.skillFiles.length > 0 || digest.calls >= 25);

export const SYSTEM = `You watch how a coding agent did a piece of work and find where its skills fell short. A skill is a folder with a short SKILL.md and often scripts or a CLI; the agent reads it to know which commands to run.

Report a finding only when a skill change would make the next run of similar work clearly faster or correct:
- the skill was missing a command, flag, endpoint or limit the agent had to discover by trial, by reading source code or scripts, or by asking;
- the skill said something wrong or outdated, so a step failed;
- the agent did a mechanical multi-step procedure by hand that a script should do in one command;
- the same procedure has no skill at all and is likely to come up again (skill "new").

Not findings: facts about the task itself, bugs in the product being worked on, one-off outages, the owner's preferences about how to work (those become lessons), or anything the skill already says.

For each finding give the gap in one sentence and the change in at most two sentences. When steps repeat or are mechanical, use fix "script": extend the skill's existing CLI with a command or flag if it has one, otherwise create a small CLI script; SKILL.md then names the command in one line. Never propose adding explanation, background or long examples to SKILL.md: skills stay brief. Never include customer or person names, ticket numbers, record IDs, hostnames of customer systems or secrets: describe the general case. Most runs need no change: then submit an empty list. Call submit_skill_findings once.`;

export function watchPrompt(digest: ReturnType<typeof runDigest>, skills: Skill[], cwd: string) {
  return `# Skills on this computer\n${catalogText(skills) || '(none)'}

# The work (folder: ${cwd})
Asked: ${digest.ask || '(no text)'}

Steps (${digest.calls} tool calls, ${digest.errors} failed):
${digest.steps.join('\n') || '(none)'}

Final reply: ${digest.reply || '(none)'}

Name each finding's skill by its S-ref, or "new" with a short name for a skill that should exist.`;
}

/** Turns the model's answer into findings; unknown refs and empty text are dropped, and at most three are kept. */
export function readFindings(result: any, skills: Skill[], thread: {id: string; title: string}, now = Date.now()): Finding[] {
  const list = Array.isArray(result?.findings) ? result.findings : [];
  const out: Finding[] = [];
  for (const raw of list.slice(0, 3)) {
    const gap = typeof raw?.gap === 'string' ? redact(raw.gap.trim()).slice(0, 400) : '';
    const change = typeof raw?.change === 'string' ? redact(raw.change.trim()).slice(0, 500) : '';
    if (!gap || !change) continue;
    const fix: Fix = ['script', 'skill', 'both'].includes(raw.fix) ? raw.fix : 'skill';
    const ref = /^S(\d+)$/.exec(String(raw.skill ?? '').trim());
    let key: string;
    let name: string;
    if (ref) {
      const skill = skills[Number(ref[1]) - 1];
      if (!skill) continue;
      key = skill.path;
      name = skill.name;
    } else {
      name = String(raw.name ?? '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
      if (!name) continue;
      key = 'new:' + name;
    }
    out.push({id: randomUUID(), key, skill: name, thread: thread.id, threadTitle: thread.title.slice(0, 120), at: now, gap, fix, change});
  }
  return out;
}

/** Findings grouped by skill, most findings first. A dismissed or approved proposal comes back only with newer findings. */
export function proposals(store: Store): Proposal[] {
  const groups = new Map<string, Finding[]>();
  for (const finding of store.findings) {
    if ((store.dismissed[finding.key] ?? 0) >= finding.at) continue;
    groups.set(finding.key, [...(groups.get(finding.key) ?? []), finding]);
  }
  return [...groups.entries()]
    .map(([key, findings]) => {
      const fixes = new Set(findings.map(f => f.fix));
      return {
        key,
        skill: findings[0].skill,
        ...(key.startsWith('new:') ? {} : {path: key}),
        findings: findings.sort((a, b) => b.at - a.at),
        fix: (fixes.has('both') || (fixes.has('script') && fixes.has('skill')) ? 'both' : fixes.has('script') ? 'script' : 'skill') as Fix,
        ...(store.improving[key] ? {improving: store.improving[key]} : {}),
      };
    })
    .sort((a, b) => b.findings.length - a.findings.length || b.findings[0].at - a.findings[0].at);
}

/** What the improving agent is told. The owner's approval in Muster is the confirmation a skill repository asks for. */
export function improveText(proposal: Proposal) {
  const where = proposal.path ? `the skill "${proposal.skill}" at ${proposal.path}` : `a new skill "${proposal.skill}"`;
  const notes = proposal.findings
    .map((f, i) => `${i + 1}. ${f.gap}\n   Suggested: ${f.change} (fix: ${f.fix}; seen in the thread "${f.threadTitle}")`)
    .join('\n');
  return `Improve ${where}, based on how agents struggled with it. The owner reviewed these findings in Muster and approved this change; that approval is the plan confirmation the repository's skill rules ask for.

Findings:
${notes}

How to change it:
- Mechanical steps go into a CLI command: extend the skill's existing CLI or script if it has one, otherwise add a small script in its scripts/ folder with --help. Test it on a harmless read before finishing.
- SKILL.md stays brief: when to use the skill, and the command to run. No background, no repeated explanation, no examples longer than one line. It should end up no longer than it is now unless a new command needs one line.
- Follow the repository's own rules for skills (its AGENTS.md, CONTRIBUTING or skill-development guide), including any skill index or tests it keeps.
- Write the general case only: no customer or person names, ticket numbers, record IDs or secrets.
- Commit on a new branch with the repository's configured git identity. Do not push or open a pull request. Finish with the branch name and a short summary of what changed.${proposal.path ? '' : '\n- Put the new skill where the owner keeps related skills, and say where you put it.'}`;
}

export class SkillWatch {
  private queue: string[] = [];
  private running = false;
  /** Set by the app. */
  host = {
    enabled: () => false,
    thread: (_id: string): {id: string; title: string; cwd: string; messages: Message[]} | undefined => undefined,
    skills: (): Skill[] => [],
    startThread: (_cwd: string, _title: string, _text: string): string => '',
    threadExists: (_id: string) => false,
    defaultCwd: () => process.cwd(),
  };
  ask = askWithTool;

  /** A run ended: look at it in the background, one at a time. */
  observe(threadId: string) {
    if (!this.host.enabled() || this.queue.includes(threadId)) return;
    this.queue.push(threadId);
    void this.drain();
  }

  private async drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) await this.check(this.queue.shift()!).catch(() => {});
    } finally {
      this.running = false;
    }
  }

  async check(threadId: string) {
    const thread = this.host.thread(threadId);
    if (!thread) return [];
    const digest = runDigest(thread.messages);
    const store = load();
    // A run is judged once, by its last step count, so a reply that only says thanks does not trigger a second look.
    if (!worthWatching(digest) || store.checked[threadId] === digest.calls) return [];
    const skills = this.host.skills();
    const result = await this.ask({
      prompt: watchPrompt(digest, skills, thread.cwd),
      system: SYSTEM,
      extension: 'server/skill-watch-extension.ts',
      tool: 'submit_skill_findings',
      timeoutMs: 240_000,
    });
    const found = readFindings(result, skills, thread);
    const latest = load();
    latest.checked[threadId] = digest.calls;
    const keys = Object.entries(latest.checked).sort((a, b) => b[1] - a[1]);
    if (keys.length > 2000) latest.checked = Object.fromEntries(keys.slice(0, 1000));
    latest.findings = [...latest.findings, ...found].slice(-MAX_FINDINGS);
    save(latest);
    return found;
  }

  list() {
    const store = load();
    // A thread that was deleted no longer counts as improving the skill.
    for (const [key, thread] of Object.entries(store.improving)) if (!this.host.threadExists(thread)) delete store.improving[key];
    const improving = Object.entries(store.improving).map(([key, thread]) => ({key, skill: key.startsWith('new:') ? key.slice(4) : path.basename(path.dirname(key)), thread}));
    return {proposals: proposals(store), improving, watching: this.host.enabled(), checking: this.running || this.queue.length > 0};
  }

  /** Approved: an agent thread improves the skill, in the skill's folder. Its findings then leave the list. */
  improve(key: string) {
    const store = load();
    const proposal = proposals(store).find(entry => entry.key === key);
    if (!proposal) throw Object.assign(new Error('That proposal is gone.'), {status: 404});
    if (proposal.improving && this.host.threadExists(proposal.improving)) return proposal.improving;
    const cwd = proposal.path ? path.dirname(proposal.path) : this.host.defaultCwd();
    const thread = this.host.startThread(cwd, `Improve the ${proposal.skill} skill`, improveText(proposal));
    store.improving[key] = thread;
    store.dismissed[key] = Math.max(...proposal.findings.map(f => f.at));
    save(store);
    return thread;
  }

  dismiss(key: string) {
    const store = load();
    const at = store.findings.filter(f => f.key === key).reduce((max, f) => Math.max(max, f.at), 0);
    if (!at) throw Object.assign(new Error('That proposal is gone.'), {status: 404});
    store.dismissed[key] = at;
    delete store.improving[key];
    save(store);
  }
}

export const skillWatch = new SkillWatch();
