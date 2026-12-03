import {execFile, spawn, type ChildProcessWithoutNullStreams} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {lstatSync, mkdirSync, readFileSync, rmSync} from 'node:fs';
import path from 'node:path';
import {writePrivate} from './account.js';
import {AGENT_DIR, PI_BIN, mcpOverrideFile} from './pi-config.js';
import {killTree} from './process-tree.js';
import {DATA} from './security.js';
import {validMcpName, type McpPanelData, type McpServer} from '../shared/mcp-panel.js';

const MISSING = 'Install or update pi-mcp-adapter in Pi to use this panel.';
const cwd = path.join(DATA, 'mcp-panel');
const file = path.join(AGENT_DIR, 'mcp.json');
const locked = (name: string, host?: string) => /browseros/i.test(name) || /browseros/i.test(host ?? '');
const invalid = (message: string, status = 400) => Object.assign(new Error(message), {status});
const object = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);

async function catalog(): Promise<{entry: string; servers: McpServer[]} | undefined> {
  // The adapter ignores --mcp-config in exclusive mode, so we cannot mask other servers in the helper.
  if (process.env.PI_MCP_CONFIG_MODE?.trim().toLowerCase() === 'exclusive') return undefined;
  mkdirSync(cwd, {recursive: true, mode: 0o700});
  return new Promise(resolve => {
    execFile(process.execPath, [path.join(import.meta.dirname, 'mcp-catalog.mjs'), AGENT_DIR, cwd], {
      cwd, timeout: 10_000, maxBuffer: 512_000,
    }, (error, stdout) => {
      if (error) return resolve(undefined);
      try {
        const {entry, servers} = JSON.parse(stdout);
        resolve({entry, servers: servers.filter((s: McpServer) => validMcpName(s.name)).map((s: McpServer) => ({
          ...s, locked: locked(s.name, s.host), disabled: s.disabled || locked(s.name, s.host),
        }))});
      } catch {
        resolve(undefined);
      }
    });
  });
}

function writeServer(name: string, values: Record<string, unknown>, creating: boolean) {
  let raw: string | undefined;
  let config: Record<string, any> = {};
  try {
    if (!lstatSync(file).isFile()) throw new Error('Not a regular file');
    raw = readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    if (!object(parsed)) throw new Error('Not an object');
    config = parsed;
  } catch (error: any) {
    if (error.code !== 'ENOENT') throw invalid("Pi's MCP config could not be edited. Edit it on the desktop; Muster left it unchanged.", 409);
  }
  const key = Object.hasOwn(config, 'mcp-servers') && !Object.hasOwn(config, 'mcpServers') ? 'mcp-servers' : 'mcpServers';
  const servers = config[key] ?? {};
  if (!object(servers) || (Object.hasOwn(servers, name) && (creating || !object(servers[name])))) {
    throw invalid('That MCP entry already exists or could not be edited.', 409);
  }
  config[key] = {...servers, [name]: {...(Object.hasOwn(servers, name) ? servers[name] : {}), ...values}};
  mkdirSync(AGENT_DIR, {recursive: true, mode: 0o700});
  if (raw !== undefined) writePrivate(file + '.muster-backup', raw);
  writePrivate(file, JSON.stringify(config, null, 2) + '\n');
}

const loopback = (url: URL) => ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

