# Muster for Mac

Muster for Mac opens a two-pane workspace with an optional inspector for reviewing a thread's changes. The Mac client uses the same local service, session index and Pi jobs as the web app. The [managed test build](install.md#managed-mac-test-build) can set up the service. With a source checkout, install the [local service](install.md#source-installer) separately. If it is offline, the window retries automatically.

## Review an existing task

Open a conversation in **My work** and click **Check what changed** under its title. **Review tools** switches between evidence, context recovery, completion checks and handoff without changing the selected conversation. [See all ten tools](guide.md#review-a-task). To try this branch with fictional history on a build Mac, use the [desktop demo](MUSTER_WAVE_3_HANDOFF.md#try-the-desktop-demo).

## Set up your own workspace

Open the [managed Mac build](install.md#managed-mac-test-build) and choose **Set up my workspace**. When upgrading a recognized older service, finish your current runs before choosing **Migrate**. The service keeps your existing workspace and saves a backup. An unknown process on the port blocks installation.

Choose **Set up workspace**. The wizard checks for local sessions, skips import on an empty profile and offers [work apps](work-apps.md) in either case. Choose **Continue without history** to leave detected sessions alone. The [first-task guide](guide.md#choose-what-to-share) explains each step. Press **⌘B** to show the sidebar. Use **History → Add history** after a fresh start. If you already have a workspace, open **App menu → Workspace setup**. Use **My work** to return to threads you have started. Closing the window leaves the menu bar app running. Choose **Quit** from the menu bar to exit the desktop app.

## Try the offline preview

From the repository root, run the following in Terminal. Install both sets of dependencies. Both renderers use the root packages. The Electron version should print `v45.5.0`.

```sh
npm ci
cd desktop
npm ci
./node_modules/.bin/install-electron
./node_modules/.bin/electron --version
npm run preview
```

The window says **Offline preview**. The sample service runs in memory. It does not read your Muster configuration or call Pi, Teams or a code host. Quit the preview to reset its sample conversations. Service controls and external links are unavailable.

1. Choose **Find region** to see sample Pi, Claude Code and Codex sessions. Select **Add source** on the first two.
2. Type “Recover the 64 missing accounts in the nightly export.” Choose **Start with 2 selected sources**, review the draft and send it.
3. Choose **Review changes** and open **accounts.ts**. Read the simulated test results. Select **Hold off**.
4. Review the suggested lesson and choose **Keep**. Inspect the disabled weekday review in **Automations**. Ask again about staging to see the kept lesson applied.
5. Use **Reset & replay** to reset all simulated changes. Choose **Check webhook retries** for the queue scenario. Pause and resume the simulation using the sample toolbar.

## Connect to your local service

Install and start the [local service](install.md) first. Check [its health endpoint](http://127.0.0.1:47831/api/health) for `{"ok":true}` on the default port.

If you already ran the preview, quit it with ⌘Q and run `npm start` in the same `desktop/` directory. Otherwise, start at the repository root and run the following commands.

```sh
npm ci
cd desktop
npm ci
./node_modules/.bin/install-electron
npm start
```

Running `npm start` at the repository root starts the backend. Running it in `desktop/` builds the React interface and opens the Mac app. If you started the backend in Terminal, keep it running and use a second tab for the app.

To record the synthetic scenario with FFmpeg on your PATH, run `npm run record:demo` from the repository root after building the desktop UI. The script saves an MP4 and stills under `.data/walkthrough/`. Set `MUSTER_SAMPLE_APP` to the packaged executable to exercise a built app. For comparison, start the export task once without sources and then repeat it with two region matches. The first run asks about the missing mapping. The second shows the sample change. The interactive recorder measures neither network download nor a new user’s completion time.

## Build a Mac installer

Use the [managed build instructions](install.md#managed-mac-test-build) to include the service. For the client-only build, follow the steps below.

The app is unsigned. To build it locally on Apple silicon, run these commands in `desktop/` after installing the dependencies above.

```sh
npm run build:arm64
open release/*.dmg
```

Drag Muster to Applications and open it. Intel compatibility has not been verified. Each build includes the shared views from `web/`.

## Workspace

- **My work** groups threads by Needs you, Running and Recent. Filter by project or press ⌘B to hide the sidebar. Follow live replies, answer questions and queue follow-ups. Closing the window leaves the service and jobs running.
- **Queue** shows follow-ups above the composer. Choose **⚡ Send now** to steer the agent after its current step, or **×** to remove a waiting message. After a stop or failure, **Resume queue** runs eligible messages in order. Individual Inbox holds still need your decision.
- **Review changes** opens file diffs next to the conversation, or over it in narrow windows. Drag the divider or focus it and use the left and right arrow keys. Home and End select the minimum and maximum widths. The app remembers your width when you close the inspector. Activity shows tool results. Pull requests uses the same provider modules, review checks and merge confirmations as the web app.
- **History** searches indexed sessions with ⌘K. Resume original appends to an eligible Pi session. Continue in Muster opens a separate thread. Start related task retrieves relevant excerpts on send.
- **New thread** opens with ⌘N. Choose a working folder with the folder button, select a model and attach images. Add up to six earlier sessions. Find sessions uses Pi to rank matches. ⌘Enter searches with Pi. Start now sends a task without sources. With selected sources, review the draft in the new thread and choose Send.
- **Inbox** opens messages, grouping context and request actions in the inspector. Prepare or Act links the request and puts an editable draft in the composer. Review it before sending. Prepare and Act are instructions to Pi, not sandbox permissions.
- **Workspace menu** opens Modules and MCP connections. Learnings and Automations are visible below the thread list. Use the terminal button or Ctrl+backtick for a docked shell.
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

## Check the shared workspace locally

Install both sets of dependencies, Electron, Chrome and the Python requirements. Build both renderers with `npm run build` and `npm --prefix desktop run ui`. Run `npm run smoke:queue` and `npm run smoke:actions`. Keep the compiled assets in place until the test finishes. The first suite runs the offline story, then starts a temporary service with an isolated home, a fixture Pi process and a separate Chrome target. It checks Mac and web workflows, mobile layout and offline recovery. The second suite checks saved conversations and conditional controls with local fixtures for provider decisions and OS permissions. Set `MUSTER_CAPTURE_DIR` for the first suite to save screenshots. See the [action inventory](WAVE_2_ACTIONS.md) for coverage and remaining checks.

## Limits

- macOS only for now.
- Voice typing in the window may not work: Electron doesn't include the browser speech service Chrome and Safari use.
- Notifications reach this computer only. For your phone, keep Muster open on the Home Screen.
