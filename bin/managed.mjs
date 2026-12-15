import {readFileSync} from 'node:fs';
import path from 'node:path';
import {lifecycle, diagnostics} from '../desktop/lifecycle.mjs';

export async function manage(args) {
  if (process.platform !== 'darwin') throw Error('The managed Mac installer requires macOS. Use install.sh on Linux.');
  const [action, ...options] = args;
  const value = (key) => options.find((item) => item.startsWith(key + '='))?.slice(key.length + 1);
  const service = lifecycle();
  if (action === 'status') return diagnostics(await service.inspect());
  const request = {
    managedPi: options.includes('--managed-pi'),
    force: options.includes('--interrupt-jobs'),
    migrate: options.includes('--migrate'),
  };
  if (['install', 'update', 'repair'].includes(action)) {
    const dir = value('--release');
    const digest = value('--sha256');
    if (!dir || !digest) throw Error('Provide --release=DIR and --sha256=DIGEST from a trusted build.');
    const manifest = JSON.parse(readFileSync(path.join(dir, 'release.json'), 'utf8'));
    if (manifest.sha256 !== digest) throw Error('The trusted digest does not match the manifest.');
    Object.assign(request, {manifest, archive: path.resolve(dir, 'service.tgz')});
  }
  return service.apply(action, request);
}
