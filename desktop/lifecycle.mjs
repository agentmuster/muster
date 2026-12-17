// This module runs in Electron's main process and the CLI. Renderer requests never specify a path or a command.
import {createHash, randomUUID} from 'node:crypto';
import {cpSync, createReadStream, existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, rmSync, unlinkSync} from 'node:fs';
import {connect} from 'node:net';
import {homedir} from 'node:os';
import {promisify} from 'node:util';
import {execFile, spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import path from 'node:path';
import {locate, MusterClient, running, readEnvFile} from './muster.mjs';

const directory = (dir) => mkdirSync(dir, {recursive: true, mode: 0o700});
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
function replace(file, contents) {
  directory(path.dirname(file));
  const temp = file + '.' + randomUUID();
  writeFileSync(temp, contents, {mode: 0o600, flag: 'wx'});
  renameSync(temp, file);
}
const xml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const string = (value) => '<string>' + xml(value) + '</string>';

export async function verifyRelease(manifest, archive) {
  if (
    manifest.format !== 1 ||
    manifest.protocol !== 1 ||
    manifest.arch !== process.arch ||
    manifest.platform !== process.platform ||
    !/^\d+\.\d+\.\d+([+-][0-9a-zA-Z.-]+)?$/.test(manifest.version) ||
    !/^[a-f0-9]{64}$/.test(manifest.sha256)
  )
    throw Error('Incompatible release, platform or CPU architecture.');
  const hash = createHash('sha256');
  for await (const block of createReadStream(archive)) hash.update(block);
  if (hash.digest('hex') !== manifest.sha256) throw Error('Release integrity check failed. Download a fresh copy of Muster.');
}

export function servicePlan({home, where, folder, installDir, managedPi}) {
  const port = new URL(where.url);
  if (
    !['127.0.0.1', 'localhost'].includes(port.hostname) ||
    port.protocol !== 'http:' ||
    !port.port ||
    port.pathname !== '/' ||
    port.search ||
    port.username ||
    port.password
  )
    throw Error('Managed services need a local HTTP address and port.');
  const root = path.join(folder, 'service');
  const cwd = existsSync(path.join(installDir, '.env')) ? installDir : root;
  const pi = readEnvFile(path.join(installDir, '.env')).PI_BIN;
  const bins = [
    path.join(folder, 'node/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(home, '.local/bin'),
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ];
  const installed = [pi, ...bins.map((bin) => path.join(bin, 'pi'))].find((file) => file && path.isAbsolute(file) && existsSync(file));
  const args = [
    path.join(folder, 'node/bin/node'),
    '--import',
    path.join(root, 'node_modules/tsx/dist/loader.mjs'),
    path.join(root, 'server/index.ts'),
  ];
  const env = {
    HOME: home,
    PATH: bins.join(':'),
    PORT: port.port,
    PYTHONDONTWRITEBYTECODE: '1',
    MUSTER_DATA_DIR: where.dataDir,
    PYTHON: path.join(folder, 'python/bin/python3'),
    ...(managedPi || !installed ? {} : {MUSTER_EXISTING_PI: '1'}),
    MUSTER_BUNDLED_TOOLS: path.join(folder, 'tools'),
    PI_BIN: managedPi ? path.join(folder, 'tools/node_modules/.bin/pi') : installed || 'pi',
  };
  const log = path.join(where.dataDir, 'logs/app.log');
  const plist =
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>' +
    '<key>Label</key>' +
    string(where.serviceLabel) +
    '<key>ProgramArguments</key><array>' +
    args.map(string).join('') +
    '</array>' +
    '<key>WorkingDirectory</key>' +
    string(cwd) +
    '<key>EnvironmentVariables</key><dict>' +
    Object.entries(env)
      .map(([key, value]) => '<key>' + key + '</key>' + string(value))
      .join('') +
    '</dict>' +
    '<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key>' +
    string(log) +
    '<key>StandardErrorPath</key>' +
    string(log) +
    '</dict></plist>\n';
  return {args, env, cwd, plist, installed};
}

function launchAgent(where) {
  const domain = 'gui/' + process.getuid();
  const label = domain + '/' + where.serviceLabel;
  const run = (...args) => spawnSync('/bin/launchctl', args, {encoding: 'utf8', timeout: 20000});
  const loaded = () => run('print', label).status === 0;
  return {
    loaded,
    // A matching plist alone does not identify the process listening on this port.
    ownsPort() {
      const port = new URL(where.url).port;
      if (!/^\d+$/.test(port)) return false;
      const pid = run('print', label).stdout?.match(/^\s*pid = (\d+)$/m)?.[1];
      if (!pid) return false;
      const listener = spawnSync('/usr/sbin/lsof', ['-nP', '-iTCP:' + port, '-sTCP:LISTEN', '-Fp'], {encoding: 'utf8', timeout: 5000});
      const pids = listener.stdout?.split('\n').filter(line => /^p\d+$/.test(line)) || [];
      return listener.status === 0 && pids.length === 1 && pids[0] === 'p' + pid;
    },
    async start() {
      if (run('bootstrap', domain, where.plist).status !== 0)
        throw Error('macOS could not load the login service. Check Login Items and retry.');
    },
    async stop() {
      if (loaded() && run('bootout', label).status !== 0) throw Error('macOS could not stop the login service.');
      for (let i = 0; i < 200 && loaded(); i++) await delay(125);
      if (loaded()) throw Error('The login service is still stopping. Retry shortly.');
    },
  };
}

function listening(url) {
  const address = new URL(url);
  return new Promise((resolve) => {
    const socket = connect({host: address.hostname, port: Number(address.port)});
    const finish = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket
      .once('connect', () => finish(true))
      .once('error', () => finish(false))
      .setTimeout(1500, () => finish(true));
  });
}

export function lifecycle({
  home = homedir(),
  where = locate(home),
  agent = launchAgent(where),
  client = new MusterClient(where),
  probe = listening,
  attempts = 80,
} = {}) {
  const root = path.join(home, 'Library/Application Support/Muster Service');
  const stateFile = path.join(root, 'current.json');
  const config = path.join(home, '.config/muster/desktop.json');
  const configured = existsSync(config) ? json(config).installDir : undefined;
  const installDir = configured ? path.resolve(configured.replace(/^~\//, home + '/')) : path.join(home, '.muster');
  const versionDir = (id) => {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid managed service record.');
    return path.join(root, 'versions', id);
  };
  const current = () => (existsSync(stateFile) ? json(stateFile) : null);
  const plan = (record) => servicePlan({home, where, folder: versionDir(record.id), installDir, managedPi: record.managedPi});
  const wait = async (version) => {
    for (let i = 0; i < attempts; i++) {
      if ((await client.health()) && client.version === version) {
        client.token = undefined;
        try {
          await client.signIn();
          await client.get('/status');
          return;
        } catch {}
      }
      await delay(250);
    }
    throw Error('The replacement service did not pass startup and sign-in checks.');
  };
  async function inspect() {
    const state = current();
    const up = await client.health();
    const occupied = up || (await probe(where.url));
    const loaded = agent.loaded();
    const registered = existsSync(where.plist);
    const owned = !!state && registered && readFileSync(where.plist, 'utf8') === state.plist;
    const legacy =
      registered &&
      !state &&
      readFileSync(where.plist, 'utf8').includes('<string>server/index.ts</string>') &&
      readFileSync(where.plist, 'utf8').includes(string(installDir)) &&
      existsSync(path.join(installDir, 'server/index.ts'));
    const liveLegacy = !!(legacy && occupied && loaded && !up && agent.ownsPort?.());
    const jobs = up ? running(await client.get('/threads')).length : null;
    return {
      state,
      up,
      occupied,
      loaded,
      registered,
      owned,
      legacy,
      liveLegacy,
      jobs,
      version: up ? client.version : null,
      port: new URL(where.url).port,
      previous: !!state?.previous,
    };
  }
  async function apply(action, {manifest, archive, force = false, migrate = false, managedPi = false} = {}) {
    if (!['install', 'update', 'repair', 'rollback', 'uninstall'].includes(action)) throw Error('Unsupported managed service operation.');
    if (!/^[a-zA-Z0-9.-]+$/.test(where.serviceLabel) || !path.isAbsolute(where.dataDir)) throw Error('Invalid service configuration.');
    if (where.dataDir === root || where.dataDir.startsWith(root + path.sep)) throw Error('Keep user data outside the managed runtime.');
    directory(root);
    const lock = path.join(root, 'operation.lock');
    if (existsSync(lock)) {
      const pid = Number(readFileSync(lock, 'utf8'));
      if (Number.isInteger(pid) && pid > 1) {
        try {
          process.kill(pid, 0);
        } catch (e) {
          if (e.code === 'ESRCH') unlinkSync(lock);
        }
      }
    }
    try {
      writeFileSync(lock, String(process.pid), {flag: 'wx', mode: 0o600});
    } catch {
      throw Error('Another service operation is running. Wait and retry.');
    }
    try {
      const info = await inspect();
      const old = info.state;
      if (action === 'install' && info.up) return {reused: true, version: client.version};
      const migrating = action === 'install' && info.legacy && migrate;
      if (migrating && info.liveLegacy && !force) throw Error('Confirm stopping the older service before migration.');
      if (info.occupied && !info.up && !(migrating && info.liveLegacy && force))
        throw Error('Port in use by an unverified or older service. Stop it in its original installer or choose another port.');
      if ((info.registered || info.loaded) && !info.owned && !(info.legacy && migrate && action === 'install'))
        throw Error('Existing login service detected. Use its current installer or explicitly migrate the stopped source install.');
      if (info.up && !info.loaded) throw Error('Stop the independently started service before changing versions.');
      if (info.jobs && !force) throw Error('Active jobs would be interrupted. Finish them or explicitly confirm a restart.');
      if (action === 'uninstall' && !old) throw Error('No managed service to remove.');
      if (action === 'rollback' && !old?.previous) throw Error('No previous release is available.');
      const previous = info.registered ? readFileSync(where.plist, 'utf8') : null;
      const prior = old && {id: old.id, version: old.version, managedPi: old.managedPi};
      let record;
      if (action === 'rollback') record = old.previous;
      else if (action !== 'uninstall') {
        await verifyRelease(manifest, archive);
        record = {id: randomUUID(), version: manifest.version, managedPi: managedPi || old?.managedPi || false};
        const target = versionDir(record.id);
        directory(target);
        try {
          // The archive digest comes from the app bundle or an explicitly pinned CLI digest.
          await promisify(execFile)('/usr/bin/tar', ['-xzf', archive, '-C', target], {stdio: 'ignore'});
          const pkg = json(path.join(target, 'service/package.json'));
          if (pkg.name !== 'agentmuster' || pkg.version !== record.version) throw Error('Service version does not match the manifest.');
          for (const file of ['node/bin/node', 'python/bin/python3', 'service/server/index.ts', 'service/node_modules/tsx/dist/loader.mjs'])
            if (!existsSync(path.join(target, file))) throw Error('Incomplete runtime.');
        } catch (error) {
          rmSync(target, {recursive: true, force: true});
          throw error;
        }
      }
      const next = record && plan(record);
      directory(path.join(where.dataDir, 'logs'));
      if (info.up && (!(await client.health()) || (!force && running(await client.get('/threads')).length))) {
        if (record && action !== 'rollback') rmSync(versionDir(record.id), {recursive: true, force: true});
        throw Error('Service state changed or a job just started. Wait before restarting.');
      }
      if (migrating && info.occupied && (!agent.ownsPort?.() || readFileSync(where.plist, 'utf8') !== previous))
        throw Error('The service changed during migration. Check its status and retry.');
      if (info.loaded) await agent.stop();
      let backup;
      try {
        if (migrating) {
          if (await probe(where.url)) throw Error('Another process is using this port. Migration cancelled.');
          backup = path.join(root, 'backups', record.id);
          directory(backup);
          replace(path.join(backup, 'original.plist'), previous);
          cpSync(where.dataDir, path.join(backup, 'data'), {recursive: true, verbatimSymlinks: true});
        }
        if (action === 'uninstall') {
          if (old.original) replace(where.plist, old.original);
          else if (info.owned) unlinkSync(where.plist);
          unlinkSync(stateFile);
          for (const item of [old, old.previous].filter(Boolean)) rmSync(versionDir(item.id), {recursive: true, force: true});
          return {removed: true, retainedData: true};
        }
        replace(where.plist, next.plist);
        await agent.start(next);
        await wait(record.version);
        replace(
          stateFile,
          JSON.stringify({
            ...record,
            backup: backup || old?.backup,
            plist: next.plist,
            previous: prior,
            original: old?.original || (!old && previous) || null,
          }),
        );
      } catch (error) {
        await agent.stop();
        if (previous !== null) replace(where.plist, previous);
        else if (existsSync(where.plist)) unlinkSync(where.plist);
        if (info.loaded) {
          await agent.start(old ? plan(old) : undefined);
          if (old) await wait(old.version);
        }
        if (record && action !== 'rollback') rmSync(versionDir(record.id), {recursive: true, force: true});
        throw error;
      }
      if (old?.previous && old.previous.id !== record.id) rmSync(versionDir(old.previous.id), {recursive: true, force: true});
      return {version: record.version, managedPi: record.managedPi, retainedData: true};
    } finally {
      unlinkSync(lock);
    }
  }
  return {inspect, apply, plan, current};
}

// Diagnostics deliberately omit paths, command output, thread names, credential values and account details.
export function diagnostics(info) {
  const {version, port, up, occupied, loaded, registered, owned, legacy, jobs, previous} = info;
  return {version, port, up, occupied, loaded, registered, owned, legacy, jobs, previous, arch: process.arch, platform: process.platform};
}
