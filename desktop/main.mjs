// Muster's menu-bar app: a tray icon with the number of threads waiting for you, a native notification when one
// starts waiting, Muster in its own window, and start/restart for the Muster service. It talks to the Muster
// already running on this computer; it doesn't run one itself.
import {app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, Notification, session, shell, Tray} from 'electron';
import {managedHost} from './managed-host.mjs';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {desktopAsset, serviceRequest, locate, MusterClient, newlyWaiting, running} from './muster.mjs';

const ASSETS = path.join(import.meta.dirname, 'assets');
const INSTALL_URL = 'https://agentmuster.io/#install';
const POLL_MS = 5000;
const previewMode = process.argv.includes('--preview') || existsSync(path.join(import.meta.dirname, 'PREVIEW'));
const preview = previewMode ? (await import('./preview.mjs')).createPreview() : null;
if (preview) {
  const profile = app.commandLine.hasSwitch('user-data-dir')
    ? app.getPath('userData')
    : path.join(app.getPath('appData'), 'Muster Preview');
  mkdirSync(profile, {recursive: true});
  app.setPath('userData', profile);
}
const where = preview ? {url: 'http://muster.invalid'} : locate();
const client = new MusterClient(where);
const settingsFile = path.join(app.getPath('userData'), 'settings.json');

let tray;
let window;
const managed = preview
  ? null
  : managedHost({
      app,
      dialog,
      where,
      client,
      reload: async (action) => {
        if (window && !window.isDestroyed()) {
          if (action === 'uninstall') window.close();
          else window.webContents.reload();
        }
        await poll();
      },
    });
let state = {up: false, error: '', threads: [], waiting: []};
let seen = null;
let settings = {notifications: true};
try {
  settings = {...settings, ...JSON.parse(readFileSync(settingsFile, 'utf8'))};
} catch {}
const saveSettings = () => {
  mkdirSync(path.dirname(settingsFile), {recursive: true});
  writeFileSync(settingsFile, JSON.stringify(settings, null, 2));
};

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => openWindow());
// A menu-bar app keeps running with no window open.
app.on('window-all-closed', () => {});

// The window shares the app's sign-in as its cookie, so it never shows the password form.
client.onToken = (token) =>
  session.defaultSession.cookies.set({
    url: where.url,
    name: 'meta_session',
    value: token,
    httpOnly: true,
    sameSite: 'strict',
    expirationDate: Date.now() / 1000 + 30 * 24 * 60 * 60,
  });

function launchctl(...args) {
  return spawnSync('launchctl', args, {encoding: 'utf8'});
}
const domain = () => `gui/${process.getuid()}`;
const serviceInstalled = () => existsSync(where.plist);
const serviceLoaded = () => launchctl('print', `${domain()}/${where.serviceLabel}`).status === 0;

