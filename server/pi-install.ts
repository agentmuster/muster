import {execFile} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {cp} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {writePrivate} from './account.js';
import {defaultDataDir} from './env.js';

const execute = promisify(execFile);
export const piPackage = '@earendil-works/pi-coding-agent';
export const plugins = ['pi-subagents', '@quintinshaw/pi-dynamic-workflows', 'pi-claude-bridge'];
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const quote = (arg: string) => "'" + arg.replaceAll("'", "'\\''") + "'";
const mkdir = (folder: string) => mkdirSync(folder, {recursive: true, mode: 0o700});
const base = (data: string) => path.join(data, 'pi-runtime');
const receipt = (data: string) => path.join(base(data), 'installed.json');
export type Installation = {folder: string; bin: string; versions: Record<string, string>; fallback: boolean; checked: number};
export function installed(data: string): Installation | undefined {
  try {
    const entry = read(receipt(data));
    if (existsSync(entry.bin) && existsSync(path.join(entry.folder, 'node_modules', piPackage, 'dist/index.js'))) return entry;
  } catch {}
}
export async function npmInstall(folder: string, names: string[], bundled = process.env.MUSTER_BUNDLED_TOOLS) {
  const cli = path.join(bundled || '', 'node_modules/npm/bin/npm-cli.js');
  const privateNpm = !!bundled && existsSync(cli);
  mkdir(folder);
  await execute(
    privateNpm ? process.execPath : 'npm',
    [
      ...(privateNpm ? [cli] : []),
      'install',
      '--prefix',
      folder,
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--save-exact',
      '--fetch-retries=1',
      '--fetch-timeout=20000',
      '--fetch-retry-mintimeout=1500',
      ...names,
    ],
    {cwd: folder, timeout: 180_000, env: {...process.env, npm_config_update_notifier: 'false'}, maxBuffer: 2_000_000},
  );
}

// Only fixed, reviewed packages are accepted. Probe a staged copy before switching any active runtime.
export async function preparePi(data: string, report: (message: string) => void = () => {}, offline = false) {
  const root = base(data);
  mkdir(root);
  const last = installed(data);
  const stage = mkdtempSync(path.join(root, 'release-'));
  const bundled = process.env.MUSTER_BUNDLED_TOOLS;
  async function verify(folder: string, fallback: boolean): Promise<Installation> {
    const packages = path.join(folder, 'node_modules');
    const versions: Record<string, string> = {};
    const extensions: string[] = [];
    for (const name of [piPackage, ...plugins]) {
      const pkg = read(path.join(packages, name, 'package.json'));
      if (pkg.name !== name || !/^\d+\.\d+\.\d+$/.test(pkg.version)) throw Error('Invalid package version.');
      versions[name] = pkg.version;
      if (name !== piPackage) {
        const ext = path.resolve(packages, name, pkg.pi.extensions[0]);
        if (!ext.startsWith(path.join(packages, name) + path.sep) || !existsSync(ext)) throw Error('Incomplete Pi extension.');
        extensions.push(ext);
      }
    }
    const cli = path.join(packages, piPackage, 'dist/bundle/cli.js');
    const bin = path.join(stage, 'pi');
    // Preserve the user's normal Pi settings. Skip extensions already provided by their Pi installation.
    let configured: string[] = [];
    const settings = path.join(process.env.PI_CODING_AGENT_DIR || path.join(process.env.HOME!, '.pi/agent'), 'settings.json');
    if (existsSync(settings)) {
      const saved = read(settings);
      configured = (saved.packages || []).map((v: any) => (typeof v === 'string' ? v : v.source)).filter(Boolean);
    }
    const extra = extensions.flatMap((file, i) =>
      configured.some(s => s === 'npm:' + plugins[i] || s.startsWith('npm:' + plugins[i] + '@')) ? [] : ['-e', file],
    );
    // The managed service prepends its current Node distribution. Avoid pinning the
    // launcher to a versioned service directory that may be retired during an upgrade.
    const command = 'node ' + quote(cli);
    const claudePath = quote(path.join(data, 'claude-client/node_modules/.bin'));
    writeFileSync(
      bin,
      '#!/bin/sh\nPATH="$PATH":' +
        claudePath +
        '\nexport PATH\nfor arg do case "$arg" in --no-extensions|-ne|--version) exec ' +
        command +
        ' "$@";; esac; done\nexec ' +
        command +
        ' ' +
        extra.map(quote).join(' ') +
        ' "$@"\n',
      {mode: 0o700},
    );
    report('Verifying Pi, Subagents, Workflows and Claude Bridge');
    const probe = mkdtempSync(path.join(stage, 'check-'));
    try {
      const env = {HOME: probe, PATH: process.env.PATH, PI_CODING_AGENT_DIR: path.join(probe, '.pi/agent'), PI_SKIP_VERSION_CHECK: '1'};
      const options = {cwd: probe, env, timeout: 60_000, maxBuffer: 8_000_000};
      const {stdout} = await execute(bin, ['--version'], options);
      if (stdout.trim() !== versions[piPackage]) throw Error('Pi version mismatch.');
      const test = await execute(process.execPath, [cli, ...extensions.flatMap(x => ['-e', x]), '--list-models'], options);
      if (!/claude-bridge\s/.test(test.stdout) || /failed to load|error loading|extension error/i.test(test.stderr + test.stdout))
        throw Error('Extension verification failed.');
      const sdk = await import(pathToFileURL(path.join(packages, piPackage, 'dist/index.js')).href);
      if (typeof sdk.ModelRuntime?.create !== 'function') throw Error('Pi sign-in unavailable.');
    } finally {
      rmSync(probe, {recursive: true, force: true});
    }
    const result = {folder, bin, versions, fallback, checked: Date.now()};
    writePrivate(receipt(data), JSON.stringify(result));
    return result;
  }
  try {
    if (offline) throw Error('Offline');
    report('Downloading the latest stable Pi and extensions');
    await npmInstall(
      stage,
      [piPackage, ...plugins].map(p => p + '@latest'),
    );
    return await verify(stage, false);
  } catch {
    if (last) {
      rmSync(stage, {recursive: true, force: true});
      const retained = {...last, fallback: true};
      writePrivate(receipt(data), JSON.stringify(retained));
      return retained;
    }
    if (bundled) {
      report('Checking the bundled offline version');
      try {
        const copy = path.join(stage, 'bundled');
        await cp(bundled, copy, {recursive: true, verbatimSymlinks: true});
        return await verify(copy, true);
      } catch {}
    }
    rmSync(stage, {recursive: true, force: true});
    throw Error('Could not verify Pi and its extensions. Check your connection and retry. Your existing installation is unchanged.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await preparePi(defaultDataDir(), console.error);
  console.log(result.bin);
}