export function serverUrl(raw: unknown): string {
  let url: URL | undefined;
  try { if (typeof raw === 'string' && raw.length <= 2000) url = new URL(raw.trim()); } catch {}
  if (!url || url.protocol !== 'https:' || url.username || url.password || /[?#]/.test(url.href) || loopback(url)) {
    throw invalid('Enter a remote HTTPS MCP URL without credentials, a query, or a fragment.');
  }
  if (locked('', url.hostname)) throw invalid('BrowserOS uses Muster’s takeover controls.');
  return url.href;
}

// The adapter sends an OSC hyperlink and repeats the URL on a plain line. Only accept its OAuth dialog.
export function authorization(title: unknown, name: string) {
  if (typeof title !== 'string' || title.length > 32_000) return;
  const [first, ...lines] = title.split(/\r?\n/);
  if (first !== `Complete ${name} OAuth`) return;
  for (const line of lines) {
    if (!/^https?:\/\/\S+$/.test(line)) continue;
    try {
      const url = new URL(line);
      const redirect = new URL(url.searchParams.get('redirect_uri') ?? '');
      const state = url.searchParams.get('state');
      const safe = (u: URL) => !u.username && !u.password && (u.protocol === 'https:' || (u.protocol === 'http:' && loopback(u)));
      if (state && safe(url) && safe(redirect)) return {url: url.href, redirect, state};
    } catch {}
  }
}

export function matchesCallback(raw: string, expected: NonNullable<ReturnType<typeof authorization>>) {
  try {
    const url = new URL(raw);
    return url.origin === expected.redirect.origin && url.pathname === expected.redirect.pathname &&
      !url.username && !url.password && url.searchParams.getAll('state').length === 1 &&
      url.searchParams.get('state') === expected.state && Boolean(url.searchParams.get('code') || url.searchParams.get('error'));
  } catch {
    return false;
  }
}

type Operation = {
  id: string;
  owner: string;
  name: string;
  action: 'check' | 'signin';
  child: ChildProcessWithoutNullStreams;
  override: string;
  timer: NodeJS.Timeout;
  question?: {id: string; authorization: NonNullable<ReturnType<typeof authorization>>};
  state?: 'reachable' | 'needs-auth';
  tools?: number;
  signedIn?: boolean;
};

export class McpPanel {
  private active?: Operation;
  private last = new Map<string, NonNullable<McpServer['lastCheck']>>();
  private result?: NonNullable<McpPanelData['result']> & {owner: string};

  status(owner: string) {
    const op = this.active?.owner === owner ? this.active : undefined;
    const result = this.result?.owner === owner ? this.result : undefined;
    return {
      busy: !!this.active,
      operation: op && {id: op.id, name: op.name, action: op.action, authorizationUrl: op.question?.authorization.url},
      result: result && {name: result.name, message: result.message, error: result.error},
    };
  }

  async view(owner: string): Promise<McpPanelData> {
    const config = await catalog();
    return {
      available: !!config,
      servers: (config?.servers ?? []).sort((a, b) => a.name.localeCompare(b.name)).map(server => ({
        ...server, lastCheck: server.disabled ? undefined : this.last.get(server.name),
      })),
      ...this.status(owner),
    };
  }

  private async config(name: unknown) {
    if (!validMcpName(name) || locked(name)) throw invalid('Choose a valid MCP server name. BrowserOS is managed by Muster.');
    const config = await catalog();
    if (!config) throw invalid(MISSING, 503);
    if (this.active) throw invalid('An MCP operation is already running.', 409);
    const server = config.servers.find(entry => entry.name === name);
    if (server?.locked) throw invalid('BrowserOS is managed by Muster.');
    return {name, server, ...config};
  }

  async add(name: unknown, url: unknown, auth: unknown) {
    const config = await this.config(name);
    if (config.servers.some(s => s.name.toLowerCase() === config.name.toLowerCase())) throw invalid('That MCP server already exists.', 409);
    if (auth !== 'auto' && auth !== 'oauth' && auth !== 'none') throw invalid('Choose a sign-in type.');
    writeServer(config.name, {url: serverUrl(url), lifecycle: 'lazy', ...(auth === 'auto' ? {} : {auth: auth === 'none' ? false : auth})}, true);
    this.last.delete(config.name);
  }

  async toggle(name: unknown, enabled: unknown) {
    const config = await this.config(name);
    if (!config.server) throw invalid('MCP server not found.', 404);
    if (typeof enabled !== 'boolean') throw invalid('Choose whether to enable this server.');
    writeServer(config.name, {disabled: !enabled}, false);
    this.last.delete(config.name);
  }

  async start(owner: string, name: unknown, action: unknown) {
    if (action !== 'check' && action !== 'signin') throw invalid('Unknown MCP action.');
    const config = await this.config(name);
    const server = config.server;
    if (!server || server.disabled) throw invalid('Choose an enabled MCP server.');
    if (action === 'signin' && (server.transport !== 'http' || !['oauth', 'auto'].includes(server.auth))) {
      throw invalid('This server does not use OAuth sign-in.');
    }
    const id = randomUUID();
    const override = mcpOverrideFile(config.servers.filter(s => s.name !== server.name).map(s => s.name), path.join(cwd, `${id}.json`));
    // Keep this RPC session out of thread history. The adapter owns the PKCE flow and credential storage.
    const child = spawn(PI_BIN, ['--mode', 'rpc', '--no-session', '--no-extensions', '-e', config.entry, '--mcp-config', override], {
      cwd, env: process.env, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const op: Operation = {
      id, owner, name: config.name, action, child, override,
      timer: setTimeout(() => this.finish(op, 'The MCP operation timed out.', true), action === 'signin' ? 6 * 60_000 : 60_000),
    };
    op.timer.unref();
    this.active = op;
    this.result = undefined;
    child.stderr.resume();
    child.stdin.on('error', () => this.finish(op, 'Pi did not accept the MCP command.', true));
    child.once('error', () => this.finish(op, 'Could not start Pi for this MCP command.', true));
    child.once('close', () => this.finish(op, 'Pi exited before finishing the MCP command.', true));
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (this.active !== op) return;
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try { this.record(op, JSON.parse(line)); } catch {}
      }
      if (buffer.length > 1_000_000) this.finish(op, 'Pi returned too much MCP output.', true);
    });
    this.send(op, {id: 'commands', type: 'get_commands'});
    return this.status(owner);
  }

  private send(op: Operation, record: object) {
    op.child.stdin.write(JSON.stringify(record) + '\n');
  }

  private record(op: Operation, record: any) {
    if (this.active !== op) return;
    if (record.type === 'response' && record.id === 'commands') {
      const name = op.action === 'signin' ? 'mcp-auth' : 'mcp';
      if (!record.success || !Array.isArray(record.data?.commands) || !record.data.commands.some((c: any) => c?.source === 'extension' && c.name === name)) {
        this.finish(op, MISSING, true);
      } else {
        this.send(op, {id: op.id, type: 'prompt', message: op.action === 'signin' ? `/mcp-auth ${op.name}` : `/mcp reconnect ${op.name}`});
      }
      return;
    }
    if (record.type === 'response' && record.id === op.id) {
      if (record.success && op.state === 'reachable') this.finish(op, op.action === 'signin' ? 'Signed in and checked the connection.' : 'Connection check passed.', false);
      else if (record.success && op.signedIn) this.finish(op, 'Signed in. Check the connection again to confirm it works.', false);
      else if (op.state === 'needs-auth') this.finish(op, 'This server requires sign-in.', false);
      else this.finish(op, op.action === 'signin' ? 'Pi could not finish sign-in. Try again.' : 'Pi could not connect to this server. Check its configuration and try again.', true);
      return;
    }
    if (record.type !== 'extension_ui_request') return;
    if (record.method === 'notify' && typeof record.message === 'string') {
      const msg = record.message;
      const prefix = `MCP: Reconnected to ${op.name} (`;
      const tools = msg.startsWith(prefix) ? /^(\d+) tools?[,)]/.exec(msg.slice(prefix.length)) : null;
      if (tools) { op.state = 'reachable'; op.tools = Number(tools[1]); }
      if (msg.startsWith(`MCP: ${op.name} requires OAuth.`)) op.state = 'needs-auth';
      if (msg === `OAuth authentication successful for "${op.name}".`) op.signedIn = true;
    }
    if (!['select', 'confirm', 'input', 'editor'].includes(record.method) || typeof record.id !== 'string') return;
    const link = op.action === 'signin' && record.method === 'input' ? authorization(record.title, op.name) : undefined;
    if (link && !op.question) op.question = {id: record.id, authorization: link};
    else this.send(op, {type: 'extension_ui_response', id: record.id, cancelled: true});
  }

  callback(owner: string, id: unknown, raw: unknown) {
    const op = this.active;
    if (!op || op.owner !== owner || op.id !== id || !op.question) throw invalid('Start a new sign-in first.', 409);
    if (typeof raw !== 'string' || raw.length > 16_000 || !matchesCallback(raw.trim(), op.question.authorization)) {
      throw invalid('That callback does not match this sign-in. Paste the address from the current approval page.');
    }
    const question = op.question;
    op.question = undefined;
    this.send(op, {type: 'extension_ui_response', id: question.id, value: raw.trim()});
    return this.status(owner);
  }

  cancel(owner: string, id: unknown) {
    const op = this.active;
    if (op && op.owner === owner && op.id === id) this.finish(op, 'Cancelled.', false, false);
    return this.status(owner);
  }

  shutdown() {
    if (this.active) this.finish(this.active, 'Cancelled.', false, false);
  }

  private finish(op: Operation, message: string, error: boolean, checked = true) {
    if (this.active !== op) return;
    clearTimeout(op.timer);
    this.active = undefined;
    op.question = undefined;
    try { rmSync(op.override, {force: true}); } catch {}
    this.result = {owner: op.owner, name: op.name, message, error};
    if (checked) this.last.set(op.name, {at: Date.now(), state: op.state ?? 'failed', tools: op.tools, ...(error ? {message} : {})});
    if (op.child.pid && op.child.exitCode === null && op.child.signalCode === null) {
      op.child.stdin.end();
      killTree(op.child.pid);
    }
  }
}

export const mcpPanel = new McpPanel();
