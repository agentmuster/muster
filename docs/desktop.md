# Muster for Mac

Muster for Mac opens a two-pane workspace with an optional inspector for reviewing a thread's changes. The Mac client uses the same local service, session index and Pi jobs as the web app. Install the [local service](install.md) separately. If it is offline, the window retries automatically.

## Try the offline preview

From the repository root, run the following in Terminal. Only the desktop dependencies are required. The Electron version should print `v45.5.0`.

```sh
cd desktop
npm ci
./node_modules/.bin/install-electron
./node_modules/.bin/electron --version
npm run preview
```

The window says **Offline preview**. The sample service runs in memory. It does not read your Muster configuration or call Pi, Teams or a code host. Quit the preview to reset its sample conversations. Service controls and external links are unavailable.

1. Open **Review changes**, switch files, expand the inspector and return to the thread.
2. Press ⌘K and search for `region`. Step through the matches. Choose **New with context** to see the selected Codex session in a draft.
3. Open **Inbox** and switch between **Prepare** and **Act**. Choose **Start thread** to see the unsent instructions.
4. Use ⌘B to hide or show the sidebar. Choose a waiting thread from the Mac menu bar, then select **Hold off** in the export thread. The waiting count falls from two to one.
5. Select **Check webhook retries**. One sample message is already queued. Add two follow-ups, send one with **⚡** and remove another with **×**. Stop the sample run, then choose **Resume queue**. The preview simulates delivery in memory.

## Connect to your local service

Install and start the [local service](install.md) first. Check [its health endpoint](http://127.0.0.1:47831/api/health) for `{"ok":true}` on the default port.

If you already ran the preview, quit it with ⌘Q and run `npm start` in the same `desktop/` directory. Otherwise, start at the repository root and run the following commands.

```sh
cd desktop
npm ci
./node_modules/.bin/install-electron
npm start
```

Running `npm start` at the repository root starts the backend. Running it in `desktop/` builds the React interface and opens the Mac app. If you started the backend in Terminal, keep it running and use a second tab for the app.

## Build a Mac installer

The app is unsigned. To build it locally on Apple silicon, run these commands in `desktop/` after installing the dependencies above.

```sh
npm run build:arm64
open release/*.dmg
```

Drag Muster to Applications and open it. For Intel support, use `npm run build` to package both architectures. Each build includes the shared views from `web/`.

## Workspace

- **Threads** groups work by Needs you, Running and Recent. Filter by project or press ⌘B to hide the sidebar. Follow live replies, answer questions and queue follow-ups. Closing the window leaves the service and jobs running.
- **Queue** shows follow-ups above the composer. Choose **⚡ Send now** to steer the agent after its current step, or **×** to remove a waiting message. After a stop or failure, **Resume queue** runs eligible messages in order. Individual Inbox holds still need your decision.
- **Review changes** opens file diffs next to the conversation, or over it in narrow windows. Drag the divider or focus it and use the left and right arrow keys. Home and End select the minimum and maximum widths. The app remembers your width when you close the inspector. Activity shows tool results. Pull requests uses the same provider modules, review checks and merge confirmations as the web app.
- **History** searches indexed sessions with ⌘K. Continue writes to the original Pi session. Split forks a Pi session or imports a Claude Code or Codex conversation. New with context adds the session to a draft.
- **New thread** opens with ⌘N. Choose a working folder with the folder button, select a model and attach images. Add up to six earlier sessions. Find sessions uses Pi to rank matches. Start thread or ⌘Enter sends the draft.
- **Inbox** shows requests and their source messages. Start thread links the request and puts an editable draft in the composer. Review it before sending. Prepare and Act are instructions to Pi, not sandbox permissions.
- **Workspace menu** opens Learnings, Automations, Modules and MCP connections. Open original workspace gives you the web controls for advanced features such as compaction settings. The terminal opens in a separate window using the installed web app. With older service builds, press Control and the backtick key in that window to show the terminal.
- **Drafts** stay in memory while switching threads. Send or copy any unsent text before closing the window or reloading.

## Menu bar

- **Menu bar:** the icon shows a number while threads are waiting. The menu lists them; pick one to open it.
- **Notifications:** one per thread each time it starts waiting, except for the thread you're looking at. Turn them off from the menu. macOS asks permission the first time.
- **Window:** **Open Muster** (⌘O), or open the app again from Finder or Spotlight. Links to other sites open in your browser.
- **Start or restart Muster:** from the menu, when the installer's login service is set up. If replies are running, it asks first, because a restart stops them.
- **Open at login:** a checkbox in the menu. Started at login, the app stays in the menu bar without opening a window.

## How it signs in

Muster keeps a random key in its data folder (`desktop-key`, readable only by you). The app reads it and gets a 30-day sign-in, and the window uses the same sign-in, so you never type the password here. The key never leaves your computer. See [SECURITY.md](../SECURITY.md).

## Where it looks for Muster

The app reads the port from `~/.muster/.env` and finds the data folder the way the server does. To point it somewhere else, create `~/.config/muster/desktop.json`:

```json
{"url": "http://127.0.0.1:47831", "dataDir": "~/.local/share/muster", "serviceLabel": "io.agentmuster.muster"}
```

`serviceLabel` is the launchd label used by Start and Restart. Every field is optional.

## Check the shared queue locally

From the repository root, install both sets of dependencies and Electron as above. Use Chrome and a Python environment with the project requirements. Run `npm run build`, `npm --prefix desktop run ui` and `npm run smoke:queue`. The test opens Chrome and, on macOS, Electron with disposable profiles. It starts its own service on a temporary loopback port and uses fake Pi. No provider sign-in is needed.

## Limits

- macOS only for now.
- Voice typing in the window may not work: Electron doesn't include the browser speech service Chrome and Safari use.
- Notifications reach this computer only. For your phone, keep Muster open on the Home Screen.
