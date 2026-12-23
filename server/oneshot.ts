import {spawn} from 'node:child_process';
import path from 'node:path';
import {PI_BIN, listCoreModels, piDefaults} from './pi-config.js';

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * Runs the owner's default Pi model once, with a single tool, and returns the arguments it submitted. Used for
 * background work such as grouping Inbox messages and learning lessons: no session, skills or context files.
 */
export async function askWithTool(options: {stdin?: boolean; prompt: string; system: string; extension: string; tool: string; model?:string; timeoutMs?: number; thinking?: string}) {
  const model=options.model||piDefaults().model;
  let needsExtensions = false;
  // A model that comes from an extension (such as a custom provider) needs the owner's extensions loaded.
  if (model) needsExtensions = !(await listCoreModels().catch(() => [])).some(entry => entry.id === model);
  const args = [
    '--mode', 'json', '--no-session',
    ...(needsExtensions ? [] : ['--no-extensions']),
    '--no-skills', '--no-prompt-templates', '--no-context-files',
    '-e', path.join(ROOT, options.extension),
    '--tools', options.tool,
    '--system-prompt', options.system,
    '--thinking', options.thinking ?? 'low',
    ...(model ? ['--model', model] : []),
    ...(options.stdin ? [] : ['--', options.prompt]),
  ];
  return new Promise<any>((resolve, reject) => {
    const child = spawn(PI_BIN, args, {cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe']});
    // Keep private work items out of the process list. Pi reads redirected input until EOF.
    child.stdin.on('error', () => {});
    child.stdin.end(options.stdin ? options.prompt : undefined);
    let buffer = '';
    let stderr = '';
    let submitted: any;
    let modelError = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), options.timeoutMs ?? 180_000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        let event: any;
        try {
          event = JSON.parse(line);
        } catch {
          continue;
        }
        if (event.type === 'tool_execution_start' && event.toolName === options.tool && !submitted) {
          submitted = event.args;
          child.kill('SIGTERM');
        }
        if (event.type === 'message_end' && ['error', 'aborted'].includes(event.message?.stopReason)) {
          modelError = String(event.message?.errorMessage ?? '').slice(0, 200);
        }
      }
      if (buffer.length > 4_000_000) buffer = '';
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => (stderr = (stderr + chunk).slice(-1000)));
    child.on('error', error => reject(new Error('Pi could not start: ' + error.message)));
    child.on('close', () => {
      clearTimeout(timer);
      if (submitted) resolve(submitted);
      else reject(new Error(`The model did not call ${options.tool}. ` + (modelError || stderr.trim().split('\n').at(-1) || '')));
    });
  });
}
