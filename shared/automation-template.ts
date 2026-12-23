export type Trigger = {kind: 'every'; minutes: number} | {kind: 'daily'; at: string; weekdays?: boolean} | {kind: 'request'};

export const recipes = {
  summary: {
    name: 'Weekday work summary',
    prompt: 'Summarize unfinished work and next steps for this project. Draft a report without editing files or sending messages.',
  },
  review: {
    name: 'Review changes',
    prompt: 'Review changes in this project and draft a list of risks and missing tests. Do not edit files or contact anyone.',
  },
  request: {
    name: 'Prepare an Inbox response',
    prompt: 'Read the linked request and draft a response for review. Do not send messages or make changes.',
  },
} as const;
export type Recipe = keyof typeof recipes;

// Never attempt to redact arbitrary prompts. Only portable presets and validated schedule fields can leave the machine.
export function portableTemplate(trigger: Trigger, recipe: Recipe) {
  if (!Object.hasOwn(recipes, recipe)) throw Error('Choose a known template.');
  let schedule: Trigger;
  if (trigger?.kind === 'daily' && typeof trigger.at === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(trigger.at))
    schedule = {kind: 'daily', at: trigger.at, weekdays: trigger.weekdays === true};
  else if (trigger?.kind === 'every' && Number.isInteger(trigger.minutes) && trigger.minutes >= 5 && trigger.minutes <= 10080)
    schedule = {kind: 'every', minutes: trigger.minutes};
  else if (trigger?.kind === 'request') schedule = {kind: 'request'};
  else throw Error('Unsupported schedule.');
  return {format: 'muster-automation', version: 1, recipe, trigger: schedule};
}

export function readTemplate(text: string) {
  if (text.length > 4096) throw Error('Template too large.');
  const data = JSON.parse(text);
  if (data?.format !== 'muster-automation' || data.version !== 1 || typeof data.recipe !== 'string')
    throw Error('Expected a version 1 Muster automation template.');
  const safe = portableTemplate(data.trigger, data.recipe);
  if (
    Object.keys(data).some((key) => !Object.hasOwn(safe, key)) ||
    Object.keys(data.trigger).some((key) => !Object.hasOwn(safe.trigger, key))
  )
    throw Error('Unexpected template fields.');
  return {...recipes[safe.recipe], trigger: safe.trigger, autonomy: 'prepare' as const, enabled: false, maxRuns: 1};
}
