// Loaded into every Muster-run Pi. Puts what Muster knows about how the owner works in front of the agent:
// - at the start of each run, the lessons for this folder;
// - a background review by Muster's coach after 3 new steps (tool calls or replies) and 20 seconds, or after a minute
//   if anything happened at all, and right after compaction, a second model that knows the
//   owner's lessons, the skills on this computer and the folder's rules; its note reaches the agent between steps;
// - before a consequential call (opening a page, pushing, deploying, deleting), a short look by the
//   coach, which can stop the call with a better way. A slow or failed look never stops anything. Repeating a stopped
//   call lets it through, and tells the coach its note was overridden;
// - at the end of each run, a last background check of how the coach's notes landed.
// No credentials pass through this module.
import {readFileSync} from 'node:fs';
import path from 'node:path';

type Lesson = {id: string; rule: string; how?: string; scope: string; projects?: string[]; owner?: boolean; status: string; weight: number};
type Action = {tool: string; args: string; ok?: boolean; result?: string; coach?: string};

const MAX_LISTED = 25;
/** A background review once the agent has taken a few steps and some time has passed, or after a minute of any activity. */
export const WATCH_STEPS = 3;
export const WATCH_MIN_MS = 20_000;
export const WATCH_MAX_MS = 60_000;

/** Whether it's time for a background review, given steps and time since the last one. */
export function reviewDue(steps: number, sinceMs: number) {
  return (steps >= WATCH_STEPS && sinceMs >= WATCH_MIN_MS) || (steps > 0 && sinceMs >= WATCH_MAX_MS);
}
const GATE_WAIT_MS = 6500;
/** Commands worth a look before they run: publishing, deploying, destroying. Matched on whole command words. */
const RISKY_BASH = /\bgit\s+push\b|\bdeploy\b|\bkubectl\s+(apply|delete|rollout)\b|\bterraform\s+(apply|destroy)\b|\bnpm\s+publish\b|\brm\s+-[a-z]*r[a-z]*f|\bdrop\s+(table|database)\b|\bmigrate\b.*\b(prod|production)\b/i;

/**
 * The part of a shell command that runs: heredoc bodies, commit messages and echoed text are data. A script that
 * edits docs mentioning "deploying", or a commit message saying "fix deploy", is not a deploy.
 */
export function commandPart(command: string) {
  let text = command;
  // Heredoc bodies: everything from the line after <<WORD to a line holding only WORD.
  text = text.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, '<<heredoc');
  // Messages and printed text.
  text = text.replace(/(\s(?:-m|-qm|--message|-F)\s+|\b(?:echo|printf)\s+)(?:"(?:[^"\\]|\\.)*"|'[^']*')/g, '$1""');
  return text;
}


function load(): Lesson[] {
  const file = process.env.MUSTER_LESSONS_FILE;
  if (!file) return [];
  try {
    return JSON.parse(readFileSync(file, 'utf8')).lessons ?? [];
  } catch {
    return [];
  }
}

