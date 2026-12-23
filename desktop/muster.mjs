// Finds the local Muster, signs in with the desktop key from its data folder, and reads what needs the owner.
// No Electron here, so it can be tested with plain Node.
import {existsSync, readFileSync} from 'node:fs';
import os from 'node:os';
import {createHmac, randomBytes} from 'node:crypto';
import path from 'node:path';

const ACTIVE = ['running', 'preparing', 'paused'];

/** KEY=value lines of an .env file; a missing file is empty. */
export function readEnvFile(file) {
  const values = {};
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (match) values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  } catch {}
  return values;
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

const expand = (value, home) => (value.startsWith('~/') ? path.join(home, value.slice(2)) : value);

/**
 * Where Muster is: ~/.config/muster/desktop.json ({url, port, dataDir, serviceLabel}) wins, then the installer's
 * ~/.muster/.env, then the defaults. The data folder is chosen the way the server chooses it.
 */
export function locate(home = os.homedir()) {
  const config = readJson(path.join(home, '.config/muster/desktop.json'));
  const env = readEnvFile(
    path.join(config.installDir ? expand(config.installDir, home) : path.join(home, '.muster'), '.env'),
  );
  const port = config.port ?? env.PORT ?? '47831';
  const url = (config.url ?? `http://127.0.0.1:${port}`).replace(/\/+$/, '');
  let dataDir = config.dataDir ?? env.MUSTER_DATA_DIR ?? env.META_DATA_DIR;
  if (dataDir) dataDir = expand(dataDir, home);
  else {
    const current = path.join(home, '.local/share/muster');
    const legacy = path.join(home, '.local/share/meta-agent');
    dataDir = !existsSync(current) && existsSync(legacy) ? legacy : current;
  }
  const serviceLabel = config.serviceLabel ?? 'io.agentmuster.muster';
  return {url, dataDir, serviceLabel, plist: path.join(home, 'Library/LaunchAgents', serviceLabel + '.plist')};
}

export class MusterClient {
  constructor(where, fetchImpl = fetch) {
    this.where = where;
    this.fetch = fetchImpl;
    /** The session token; the window gets the same one as its cookie. */
    this.token = undefined;
    this.onToken = () => {};
  }

  async health() {
    try {
      // Prove this listener belongs to our data directory before sharing a desktop credential.
      const nonce = randomBytes(24).toString('hex');
      const response = await this.fetch(this.where.url + '/api/health?challenge=' + nonce, {
        signal: AbortSignal.timeout(3000), redirect: 'error',
      });
      const info = await response.json();
      if (!response.ok || info?.ok !== true || info.service !== 'muster' || info.protocol !== 1 ||
          typeof info.version !== 'string' || !info.version) return false;
      const key = readFileSync(path.join(this.where.dataDir, 'desktop-key'), 'utf8').trim();
      const proof = createHmac('sha256', key).update('muster/1/' + info.version + '/' + nonce).digest('hex');
      if (!key || proof !== info.proof) return false;
      this.version = info.version;
      return true;
    } catch {
      return false;
    }
  }

  // Opening the window and polling the menu can coincide on launch. Issue only one cookie.
  signIn() {
    if (!this.signingIn)
      this.signingIn = this.createSession().finally(() => {
        this.signingIn = undefined;
      });
    return this.signingIn;
  }

  async createSession() {
    const keyFile = path.join(this.where.dataDir, 'desktop-key');
    if (!existsSync(keyFile))
      throw Object.assign(new Error(`No desktop key in ${this.where.dataDir}. Update Muster, then try again.`), {
        code: 'NO_KEY',
      });
    if (!(await this.health())) throw Object.assign(new Error('Muster could not verify the service version and data folder. Check the port or update the service.'), {code: 'INCOMPATIBLE'});
    const key = readFileSync(keyFile, 'utf8').trim();
    const response = await this.fetch(this.where.url + '/api/desktop/session', {
      method: 'POST', redirect: 'error',
      headers: {origin: this.where.url, authorization: 'Bearer ' + key, 'content-type': 'application/json'},
      body: '{}',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404)
      throw Object.assign(new Error('This Muster is too old for the desktop app. Update it, then try again.'), {
        code: 'OLD',
      });
    if (!response.ok)
      throw Object.assign(
        new Error((await response.json().catch(() => ({}))).error || `Sign-in failed (${response.status})`),
        {code: 'SIGN_IN'},
      );
    const {token} = await response.json();
    await this.onToken(token);
    this.token = token;
    return token;
  }

  /** GET an API route as the owner, signing in again once if the sign-in has ended. */
  async get(route) {
    if (!this.token) await this.signIn();
    let response = await this.request(route);
    if (response.status === 401) {
      await this.signIn();
      response = await this.request(route);
    }
    if (!response.ok) throw new Error(`${route}: ${response.status}`);
    return response.json();
  }

  request(route) {
    return this.fetch(this.where.url + '/api' + route, {
      headers: {cookie: 'meta_session=' + this.token},
      signal: AbortSignal.timeout(5000),
    });
  }
}

/** Threads that started needing the owner since the last look. The first look only records what is waiting. */
export function newlyWaiting(previous, threads) {
  const next = new Map();
  for (const thread of threads) if (thread.attention) next.set(thread.id, thread.attention.at);
  const fresh = previous
    ? threads.filter((thread) => thread.attention && previous.get(thread.id) !== thread.attention.at)
    : [];
  return {next, fresh};
}

/** Threads with a reply or background work running, which a restart would stop. */
export const running = (threads) =>
  threads.filter((thread) => ACTIVE.includes(thread.run?.status) || thread.background?.active > 0);

// The only renderer resources that can be read from the app bundle.
const assets = new Map([
  ['/__muster/', ['ui/index.html', 'text/html; charset=utf-8']],
  ['/__muster/workspace.js', ['renderer/workspace.js', 'text/javascript; charset=utf-8']],
  ['/__muster/workspace.css', ['renderer/workspace.css', 'text/css; charset=utf-8']],
  ['/__muster/icon.png', ['assets/icon.png', 'image/png']],
]);

export function desktopAsset(origin, request) {
  const url = new URL(request.url);
  if (url.origin !== origin || request.method !== 'GET') return;
  const chunk = /^\/__muster\/(chunks\/[a-zA-Z0-9_-]{8}\.js)$/.exec(url.pathname);
  if (chunk && existsSync(path.join(import.meta.dirname,'renderer',chunk[1])))
    return ['renderer/'+chunk[1], 'text/javascript; charset=utf-8'];
  return assets.get(url.pathname);
}

// Chromium supplies the initiating document as Request.referrer to a protocol handler, but
// session.fetch does not generate the browser's Origin header when forwarding a POST.
export function serviceRequest(origin, request) {
  if (request.method !== 'POST' || request.headers.has('origin')) return request;
  const url = new URL(request.url);
  if (url.origin !== origin || !url.pathname.startsWith('/api/')) return request;
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return request;
  if (!request.referrer) return request;
  const page = new URL(request.referrer);
  if (page.origin !== origin || !['/__muster/', '/', '/index.html', '/viewer', '/viewer.html'].includes(page.pathname))
    return request;
  const headers = new Headers(request.headers);
  headers.set('origin', origin);
  return new Request(request, {headers, redirect: 'error'});
}