async function restartService() {
  const busy = running(state.threads);
  if (busy.length) {
    const {response} = await dialog.showMessageBox({
      type: 'warning',
      message: `${busy.length === 1 ? 'A reply is' : `${busy.length} replies are`} still running.`,
      detail: 'Restarting Muster stops them. You can resume them afterwards.',
      buttons: ['Restart anyway', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return;
  }
  const result = serviceLoaded()
    ? launchctl('kickstart', '-k', `${domain()}/${where.serviceLabel}`)
    : launchctl('bootstrap', domain(), where.plist);
  if (result.status !== 0) dialog.showErrorBox('Muster', `Couldn't start Muster: ${(result.stderr || '').trim() || 'launchctl failed'}`);
  setTimeout(poll, 2000);
}

// Serve the bundled Mac UI under the service's origin. Keep normal cookie, Origin and
// same-origin checks on every API request, including streamed replies and downloads.
function mountWorkspace() {
  const ses = session.defaultSession;
  if (preview)
    ses.webRequest.onBeforeRequest((details, callback) => {
      callback({cancel: !details.url.startsWith(where.url + '/')});
    });
  ses.protocol.handle(new URL(where.url).protocol.slice(0, -1), (request) => {
    const asset = desktopAsset(where.url, request);
    if (!asset && preview) return preview.respond(request);
    if (!asset) {
      const url = new URL(request.url);
      if (url.origin === where.url && url.pathname.startsWith('/api/') && !client.token)
        return Response.json({error: 'Waiting for the local service to sign in.'}, {status: 503});
      if (url.origin !== where.url) return new Response(null, {status: 403});
      return ses.fetch(serviceRequest(where.url, request), {bypassCustomProtocolHandlers: true});
    }
    const [file, type] = asset;
    return new Response(readFileSync(path.join(import.meta.dirname, file)), {
      headers: {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      },
    });
  });
}

function openWindow(threadId) {
  if (preview && !window && threadId === undefined) threadId = '1';
  const target = where.url + '/__muster/' + (threadId ? `?thread=${encodeURIComponent(threadId)}` : '');
  if (window && !window.isDestroyed()) {
    if (threadId !== undefined) {
      const contents = window.webContents;
      const send = () => !contents.isDestroyed() && contents.send('muster:navigate', threadId);
      if (contents.isLoadingMainFrame()) contents.once('did-finish-load', send);
      else send();
    }
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return;
  }
  window = new BrowserWindow({
    width: 1392,
    height: 844,
    minWidth: 680,
    minHeight: 540,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: {x: 18, y: 24},
    title: 'Muster',
    backgroundColor: '#0e1119',
    show: false,
    webPreferences: {
      preload: path.join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  // Links to other sites open in the default browser; Muster's own pages stay in the window.
  const own = (url) => url === where.url || url.startsWith(where.url + '/');
  window.webContents.setWindowOpenHandler(({url}) => {
    if (preview) return {action: 'deny'};
    if (!own(url) && /^https?:/.test(url)) void shell.openExternal(url);
    return own(url)
      ? {
          action: 'allow',
          overrideBrowserWindowOptions: {
            titleBarStyle: 'default',
            webPreferences: {sandbox: true, contextIsolation: true, nodeIntegration: false},
          },
        }
      : {action: 'deny'};
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(where.url + '/__muster/')) return;
    event.preventDefault();
    if (!preview && /^https?:/.test(url)) void shell.openExternal(url);
  });
  const created = window;
  created.once('ready-to-show', () => created.show());
  window.on('closed', () => {
    window = undefined;
    app.dock?.hide();
  });
  app.dock?.show();
  void (async () => {
    if (!preview && !client.token && (await client.health())) await client.signIn().catch(() => {});
    if (!created.isDestroyed())
      await created.loadURL(target).catch((error) => {
        if (!created.isDestroyed()) dialog.showErrorBox('Cannot open Muster', error.message);
      });
  })();
}

/** The thread on screen in the focused window, which needs no notification. */
function threadOnScreen() {
  if (!window || window.isDestroyed() || !window.isFocused()) return undefined;
  try {
    return new URL(window.webContents.getURL()).searchParams.get('thread') || undefined;
  } catch {
    return undefined;
  }
}

const debug = (...args) => process.env.MUSTER_DESKTOP_DEBUG === '1' && console.log('[muster-desktop]', ...args);

function notify(thread) {
  if (!settings.notifications || !Notification.isSupported() || thread.id === threadOnScreen()) return;
  debug('notify', thread.id, thread.title, thread.attention.label);
  const shown = new Notification({title: thread.title.slice(0, 80), body: thread.attention.label});
  shown.on('click', () => openWindow(thread.id));
  shown.show();
}

async function poll() {
  if (preview) {
    state = {up: true, error: '', threads: preview.threads, waiting: preview.threads.filter((t) => t.attention)};
    render();
    return;
  }
  const up = await client.health();
  if (!up) client.token = undefined;
  let error = '';
  let threads = [];
  if (up) {
    try {
      threads = await client.get('/threads');
    } catch (e) {
      error = e.message;
    }
  }
  if (up && !error) {
    const {next, fresh} = newlyWaiting(seen, threads);
    seen = next;
    for (const thread of fresh) notify(thread);
  }
  state = {up, error, threads, waiting: threads.filter((thread) => thread.attention)};
  debug('poll', JSON.stringify({up, error, threads: threads.length, waiting: state.waiting.length}));
  render();
}

function render() {
  const count = state.waiting.length;
  tray.setTitle(count ? ` ${count}` : '');
  tray.setToolTip(!state.up ? 'Muster isn’t running' : count ? `Muster: ${count} waiting for you` : 'Muster');
  const items = [];
  if (!state.up) items.push({label: 'Muster isn’t running', enabled: false});
  else if (state.error) items.push({label: state.error, enabled: false});
  else
    items.push({
      label: count ? (count === 1 ? '1 thread needs you' : `${count} threads need you`) : 'Nothing waiting',
      enabled: false,
    });
  for (const thread of state.waiting.slice(0, 8)) {
    const project = thread.projects?.[0]?.name || path.basename(thread.cwd || '');
    items.push({
      label: thread.title.slice(0, 52),
      sublabel: [project, thread.attention.label].filter(Boolean).join(' · '),
      click: () => openWindow(thread.id),
    });
  }
  items.push({type: 'separator'});
  items.push({label: 'Open Muster', accelerator: 'CommandOrControl+O', click: () => openWindow()});
  items.push({label: 'New thread', accelerator: 'CommandOrControl+N', click: () => openWindow('')});
  if (!preview && serviceInstalled()) {
    items.push({label: state.up ? 'Restart Muster' : 'Start Muster', click: () => void restartService()});
  } else if (!preview && !state.up) {
    items.push({label: 'Install Muster…', click: () => void shell.openExternal(INSTALL_URL)});
  }
  if (!preview && state.up) items.push({label: 'Open original workspace in browser', click: () => void shell.openExternal(where.url)});
  items.push(...(managed?.menu() || []));
  items.push({type: 'separator'});
  items.push({
    label: 'Notifications',
    enabled: !preview,
    type: 'checkbox',
    checked: settings.notifications,
    click: (item) => {
      settings.notifications = item.checked;
      saveSettings();
    },
  });
  items.push({
    label: 'Open at login',
    enabled: !preview,
    type: 'checkbox',
    checked: app.getLoginItemSettings().openAtLogin,
    click: (item) => app.setLoginItemSettings({openAtLogin: item.checked}),
  });
  items.push({type: 'separator'});
  items.push({
    label: preview ? 'Offline preview · Sample data' : `Muster at ${where.url.replace(/^https?:\/\//, '')}`,
    enabled: false,
  });
  items.push({label: 'Quit Muster', accelerator: 'CommandOrControl+Q', click: () => app.quit()});
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

app.whenReady().then(async () => {
  app.dock?.hide();
  mountWorkspace();
  ipcMain.handle('muster:switch-mode', async (event, sample) => {
    if (
      !window ||
      event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame ||
      typeof sample !== 'boolean' ||
      sample === previewMode
    )
      return;
    const url = new URL(event.senderFrame.url);
    if (url.origin !== where.url || url.pathname !== '/__muster/') return;
    const result = await dialog.showMessageBox(window, {
      message: sample ? 'Switch to sample data?' : 'Leave sample data?',
      detail: 'Muster will reopen. Unsaved drafts in this window will be discarded. Running jobs stay on the local service.',
      buttons: ['Reopen Muster', 'Cancel'],
      cancelId: 1,
      defaultId: 1,
    });
    if (result.response !== 0) return;
    const args = process.argv.slice(1).filter((arg) => !['--preview', '--live'].includes(arg));
    args.push(sample ? '--preview' : '--live');
    app.relaunch({args});
    app.quit();
  });
  ipcMain.handle('muster:choose-directory', async (event) => {
    // A viewer, file preview, or secondary window must never trigger a native picker.
    if (preview || !window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return;
    const url = new URL(event.senderFrame.url);
    if (url.origin !== where.url || url.pathname !== '/__muster/') return;
    const {canceled, filePaths} = await dialog.showOpenDialog(window, {
      title: 'Choose a working directory',
      properties: ['openDirectory'],
      buttonLabel: 'Choose',
    });
    return canceled ? undefined : filePaths[0];
  });
  ipcMain.handle('muster:pi-login', async (event) => {
    if (preview || !window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) return false;
    const url = new URL(event.senderFrame.url);
    if (url.origin !== where.url || url.pathname !== '/__muster/') return false;
    return managed.openPi();
  });
  // The usual app menu, so copy, paste, reload and close work in the window.
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {role: 'appMenu'},
      {
        label: 'File',
        submenu: [
          {label: 'New thread', accelerator: 'Cmd+N', click: () => openWindow('')},
          {label: 'Open Muster', accelerator: 'Cmd+O', click: () => openWindow()},
          {role: 'close'},
        ],
      },
      {role: 'editMenu'},
      {role: 'viewMenu'},
      {role: 'windowMenu'},
    ]),
  );
  // Notifications come from this app; the page's own would repeat them.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(!preview && ['clipboard-sanitized-write', 'media'].includes(permission)),
  );
  const icon = nativeImage.createFromPath(path.join(ASSETS, 'trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  render();
  const login = !preview && app.getLoginItemSettings().wasOpenedAtLogin;
  const ready = login || !managed || (await managed.begin());
  void poll();
  setInterval(() => void poll(), POLL_MS);
  // Opened by hand, show Muster; started at login, stay in the menu bar.
  if (!login && ready) openWindow();
});
// Opening the app again (Finder, Spotlight or the Dock) shows the window.
app.on('activate', () => openWindow());