/** The projects this run works in, which Muster passes as MUSTER_PROJECTS: its folder's and the thread's. */
function runProjects(): string[] {
  try {
    const list = JSON.parse(process.env.MUSTER_PROJECTS || '[]');
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

/** A lesson for a project applies in every checkout of it, wherever the run is. */
const inScope = (lesson: Lesson, cwd: string, projects = runProjects()) =>
  lesson.scope === 'global' ||
  (lesson.scope.startsWith('/') && (cwd === lesson.scope || cwd.startsWith(lesson.scope + path.sep))) ||
  !!lesson.projects?.some(key => projects.includes(key));

/** The lessons for this folder: the owner's first, then the best supported. Which ones matter now is the coach's call. */
export function lessonsFor(all: Lesson[], cwd: string) {
  return all
    .filter(lesson => inScope(lesson, cwd))
    .sort((a, b) => Number(!!b.owner) - Number(!!a.owner) || b.weight - a.weight)
    .slice(0, MAX_LISTED);
}

export function lessonsSection(list: Lesson[]) {
  if (!list.length) return '';
  return [
    'Lessons learned from how the owner works. Follow them where they fit the work, unless the owner says otherwise in this conversation.',
    ...list.map(lesson => `- ${lesson.rule}${lesson.how ? ` How: ${lesson.how}` : ''}`),
  ].join('\n');
}

/**
 * Whether a call gets the coach's look before it runs: the kinds of action that are slow to undo or leave this
 * computer. Which advice fits is the coach's judgment; this only decides when a few seconds are worth spending.
 */
/** A BrowserOS neo MCP call, made through the mcp gateway, the server's namespace tool or a direct tool: its tool and arguments. */
function neoCall(tool: string, input: any): {name: string; args: any} | undefined {
  const parse = (value: unknown) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch {
      return undefined;
    }
  };
  if (/^mcp__browseros/i.test(tool)) return {name: String(input?.tool ?? ''), args: parse(input?.args)};
  if (tool === 'mcp' && /browseros/i.test(`${input?.server ?? ''} ${input?.tool ?? ''}`)) return {name: String(input?.tool ?? ''), args: parse(input?.args)};
  if (/^browseros[_-]neo[_-]/i.test(tool)) return {name: tool, args: input};
  return undefined;
}

export function flagged(tool: string, input: any) {
  if (tool === 'browseros') return ['open', 'navigate'].includes(String(input?.action));
  const neo = neoCall(tool, input);
  if (neo) return /(^|[_-])navigate$/.test(neo.name) && typeof neo.args?.url === 'string';
  if (tool === 'bash') return RISKY_BASH.test(commandPart(String(input?.command ?? '')));
  return false;
}

/** A coach note as the agent reads it: the suggestion, the reason, and whose decision it is. */
export function coachText(suggestion: string, why: string | undefined, decide: string) {
  return `Coach: ${suggestion}${why ? ` Why: ${why}` : ''} ${decide}`;
}

const short = (value: unknown, max: number) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return text.length > max ? text.slice(0, max) + '…' : text;
};

const resultText = (content: unknown) =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.filter((part: any) => part?.type === 'text').map((part: any) => part.text).join('\n') : '';

