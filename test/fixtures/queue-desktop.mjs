// Electron uses macOS's account paths for appData even if HOME is overridden.
// Isolate Chromium storage, the preview profile and the tray's settings before loading the real host.
import {app, Notification, Tray} from 'electron';
import {homedir} from 'node:os';
import assert from 'node:assert/strict';
assert.equal(homedir(), process.env.MUSTER_FIXTURE_HOME);
app.setPath('appData', homedir());
app.setPath('userData', homedir());
// Capture only this isolated Electron process's notifications. Never display test data in Notification Center.
globalThis.fixtureNotices = [];
Notification.isSupported = () => true;
Notification.prototype.show = function () {
  globalThis.fixtureNotices.push(this);
};
const setContextMenu = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (menu) {
  globalThis.fixtureMenu = menu;
  return setContextMenu.call(this, menu);
};
await import('../../desktop/main.mjs');
