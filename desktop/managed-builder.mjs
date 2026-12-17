import {readFileSync} from 'node:fs';
const {build} = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('managed/release.json', import.meta.url), 'utf8'));
if (manifest.arch !== process.arch) throw Error('Prepare a release on the target architecture first.');
export default {
  ...build,
  files: [...build.files, 'managed/release.json'],
  extraResources: [{from: 'managed/service.tgz', to: 'service.tgz'}],
  directories: {output: process.env.MUSTER_BUILD_OUTPUT || 'release/wave-2'},
};
