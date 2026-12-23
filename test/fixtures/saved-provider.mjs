// Executed by smoke-onboarding with its disposable service and agent directories.
import assert from 'node:assert/strict';
import path from 'node:path';
import {readFileSync} from 'node:fs';

const home = process.env.HOME;
assert.equal(process.env.MUSTER_DATA_DIR, path.join(home, 'data'));
assert.equal(process.env.PI_CODING_AGENT_DIR, path.join(home, '.pi/agent'));
assert.equal(process.env.PI_OFFLINE, '1');
let requests = 0;
globalThis.fetch = async () => {
  requests++;
  throw Error('Cold account detection should be local');
};
const {providers} = await import('../../server/connections.ts');
const file = path.join(process.env.PI_CODING_AGENT_DIR, 'auth.json');
const before = readFileSync(file);
const accounts = await providers();
assert(accounts.some(p => p.id === 'openrouter' && p.configured), 'Saved provider missing after restart');
assert(!accounts.some(p => p.id === 'openai-codex' && p.configured), 'Unapproved provider marked configured');
assert(before.equals(readFileSync(file)));
assert.equal(requests, 0);
