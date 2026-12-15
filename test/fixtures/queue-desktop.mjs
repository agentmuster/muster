// Electron uses macOS's account paths for appData even if HOME is overridden.
// Isolate Chromium storage, the preview profile and the tray's settings before loading the real host.
import {app} from 'electron';
import {homedir} from 'node:os';
import assert from 'node:assert/strict';
assert.equal(homedir(), process.env.MUSTER_FIXTURE_HOME);
app.setPath('appData', homedir());
app.setPath('userData', homedir());
await import('../../desktop/main.mjs');
