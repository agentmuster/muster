// Loaded into every Muster-run Pi. Puts the lessons learned from the owner in front of the agent: a short list at
// the start of each run (the ones that match the task first), and at the moment it matters, by stopping a tool
// call a lesson says to avoid, once, with the lesson as the reason. No credentials pass through this module.
import {readFileSync} from 'node:fs';
import path from 'node:path';

type Lesson = {id: string; rule: string; how?: string; scope: string; keywords: string[]; tools: {tool: string; pattern: string}[]; owner?: boolean; status: string; weight: number};

const MAX_LISTED = 25;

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
        // A pattern that does not compile never fires.
      }
    }
  }
  return undefined;
}

export default function (pi: any) {
  const lessons = load();
  if (!lessons.length) return;
  const cwd = process.cwd();
  // Each lesson stops the agent at most once per run; repeating the call means it judged the lesson does not apply.
  const stopped = new Set<string>();

  pi.on('before_agent_start', (event: any) => {
    const section = lessonsSection(lessonsFor(lessons, cwd, String(event.prompt ?? '')));
    if (section && event.systemPromptOptions?.sections) event.systemPromptOptions.sections.owner_lessons = section;
  });

  pi.on('tool_call', (event: any) => {
    const lesson = triggeredBy(lessons, cwd, String(event.toolName ?? ''), event.input);
    if (!lesson || stopped.has(lesson.id)) return undefined;
    stopped.add(lesson.id);
    const url = process.env.MUSTER_INTERNAL_URL ?? process.env.META_INTERNAL_URL;
    const token = process.env.MUSTER_JOB_TOKEN ?? process.env.META_JOB_TOKEN;
    if (url && token) {
      void fetch(url + '/internal/lesson-fired', {
        method: 'POST',
        headers: {'content-type': 'application/json', authorization: 'Bearer ' + token},
        body: JSON.stringify({id: lesson.id, tool: event.toolName}),
      }).catch(() => {});
    }
    return {
      block: true,
      reason:
        `Lesson from the owner: ${lesson.rule}${lesson.how ? ` How: ${lesson.how}` : ''} ` +
        'Do that instead. If it really does not apply here, repeat the call and it will go through.',
    };
  });
}
