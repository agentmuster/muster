// Loaded into every Muster-run Pi. Puts what Muster knows about how the owner works in front of the agent:
// - at the start of each run, the lessons for this folder, the ones that match the task first;
// - a background review by Muster's coach after 3 new steps (tool calls or replies) and 20 seconds, or after a minute
//   if anything happened at all, and right after compaction, a second model that knows the
//   owner's lessons, the skills on this computer and the folder's rules; its note reaches the agent between steps;
// - before a flagged call (opening a page, pushing, deploying, or anything a lesson points at), a short look by the
//   coach, which can stop the call with a better way. A slow or failed look never stops anything. Repeating a stopped
//   call lets it through, and tells the coach its note was overridden;
// - at the end of each run, a last background check of how the coach's notes landed.
// No credentials pass through this module.
import {readFileSync} from 'node:fs';
import path from 'node:path';

type Lesson = {id: string; rule: string; how?: string; scope: string; keywords: string[]; tools: {tool: string; pattern: string}[]; owner?: boolean; status: string; weight: number};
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
/** Calls worth a look before they run, besides those a lesson points at. */
const RISKY_BASH = /\bgit\s+push\b|\bdeploy|\bkubectl\s+(apply|delete|rollout)|\bterraform\s+(apply|destroy)|\bnpm\s+publish\b|\brm\s+-[a-z]*r[a-z]*f|\bdrop\s+(table|database)\b|\bmigrate\b.*\b(prod|production)\b/i;

function load(): Lesson[] {
  const file = process.env.MUSTER_LESSONS_FILE;
  if (!file) return [];
  try {
    return JSON.parse(readFileSync(file, 'utf8')).lessons ?? [];
  } catch {
    return [];
  }
}

const inScope = (lesson: Lesson, cwd: string) => lesson.scope === 'global' || cwd === lesson.scope || cwd.startsWith(lesson.scope + path.sep);

/** Lessons that match the task come first, then the owner's, then the best supported. */
export function lessonsFor(all: Lesson[], cwd: string, prompt: string) {
  const text = prompt.toLowerCase();
  const scoped = all.filter(lesson => inScope(lesson, cwd));
  const relevant = (lesson: Lesson) => lesson.keywords.some(keyword => keyword && text.includes(keyword));
  return scoped
    .map(lesson => ({lesson, relevant: relevant(lesson)}))
    .sort((a, b) => Number(b.relevant) - Number(a.relevant) || Number(!!b.lesson.owner) - Number(!!a.lesson.owner) || b.lesson.weight - a.lesson.weight)
    .slice(0, MAX_LISTED);
}

export function lessonsSection(list: {lesson: Lesson; relevant: boolean}[]) {
  if (!list.length) return '';
  return [
    'Lessons learned from how the owner works. Follow them unless the owner says otherwise in this conversation.',
    ...list.map(({lesson, relevant}) => `- ${relevant ? '(relevant to this task) ' : ''}${lesson.rule}${lesson.how ? ` How: ${lesson.how}` : ''}`),
  ].join('\n');
}

/** The first lesson whose tool trigger matches this call. */
export function triggeredBy(all: Lesson[], cwd: string, tool: string, input: unknown) {
  const args = JSON.stringify(input ?? {});
  for (const lesson of all) {
    if (!inScope(lesson, cwd)) continue;
    for (const trigger of lesson.tools ?? []) {
      if (trigger.tool !== tool) continue;
      try {
        if (new RegExp(trigger.pattern, 'i').test(args)) return lesson;
      } catch {
        // A pattern that does not compile never matches.
      }
    }
  }
  return undefined;
}

/** Whether a call gets the coach's look before it runs. */
export function flagged(lessons: Lesson[], cwd: string, tool: string, input: any) {
  if (triggeredBy(lessons, cwd, tool, input)) return true;
  if (tool === 'browseros') return ['open', 'navigate'].includes(String(input?.action));
  if (tool === 'bash') return RISKY_BASH.test(String(input?.command ?? ''));
  return false;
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
        const message = {customType: 'muster-coach', content: `Coach (from Muster, based on the owner's lessons, skills and rules): ${reply.note}`, display: true};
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
    const section = lessonsSection(lessonsFor(lessons, cwd, String(event.prompt ?? '')));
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
    if (!coaching || !flagged(lessons, cwd, tool, event.input)) return undefined;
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
        return {block: true, reason: `Coach (from Muster, based on the owner's lessons, skills and rules): ${reply.reason} If this really does not apply, repeat the call and it will go through.`};
      }
    } catch {
      // No answer in time: the call goes ahead.
    }
    return undefined;
  });
}
