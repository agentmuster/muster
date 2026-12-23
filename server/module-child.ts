// Runs one call of a Muster module in its own process. Reads one JSON request from stdin and writes
// JSON lines to stdout: progress updates, then a result or an error.
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import type {ModuleContext, MusterModule} from './module-api.js';

const write = (message: unknown) => process.stdout.write(JSON.stringify(message) + '\n');
/** Writes the last message and exits once it has left the pipe; a large result (images) would otherwise be cut off. */
const finish = (message: unknown, code: number) => {
  process.stdout.write(JSON.stringify(message) + '\n', () => process.exit(code));
};
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
const MAX_FILE_BYTES = 25 * 1024 * 1024;

let raw = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) raw += chunk;

try {
  const request = JSON.parse(raw);
  const allowed = new Set<string>(request.network ?? []);
  // Requests to the module's service carry its sign-in, unless the module sets its own Authorization header.
  const signedIn = new Set<string>(request.oauth?.hosts ?? []);
  const bearer = typeof request.oauth?.token === 'string' ? request.oauth.token : '';
  const account = typeof request.oauth?.account === 'string' ? request.oauth.account : undefined;
  delete request.oauth;
  const secrets: Record<string, string> = request.secrets ?? {};

  const ctx: ModuleContext = {
    settings: request.settings ?? {},
    secret: (key: string) => secrets[key],
    account,
    /** fetch limited to the hosts the manifest and the module's settings name; https except on loopback. */
    async fetch(url: string, init?: RequestInit) {
      let target = new URL(url);
      // Redirects are followed only to hosts the module may contact anyway.
      for (let hop = 0; hop < 4; hop++) {
        const host = target.host.toLowerCase();
        if (!allowed.has(host)) throw new Error(`This module may not contact ${host}. Add it to the manifest's network list.`);
        if (target.protocol !== 'https:' && !(target.protocol === 'http:' && LOOPBACK.has(target.hostname))) {
          throw new Error('Modules may only use https.');
        }
        const headers = new Headers(init?.headers);
        if (bearer && signedIn.has(host) && !headers.has('authorization')) headers.set('authorization', 'Bearer ' + bearer);
        const response = await fetch(target, {...init, headers, redirect: 'manual', signal: init?.signal ?? AbortSignal.timeout(30_000)});
        const location = response.headers.get('location');
        if (response.status < 300 || response.status >= 400 || !location) return response;
        target = new URL(location, target);
      }
      throw new Error('Too many redirects.');
    },
    log: (...args: unknown[]) => console.error(...args),
  };
  if ((request.connectors ?? []).includes('composio')) {
    ctx.composio = (url, options) => composio(url, options, allowed, request.work);
  }

  const loaded = await import(pathToFileURL(request.entry).href);
  const module: MusterModule = loaded.default ?? loaded;
  finish({type: 'result', data: (await call(module, request, ctx)) ?? null}, 0);
} catch (error: any) {
  finish({type: 'error', message: error?.message ?? String(error)}, 1);
}

/** Runs the requested feed, provider method, tool or action of a module. */
async function call(module: MusterModule, request: any, ctx: ModuleContext): Promise<unknown> {
  if (request.method === 'feed') {
    const feed = module.feeds?.[request.feed];
    if (!feed) throw new Error(`The module has no feed "${request.feed}".`);
    return feed.list(ctx, request.state ?? null);
  }
  if (request.method === 'provider') {
    const provider = (module.providers as Record<string, any> | undefined)?.[request.provider];
    const method = provider?.[request.action];
    if (typeof method !== 'function') throw new Error(`The module has no ${request.provider}.${request.action}.`);
    return method.call(provider, ctx, request.input ?? {});
  }
  if (request.method === 'tool') {
    const tool = module.tools?.[request.action];
    if (typeof tool !== 'function') throw new Error(`The module has no tool "${request.action}".`);
    return tool(ctx, request.input ?? {});
  }
  const action = module.actions?.[request.action];
  if (!action) throw new Error(`The module has no action "${request.action}".`);
  if (request.method === 'fields') return action.fields ? action.fields(ctx) : [];
  if (request.method === 'preview') return action.preview(ctx, request.input ?? {});
  if (request.method === 'run') return action.run(ctx, request.input ?? {}, progress => write({type: 'progress', data: progress}));
  throw new Error('Unknown method');
}

/**
 * Runs `composio proxy` and returns the API's JSON answer. With binary, the answer is a file: Composio hands back a
 * short-lived download link, which is fetched here (not by the module), so its storage host needs no manifest entry.
 */
type WorkAccess = {bin: string; home: string; env: NodeJS.ProcessEnv; account: string; toolkit: string};

