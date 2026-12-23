import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {chmod, mkdir, mkdtemp, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {promisify} from 'node:util';

const execute = promisify(execFile);
// Pin the release and archive together. Do not run the shell installer or change PATH.
const release = '0.6.9';
const digests: Record<string, string> = {
  'darwin-aarch64': '9132f5f2dda3a6c09c4c1fe023873e97b7cd7defbdb8b4a0575ac929c353f3b1',
  'darwin-x64': 'd33713a802dd9b09ec88e42b4538356d8b70b58886a4785f8fd0ad19f9b4d5e5',
  'linux-aarch64': 'f0c2039f8155c11bb78ded3ce537aae87593609f282258039d447fa43c8b4d0b',
  'linux-x64': '77433f76304dda67133cbd9e9d72e43bd82c01ba3908bd4c01053c4a3a679847',
};

export class AppProblem extends Error {}

export function composioCli(data: string) {
  const platform = process.platform + '-' + (process.arch === 'arm64' ? 'aarch64' : process.arch);
  const home = path.join(data, 'work-apps');
  const target = path.join(home, release + '-' + platform);
  const custom = process.env.MUSTER_COMPOSIO_BIN;
  const bin = custom && path.isAbsolute(custom) ? custom : path.join(target, 'composio');
  const installed = () => existsSync(bin);
  // Keep this CLI login independent of the owner's shell, agent and legacy Inbox modules.
  const env = {
    HOME: home,
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    NO_COLOR: '1',
    COMPOSIO_CACHE_DIR: path.join(home, '.composio'),
    COMPOSIO_DISABLE_TELEMETRY: '1',
  };
  async function install(signal: AbortSignal) {
    if (installed()) return;
    if (custom || !digests[platform] || !existsSync('/usr/bin/unzip'))
      throw new AppProblem('Set MUSTER_COMPOSIO_BIN to the absolute path of Composio CLI ' + release + ' on this computer.');
    await mkdir(home, {recursive: true, mode: 0o700});
    const temp = await mkdtemp(path.join(home, 'download-'));
    try {
      const name = 'composio-' + platform;
      const url = 'https://github.com/ComposioHQ/composio/releases/download/%40composio/cli%40' + release + '/' + name + '.zip';
      const response = await fetch(url, {signal: AbortSignal.any([signal, AbortSignal.timeout(120000)])});
      if (!response.ok || !response.body) throw Error();
      const chunks: Buffer[] = [];
      let size = 0;
      const reader = response.body.getReader();
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        if ((size += value.length) > 90 * 1024 * 1024) {
          await reader.cancel();
          throw Error();
        }
        chunks.push(Buffer.from(value));
      }
      const zip = Buffer.concat(chunks);
      if (createHash('sha256').update(zip).digest('hex') !== digests[platform])
        throw new AppProblem('Could not verify the Composio download. Nothing was installed.');
      await writeFile(path.join(temp, 'cli.zip'), zip);
      await execute('/usr/bin/unzip', ['-q', 'cli.zip'], {cwd: temp, env, signal, timeout: 30000});
      await chmod(path.join(temp, name, 'composio'), 0o700);
      await rename(path.join(temp, name), target);
    } catch (error) {
      if (error instanceof AppProblem) throw error;
      throw new AppProblem('Could not install Composio. Check access to GitHub, then try again or skip work apps.');
    } finally {
      await rm(temp, {recursive: true, force: true});
    }
  }

  async function run(args: string[], signal: AbortSignal) {
    if (!installed()) throw new AppProblem('Install Composio to connect work apps.');
    await mkdir(home, {recursive: true, mode: 0o700});
    try {
      const {stdout} = await execute(bin, args, {cwd: home, env, signal, timeout: 55000, maxBuffer: 4 * 1024 * 1024});
      return stdout;
    } catch (error: any) {
      // The CLI can echo authorization links, keys and response bodies. Never forward its output on error.
      const diagnostic = String(error.stderr) + String(error.stdout);
      if (args.includes('--poll') && /login still pending/i.test(diagnostic)) return '';
      if (/permission|denied|approval|forbidden|scope/i.test(diagnostic))
        throw new AppProblem('Access was denied. Check browser approval, app permissions or your organization’s policy.');
      throw new AppProblem('Composio could not complete this step. Check your connection and sign in again.');
    }
  }
  return {bin, env, home, installed, install, run};
}
export type AppCli = Pick<ReturnType<typeof composioCli>, 'installed' | 'install' | 'run'>;