export default function (pi: any) {
  // Read again at the start of each run: a resident Pi lives across runs, and lessons are learned as the owner writes.
  let lessons = load();
  const cwd = process.cwd();
  const url = process.env.MUSTER_INTERNAL_URL ?? process.env.META_INTERNAL_URL;
  const token = process.env.MUSTER_JOB_TOKEN ?? process.env.META_JOB_TOKEN;
  const coaching = process.env.MUSTER_COACH === '1' && !!url && !!token;
  if (!lessons.length && !coaching) return;

  const prompts: string[] = [];
  const actions = new Map<string, Action>();
  let text = '';
  let turns = 0;
  let watching = false;
  // Tool calls and replies since the last review; a quiet agent (a long test run, waiting for the owner) costs nothing.
  let fresh = 0;
  let lastWatch = Date.now();
  // Calls the coach looked at, with the note that stopped them.
  const looked = new Map<string, string>();
  let given = 0;

  const digest = (compacted = false) => ({
    task: prompts[0] ?? '',
    latest: prompts.at(-1),
    actions: [...actions.values()].slice(-20),
    text,
    compacted,
    turns,
  });
  const post = (route: string, body: unknown, ms: number) =>
    fetch(url + route, {
      method: 'POST',
      headers: {'content-type': 'application/json', authorization: 'Bearer ' + token},
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    }).then(response => (response.ok ? response.json() : {}));

  /** A background review; the agent keeps working, and a note reaches it between steps. */
  const watch = (compacted = false) => {
    if (!coaching || watching) return;
    watching = true;
    fresh = 0;
    lastWatch = Date.now();
    void post('/internal/coach/watch', {digest: digest(compacted)}, 120_000)
      .then((reply: any) => {
        if (!reply?.note) return;
        given++;
        // Marks where the note reached the agent, so the coach can judge later whether it was followed.
        actions.set('coach-' + reply.id, {tool: 'coach', args: '', coach: String(reply.id ?? '')});
        const message = {customType: 'muster-coach', content: coachText(reply.note, reply.why, "Your call: skip it if it doesn't help your goal."), display: true};
        try {
          pi.sendMessage(message, {deliverAs: 'steer'});
        } catch {
          pi.sendMessage(message, {deliverAs: 'nextTurn'});
        }
      })
      .catch(() => {})
      .finally(() => {
        watching = false;
      });
  };

  pi.on('before_agent_start', (event: any) => {
    lessons = load();
    prompts.push(String(event.prompt ?? ''));
    const selected = lessonsFor(lessons, cwd);
    const section = lessonsSection(selected);
    if (url && token && event.systemPromptOptions?.sections)
      void post('/internal/lessons/applied', {ids: selected.map(l => l.id)}, 5000).catch(() => {});
    if (section && event.systemPromptOptions?.sections) event.systemPromptOptions.sections.owner_lessons = section;
  });

  pi.on('message_end', (event: any) => {
    const message = event.message;
    if (message?.role !== 'assistant') return;
    const said = resultText(message.content).trim();
    if (said && said !== text) {
      text = said;
      fresh++;
    }
  });

  // The review clock runs only while a session is open; it never keeps Pi alive.
  let clock: NodeJS.Timeout | undefined;
  pi.on('session_start', () => {
    if (!coaching || clock) return;
    clock = setInterval(() => {
      if (reviewDue(fresh, Date.now() - lastWatch)) watch();
    }, 5_000);
    clock.unref?.();
  });
  pi.on('session_shutdown', () => {
    if (clock) clearInterval(clock);
    clock = undefined;
  });

  pi.on('tool_result', (event: any) => {
    const action = actions.get(String(event.toolCallId));
    if (!action) return undefined;
    action.ok = !event.isError;
    action.result = short(resultText(event.content), 300);
    return undefined;
  });

  pi.on('turn_end', () => {
    turns++;
  });

  pi.on('session_compact', () => watch(true));

  // The run is over: the coach judges the notes it gave that no review got to.
  pi.on('agent_end', () => {
    if (!coaching || !given) return;
    given = 0;
    void post('/internal/coach/settle', {digest: digest()}, 120_000).catch(() => {});
  });

  pi.on('tool_call', async (event: any) => {
    const tool = String(event.toolName ?? '');
    const action: Action = {tool, args: short(event.input, 400)};
    actions.set(String(event.toolCallId ?? actions.size), action);
    fresh++;
    if (actions.size > 40) actions.delete(actions.keys().next().value!);
    if (!coaching || !flagged(tool, event.input)) return undefined;
    // The same call again means the agent weighed the coach's reason and decided to go ahead.
    const key = tool + ' ' + JSON.stringify(event.input ?? {});
    if (looked.has(key)) {
      const stoppedBy = looked.get(key);
      looked.set(key, '');
      if (stoppedBy) void post('/internal/coach/override', {id: stoppedBy}, 10_000).catch(() => {});
      return undefined;
    }
    looked.set(key, '');
    try {
      const reply: any = await post('/internal/coach/gate', {digest: digest(), call: {tool, args: short(event.input, 800)}}, GATE_WAIT_MS);
      if (reply?.reason) {
        given++;
        looked.set(key, String(reply.id ?? ''));
        action.coach = String(reply.id ?? '');
        return {block: true, reason: coachText(reply.reason, reply.why, "Paused once. If it doesn't fit, repeat the call and it runs.")};
      }
    } catch {
      // No answer in time: the call goes ahead.
    }
    return undefined;
  });
}