async function composio(url: string, options: {toolkit: string; method?: string; body?: unknown; binary?: boolean}, allowed: Set<string>, work?: WorkAccess) {
  const answer = await composioCall(url, options, allowed, work);
  if (!options.binary) return answer;
  const link = answer?.binary_data?.url;
  if (typeof link !== 'string') {
    const reason = answer?.error?.message ?? answer?.error?.code ?? (answer?.status ? `status ${answer.status}` : 'no file in the answer');
    throw new Error(`No file from ${new URL(url).host}: ${String(reason).slice(0, 200)}`);
  }
  const target = new URL(link);
  if (target.protocol !== 'https:' && !(target.protocol === 'http:' && LOOPBACK.has(target.hostname))) throw new Error('Composio gave a non-https file link.');
  const response = await fetch(target, {signal: AbortSignal.timeout(60_000)});
  if (!response.ok) throw new Error(`Downloading the file failed with ${response.status}.`);
  const declared = Number(response.headers.get('content-length') ?? answer.binary_data.size ?? 0);
  if (declared > MAX_FILE_BYTES) throw new Error('The file is larger than 25 MB.');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) throw new Error('The file is larger than 25 MB.');
  const contentType = String(answer.binary_data.content_type ?? response.headers.get('content-type') ?? 'application/octet-stream');
  return {contentType, size: bytes.length, data: bytes.toString('base64')};
}

async function composioCall(url: string, options: {toolkit: string; method?: string; body?: unknown}, allowed: Set<string>, work?: WorkAccess) {
  const host = new URL(url).host.toLowerCase();
  if (!allowed.has(host)) throw new Error(`This module may not contact ${host}. Add it to the manifest's network list.`);
  if (!/^[a-z0-9_-]{1,60}$/.test(options.toolkit)) throw new Error('Invalid Composio toolkit name.');
  const method = (options.method ?? 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new Error('Invalid method.');
  const args = ['proxy', url, '--toolkit', options.toolkit, '--method', method];
  if (work) {
    const target = new URL(url);
    const slack = options.toolkit === 'slack';
    const batch = options.body as {requests?: {method: string; url: string}[]} | undefined;
    const teamsRead = options.toolkit === 'microsoft_teams' && method === 'POST' &&
      (target.pathname === '/v1.0/search/query' ||
        (target.pathname === '/v1.0/$batch' && Array.isArray(batch?.requests) &&
          batch.requests.every(r => r.method === 'GET' && /^\/(me|teams|chats)[/?]/.test(r.url))));
    const read = method === 'GET' && !options.body && (slack
      ? (host === 'files.slack.com' || /^\/api\/(auth\.test|search\.messages|users\.(info|conversations)|conversations\.(history|replies|info))$/.test(target.pathname))
      : /^\/v1\.0\/(me|teams|chats)(\/|$)/.test(target.pathname));
    if (work.toolkit !== options.toolkit || target.protocol !== 'https:' || target.username || target.password ||
        !(slack ? ['slack.com', 'files.slack.com'].includes(host) : host === 'graph.microsoft.com') ||
        !(read || teamsRead)) throw Error('This request is outside the connected work app.');
    args.push('--account', work.account);
  }
  if (options.body !== undefined) args.push('-H', 'Content-Type: application/json', '-d', JSON.stringify(options.body));
  return new Promise<any>((resolve, reject) => {
    const child = spawn(work?.bin || 'composio', args, {cwd: work?.home, env: work?.env, stdio: ['ignore', 'pipe', 'pipe']});
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), 90_000);
    child.stdout.on('data', chunk => (out += chunk));
    child.stderr.on('data', chunk => (err += chunk));
    child.on('error', error =>
      reject(new Error(error.message.includes('ENOENT') ? 'The Composio CLI is not installed on this desktop.' : error.message)),
    );
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const data = JSON.parse(out);
        if (data?.successful === false) {
          if (work) return reject(Error('Check the account and permissions in Work apps.'));
          const hint = /NoActiveConnection/.test(String(data.slug)) ? ` Run: composio link ${options.toolkit}` : '';
          return reject(new Error(String(data.error ?? 'Composio call failed') + hint));
        }
        if (data?.error?.code === 'InvalidAuthenticationToken') {
          return reject(new Error(`The ${options.toolkit} connection has expired. Run: composio link ${options.toolkit}`));
        }
        resolve(data);
      } catch {
        if (work) return reject(Error('Check the account and permissions in Work apps.'));
        const reason = (err || out).replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').find(line => line.trim()) ?? '';
        reject(new Error('Composio call failed' + (reason ? ': ' + reason.slice(0, 300) : '')));
      }
    });
  });
}
