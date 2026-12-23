// Interactive sign-in is bound to the initiating local owner session. Never persist prompts,
// browser URLs, codes or answers in Muster. Pi and Claude own the credential stores.
import {execFile, spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {writePrivate} from './account.js';
import {activatePi, AGENT_DIR, chooseDefault, clearModelCache, listModels, piDefaults, PI_BIN} from './pi-config.js';
import {installed, npmInstall, piPackage, preparePi} from './pi-install.js';
import {DATA} from './security.js';

const execute = promisify(execFile);
const claudeDir = path.join(DATA, 'claude-client');
function findClaude() {
  const paths = [
    ...(process.env.PATH || '').split(path.delimiter),
    path.join(process.env.HOME!, '.local/bin'),
    path.join(claudeDir, 'node_modules/.bin'),
  ];
  return paths
    .filter(p => path.isAbsolute(p))
    .map(p => path.join(p, 'claude'))
    .find(file => existsSync(file));
}
type Prompt = {id: string; type: string; message: string; options?: {id: string; label: string}[]};
type Login = {
  owner: string;
  id: string;
  provider: string;
  controller: AbortController;
  expiresAt: number;
  state: 'waiting' | 'done' | 'failed' | 'expired';
  url?: string;
  code?: string;
  prompt?: Prompt;
  answer?: (v: string) => void;
  timer?: NodeJS.Timeout;
  message?: string;
};
let login: Login | undefined;
const loginLifetime = 5 * 60_000;

// A desktop reconnect replaces its session. A prompt owned by a revoked session
// can never be answered again. Drop it before a replacement client can sign in.
export function revokeConnection(owner: string) {
  if (!login || login.owner !== owner) return;
  const previous = login;
  login = undefined;
  clearTimeout(previous.timer);
  previous.controller.abort();
}
function expireLogin(flow: Login) {
  if (login !== flow || flow.state !== 'waiting') return;
  flow.state = 'expired';
  flow.message = 'Sign-in expired. Start again when you’re ready.';
  flow.url = flow.code = flow.prompt = flow.answer = undefined;
  clearTimeout(flow.timer);
  flow.controller.abort();
}
function checkLoginDeadline() {
  // A laptop may have been asleep when the timer was due.
  if (login && Date.now() >= login.expiresAt) expireLogin(login);
}
let installing = false,
  progress = '',
  failure = '';
const verified = new Set<string>();
function https(url: string) {
  const value = new URL(url);
  if (value.protocol !== 'https:' || value.username || value.password) throw Error('Invalid authorization URL');
  return value.href;
}
type Checks = {python: string; terminal: boolean; checking: boolean};
let checks: Checks | undefined;
// Loading the bundled search libraries on first launch can take several seconds.
// Keep the poll and sign-in endpoints responsive while a single probe runs.
function dependencyStatus() {
  if (!checks) {
    const pending: Checks = {python: '', terminal: false, checking: true};
    checks = pending;
    void checkDependencies().then(
      result => Object.assign(pending, result, {checking: false}),
      () => {
        pending.checking = false;
      },
    );
  }
  return checks;
}
async function checkDependencies() {
  const python = execute(
    process.env.PYTHON || 'python3',
    ['-B', '-c', 'import platform,sqlite3,numpy,sklearn;print(platform.python_version())'],
    {timeout: 30000},
  )
    .then(({stdout}) => stdout.trim())
    .catch(() => '');
  const terminal = execute(
    process.execPath,
    ['-e', "require('node-pty').spawn('/usr/bin/true',[],{}).onExit(({exitCode})=>process.exit(exitCode))"],
    {cwd: path.resolve(import.meta.dirname, '..'), timeout: 10000},
  ).then(
    () => true,
    () => false,
  );
  return {python: await python, terminal: await terminal};
}
export async function runtimeStatus(owner: string) {
  const record = installed(DATA);
  const dependencies = dependencyStatus();
  checkLoginDeadline();
  const active = login?.owner === owner ? login : undefined;
  return {
    external: process.env.MUSTER_EXISTING_PI === '1' && !record,
    node: process.version,
    ...dependencies,
    installing,
    progress,
    failure,
    versions: record?.versions,
    fallback: !!record?.fallback || progress.startsWith('Using previous'),
    claude: !!findClaude(),
    model: piDefaults().model,
    verified: [...verified],
    otherLoginSeconds:
      !active && login?.state === 'waiting' ? Math.max(1, Math.ceil((login.expiresAt - Date.now()) / 1000)) : undefined,
    login: active && {
      id: active.id,
      provider: active.provider,
      state: active.state,
      url: active.url,
      code: active.code,
      prompt: active.prompt,
      message: active.message,
    },
  };
}
let runtime: Promise<any> | undefined;
function sdk() {
  const install = installed(DATA);
  if (!install) throw Error('Install the managed Pi runtime first.');
  const entry = path.join(install.folder, 'node_modules', piPackage, 'dist/index.js');
  return (runtime ??= import(pathToFileURL(entry).href).then(({ModelRuntime}) =>
    ModelRuntime.create({
      authPath: path.join(AGENT_DIR, 'auth.json'),
      modelsPath: null,
      // Pi populates hasConfiguredAuth during its first availability refresh.
      // Load saved accounts from disk after a restart without requesting a remote catalog.
      refreshOnCreate: true,
      allowModelNetwork: false,
    }),
  ));
}
export async function providers() {
  if (!installed(DATA)) return [];
  const engine = await sdk();
  return engine
    .getProviders()
    .map((p: any) => ({
      id: p.id,
      name: p.name || p.id,
      oauth: !!p.auth?.oauth?.login,
      key: !!p.auth?.apiKey?.login,
      configured: !!engine.hasConfiguredAuth(p.id),
    }))
    .filter((p: any) => p.oauth || p.key);
}
function deviceId() {
  const file = path.join(DATA, 'pi-device-id');
  if (!existsSync(file)) writePrivate(file, randomUUID());
  return readFileSync(file, 'utf8').trim();
}
function interactive(flow: Login) {
  return {
    signal: flow.controller.signal,
    notify(event: any) {
      if (event.type === 'auth_url') flow.url = https(event.url);
      if (event.type === 'device_code') {
        flow.url = https(event.verificationUri);
        flow.code = event.userCode;
      }
    },
    prompt(p: any) {
      return new Promise<string>((resolve, reject) => {
        const id = randomUUID();
        const cancel = () => {
          if (flow.prompt?.id === id) {
            flow.prompt = undefined;
            flow.answer = undefined;
          }
          reject(Error('Cancelled'));
        };
        if (flow.controller.signal.aborted || p.signal?.aborted) return cancel();
        flow.prompt = {id, type: p.type, message: p.message, options: p.options?.map(({id, label}: any) => ({id, label}))};
        flow.answer = value => {
          if (p.type === 'select' && !p.options.some((x: any) => x.id === value)) throw Error('Select a listed method.');
          flow.prompt = undefined;
          flow.answer = undefined;
          resolve(value);
        };
        p.signal?.addEventListener('abort', cancel, {once: true});
        flow.controller.signal.addEventListener('abort', cancel, {once: true});
      });
    },
  };
}
async function connectClaude(flow: Login, install: boolean) {
  let cli = findClaude();
  if (!cli && install) {
    flow.message = 'Installing the official Claude Code client';
    await npmInstall(claudeDir, ['@anthropic-ai/claude-code@latest']);
    const installer = path.join(claudeDir, 'node_modules/@anthropic-ai/claude-code/install.cjs');
    if (existsSync(installer)) await execute(process.execPath, [installer], {cwd: path.dirname(installer), timeout: 60000});
    cli = findClaude();
  }
  if (!cli || flow.controller.signal.aborted) throw Error();
  flow.message = 'Finish signing in with Claude Code in your browser.';
  await new Promise<void>((resolve, reject) => {
    const child = spawn(cli!, ['auth', 'login'], {signal: flow.controller.signal, stdio: ['ignore', 'pipe', 'pipe'], cwd: DATA});
    let buffer = '';
    const read = (piece: Buffer) => {
      buffer = (buffer + piece.toString()).slice(-8192);
      const value = buffer.match(/https:\/\/(?:[a-z0-9.-]+\.)?(?:claude\.ai|claude\.com|anthropic\.com)\/[^\s\x1b]+/i)?.[0];
      if (value) flow.url = value;
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('error', reject);
    child.once('close', code => (code === 0 ? resolve() : reject(Error())));
  });
  await execute(cli, ['auth', 'status'], {timeout: 15000, cwd: DATA});
}
async function signIn(flow: Login, method: string, install: boolean) {
  try {
    if (flow.provider === 'claude-bridge') await connectClaude(flow, install);
    else {
      const engine = await sdk();
      flow.controller.signal.throwIfAborted();
      const entry = engine.getProvider(flow.provider);
      if (!(method === 'oauth' ? entry?.auth?.oauth?.login : method === 'api_key' && entry?.auth?.apiKey?.login)) throw Error();
      await engine.login(flow.provider, method, interactive(flow), {getDeviceId: deviceId, agentName: 'Muster'});
    }
    if (flow.controller.signal.aborted) return;
    clearModelCache();
    for (const key of verified) if (key.startsWith(flow.provider + '/')) verified.delete(key);
    flow.state = 'done';
    flow.message = 'Sign-in saved. Choose a model to test it.';
  } catch {
    if (flow.controller.signal.aborted) return;
    flow.state = 'failed';
    flow.message = 'Sign-in could not finish. Check your account or connection and retry.';
  } finally {
    clearTimeout(flow.timer);
    flow.url = flow.code = flow.prompt = flow.answer = undefined;
  }
}
export async function connectionAction(owner: string, body: any) {
  checkLoginDeadline();
  const {action, provider, model} = body || {};
  if (action === 'install') {
    if (login?.state === 'waiting') throw Error('Complete or cancel sign-in before updating Pi.');
    if (!installing) {
      installing = true;
      failure = '';
      if (!checks?.checking) checks = undefined;
      void preparePi(DATA, msg => (progress = msg), body.offline === true)
        .then(result => {
          activatePi(result.bin);
          runtime = undefined;
          verified.clear();
          progress = result.fallback ? 'Using previous or bundled version. Retry to check for updates.' : 'Verified';
        })
        .catch(() => (failure = 'Installation failed. Check your network and retry, or use the bundled version.'))
        .finally(() => (installing = false));
    }
  } else if (action === 'connect') {
    if (installing) throw Error('Wait for the Pi installation to finish.');
    // A competing window receives only the remaining wait, never the other
    // session's URL, code or controls. Polling clears the notice automatically.
    if (login?.state === 'waiting') return runtimeStatus(owner);
    if (typeof provider !== 'string' || provider.length > 100) throw Error('Select a provider.');
    const flow: Login = {
      owner,
      id: randomUUID(),
      provider,
      controller: new AbortController(),
      expiresAt: Date.now() + loginLifetime,
      state: 'waiting',
    };
    login = flow;
    flow.timer = setTimeout(() => expireLogin(flow), loginLifetime).unref();
    void signIn(flow, body.method, body.installClaude === true);
  } else if (action === 'cancel' || action === 'answer') {
    if (!login || login.state !== 'waiting' || login.owner !== owner || login.id !== body.id) throw Error('Sign-in expired.');
    if (action === 'cancel') {
      revokeConnection(owner);
    } else {
      if (
        !login.answer ||
        login.prompt?.id !== body.prompt ||
        typeof body.value !== 'string' ||
        !body.value.trim() ||
        body.value.length > 8192 ||
        body.value.trim().startsWith('!')
      )
        throw Error('Check the answer and retry.');
      login.answer(body.value.trim());
    }
  } else if (action === 'test' || action === 'default') {
    if (!(await listModels()).some(x => x.id === model)) throw Error('Select an available model.');
    if (action === 'default') chooseDefault(model);
    else {
      const args = [
        '--mode',
        'text',
        '--no-session',
        '--no-tools',
        '--no-context-files',
        '--no-skills',
        '--no-prompt-templates',
        '--model',
        model,
        '-p',
        'Reply with only the word READY.',
      ];
      try {
        const pending = execute(PI_BIN, args, {timeout: 75000, cwd: DATA, maxBuffer: 1_000_000});
        // Pi waits for EOF from a non-interactive caller even with an explicit prompt.
        pending.child.stdin?.end();
        const {stdout} = await pending;
        if (!/\bREADY\b/i.test(stdout)) throw Error();
        verified.add(model);
      } catch {
        verified.delete(model);
        throw Error('The model did not return a valid test reply. Check sign-in, access or quota and retry.');
      }
    }
  } else throw Error('Unknown connection action.');
  return runtimeStatus(owner);
}
