import {createHash} from 'node:crypto';
import {
  chmodSync,
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const base = path.join(root, '.data');
mkdirSync(base, {recursive: true});
const runtime = path.resolve(process.argv[2] || path.join(base, 'release-runtime'));
const output = path.join(root, 'desktop/managed');
const stage = mkdtempSync(path.join(base, 'release-'));
const service = path.join(stage, 'service');
const copy = (src, dest) =>
  cpSync(src, dest, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (src) => !src.endsWith('__pycache__') && !src.endsWith('.DS_Store') && !src.endsWith('.pyc'),
  });
const run = (bin, args, cwd = stage) =>
  execFileSync(bin, args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], env: {...process.env, COPYFILE_DISABLE: '1'}});
function checkTree(folder) {
  for (const item of readdirSync(folder, {withFileTypes: true})) {
    const full = path.join(folder, item.name);
    if (item.isDirectory()) checkTree(full);
    else if (item.isSymbolicLink()) {
      const link = readlinkSync(full);
      if (path.isAbsolute(link) || !path.resolve(folder, link).startsWith(stage + path.sep)) throw Error('External runtime link ' + full);
    } else if (!item.isFile()) throw Error('Unsupported runtime entry ' + full);
    else if (item.name === 'spawn-helper') chmodSync(full, 0o755);
  }
}
try {
  if (process.platform !== 'darwin' || !existsSync(path.join(root, 'dist/index.html')))
    throw Error('Build the web client on macOS before packaging.');
  mkdirSync(service);
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const file of [
    'server',
    'shared',
    'packages',
    'dist',
    'pi-session-memory',
    'engine',
    'bin',
    'package.json',
    'package-lock.json',
    'requirements.txt',
    'LICENSE',
    'desktop/muster.mjs',
    'desktop/lifecycle.mjs',
  ])
    copy(path.join(root, file), path.join(service, file));
  run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], service);
  for (const tool of ['node', 'python', 'tools']) copy(path.join(runtime, tool), path.join(stage, tool));
  checkTree(stage);
  const node = path.join(stage, 'node/bin/node');
  const arch = run(node, ['-p', 'process.arch']).trim();
  if (arch !== process.arch) throw Error('Runtime architecture mismatch.');
  run(
    node,
    ['--import', 'tsx', '-e', "require('node-pty').spawn('/usr/bin/true',[],{}).onExit(({exitCode})=>process.exit(exitCode))"],
    service,
  );
  run(path.join(stage, 'python/bin/python3'), [
    '-B',
    '-c',
    'import numpy, sklearn, platform; assert platform.machine() == "' + (arch === 'arm64' ? 'arm64' : 'x86_64') + '"',
  ]);
  const pi = run(node, ['tools/node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js', '--version']).trim();
  mkdirSync(output, {recursive: true});
  const archive = path.join(output, 'service.tgz');
  run('/usr/bin/tar', ['-czf', archive, 'service', 'node', 'python', 'tools']);
  const hash = createHash('sha256');
  for await (const block of createReadStream(archive)) hash.update(block);
  const release = {
    format: 1,
    platform: 'darwin',
    arch,
    protocol: 1,
    version: pkg.version,
    node: run(node, ['--version']).trim(),
    pi,
    sha256: hash.digest('hex'),
  };
  writeFileSync(path.join(output, 'release.json'), JSON.stringify(release, null, 2) + '\n');
  console.log(release);
} finally {
  rmSync(stage, {recursive: true, force: true});
}
