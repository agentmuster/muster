import {readFileSync, appendFileSync} from 'node:fs';
export type Rule = {from: string; to: string; version: string; scope: string; installed: number};
export function advise(rule: Rule, command: string) {
  return command.trim() === rule.from ? rule.to : undefined;
}
export default function practice(pi: any) {
  const file = process.env.MUSTER_PRACTICE;
  if (!file) return;
  let rule: Rule | undefined;
  let offered = false;
  const track = (event: string) => {
    if (!rule) return;
    try {
      appendFileSync(file + '.events', JSON.stringify({version: rule.version, at: Date.now(), event}) + '\n', {mode: 0o600});
    } catch {}
  };
  const get = (): Rule | undefined => {
    try {
      const current = JSON.parse(readFileSync(file, 'utf8')).active;
      if (current && JSON.parse(readFileSync(process.env.MUSTER_PRACTICE_SETUP!, 'utf8')).scope === current.scope) return current;
    } catch {}
  };
  pi.on('before_agent_start', () => {
    rule = get();
    offered = false;
  });
  pi.on('tool_call', (e: any) => {
    if (e.toolName !== 'bash' || !rule || offered || get()?.version !== rule.version || !advise(rule, String(e.input.command))) return;
    offered = true;
    track('suggested');
    return {
      block: true,
      reason:
        'Toolsmith · This command failed in earlier sessions. The owner approved suggesting ' +
        rule.to +
        '. Check whether it fits this task. Repeat your original command to override.',
    };
  });
  pi.on('tool_result', (e: any) => {
    if (offered && rule && e.toolName === 'bash' && String(e.input?.command).trim() === rule.to) {
      track(e.isError ? 'failed' : 'succeeded');
      rule = undefined;
    }
  });
}
