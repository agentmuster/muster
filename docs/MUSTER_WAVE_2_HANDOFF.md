# Muster Wave 2 | Codex handoff

**15 December 2026 · Design and implementation plan · First iteration preserved, Wave 2 implementation and validation in progress**

**Decision.** Build on the web application and keep the Mac split view. Both clients should use the same React components, state transitions and service contracts. Electron handles the parts that need macOS. A developer should be able to try Muster without a provider account, connect their own work when ready and return to the same thread from the web.

**Product promise.** Find work across Claude Code, Codex and Pi, bring the relevant context into a Pi thread, review the result and teach Muster what to do differently next time.

## Implementation log

### 23 December 2026 · Shorter Composio setup

The [work apps step](../web/work-apps.tsx) explains whose Composio account is used, links to plan details and keeps connection optional. The first install still requires confirmation. Once installed, **Connect** starts the selected app’s flow directly. Muster checks approval automatically after opening the browser. A manual check remains available under **Already approved in the browser?**.

Both renderer builds, both TypeScript checks, 206 Node tests, 29 Python tests and the two desktop setup journeys passed. The packaged Apple silicon app also passed the isolated work-app test. These flows use simulated provider approvals. A separate first-run workspace on the development Mac reached Welcome and detected local Pi, Claude Code and Codex session files while the older service stayed online. Live approval and preview checks remain pending.

### 23 December 2026 · One guided setup with optional work apps

**[Mac onboarding walkthrough](images/muster-onboarding.mp4)** (2 min 26 sec). Two isolated profiles show the desktop wizard at `443033f`. The first imports sample Pi, Claude Code and Codex sessions, previews Slack, Teams and Confluence through a simulated connector, and uses a local model to continue a task. The second starts at 2:08 with no sessions and skips account setup. The video uses edited desktop captures and on-screen instructions. Sign-ins and replies are simulated.

**Developer outcome.** Start with a real task, whether it comes from a local coding session, an incoming request or a blank project. The [2025 Stack Overflow developer survey](https://survey.stackoverflow.co/2025/ai) found that more developers distrusted AI output than trusted it. Keep the original evidence visible and let the developer review a suggested brief before it affects a task. Treat the share of users with existing sessions as a hypothesis.

- [Mac launch](../desktop/managed-host.mjs) combines first-run choices into one prompt. The [shared wizard](../web/setup.tsx) checks directory entries and suggests the applicable steps. A complete empty scan skips history. Partial checks keep the review available. The older **Use existing work** and **Start fresh** welcome buttons described below have been retired.
- [Work apps](work-apps.md) is optional for every profile and can be reopened independently. The [local connector](../server/work-apps.ts) uses Composio for Slack, Teams, Confluence Cloud and Outlook. The CLI is downloaded and verified only on request. Hosted sign-in and connection selection stay separate from Pi credentials. There is no shared project key.
- A developer can preview recent items on demand and bring one into an editable draft. Ticket IDs narrow the local session search. Only a chosen session contributes context. A separate, explicit model request prepares a goal, a first check and a verification step from the draft text. The user can discard that suggestion or add it to the original.
- Ongoing Inbox checks use separately reviewed and enabled [modules](modules.md). Bound modules specify the selected account on calls and use independent cursors, item IDs and conversation groups. Removing the local binding pauses the module. Existing CLI configurations retain their previous behavior.
- The [post-build suite](../scripts/verify-onboarding.sh) covers an empty profile, an existing workspace, optional account and site selection, scoped previews, ticket matching, a real Pi request to a local model fixture, cancellation, restart, draft review, installation and migration. [Connection tests](../test/work-apps.test.ts) cover wrong identities, stale approvals, denied access and private state.

**Mac verification.** The Apple silicon disk image passed `hdiutil verify`. The mounted application archive and service matched the build. The packaged app and extracted service ran against an isolated home. A separate network check installed the pinned Composio CLI and cancelled the real sign-in before approval. The official [Slack, Microsoft Teams and Outlook modules](https://github.com/agentmuster/muster-modules/tree/d65c4644b45e88b0ee43842905af3d1fc0a792ca/packages) completed feed checks against simulated provider responses, with explicit account IDs.

**Live acceptance remains separate.** Before recommending a production rollout, use [the acceptance checklist](work-apps.md#release-checks) with real consent screens, workspaces and a clean macOS installation. Validate time to first useful draft, the ability to explain what was shared, switching accounts, and successful return to the task. Keep message content, account labels and paths out of analytics.

### 17 December 2026 · Saved accounts after restart

The isolated upgrade preserved the thread, model choice and Pi credential file, but initially showed the Codex account as disconnected. The provider list depended on Pi’s in-memory availability check. With the same stored account the SDK returned false when that check was disabled and true when enabled, without a network request or credential change. The [connection service](../server/connections.ts) now allows the initial local refresh and disables remote catalog requests. The [cold-start fixture](../test/fixtures/saved-provider.mjs) starts a separate process to check a saved provider, a provider without approval, zero fetches and unchanged credential bytes. A saved account and an explicit successful model request remain separate states. The optional test result is per service process.

**Upgrade verification.** The corrected disk image was mounted and its application and embedded archive were checked against the build. The isolated Mac service and desktop app were then upgraded. The saved thread IDs, setup record and selected model matched before and after. Codex was recognized without a new sign-in or a second paid test. The desktop window reopened with History still off. Discovery distinguished the saved Muster session from the empty external tool folders. The regular service remained on its original process.

**Post-build verification.** The unsigned Apple silicon image passed integrity checks and all nine stages of the [sequential test suite](../scripts/verify-onboarding.sh) without retries or timeout changes. This included both type checks, 198 Node tests, 29 Python tests, the shared wizard, web and desktop workspace scenarios, installation, rollback and both migration paths. The first setup progress response took 9 ms. First search after migration took 4,192 ms with the old service stopped and 1,573 ms with it running. Fixture accounts and a local model exercised project and global lessons. The live Codex sign-in, local transcript snapshot and upgrade checks are documented separately. A real Claude subscription and a fresh macOS installation remain unverified.

### 17 December 2026 · Discovery, choice and return to work

- The [shared wizard](../web/setup.tsx) and [directory check](../server/discovery.ts) count session files before import, separately identifying the workspace’s own Pi files. The check reads directory entries, caps the scan, reports incomplete results and never returns file names. The sample remains separate. **Start fresh** survives reloads and bypasses import. **History → Add history** opens the scope controls directly.
- Local search is the primary action. Project filters and optional model-based learning are separate disclosures. A zero-result range can be widened for review before any new messages are indexed. Searching recent work now finds phrases and tickets inside approved messages as well as titles and folders.
- Task suggestions use recorded activity and Git checkouts. If a session started above one or more repositories, choosing a child sets the draft’s folder. If the original folder is unavailable the user chooses a replacement. **Continue in Muster** defaults to an unsent copy, including for Pi. Resuming the original Pi session takes a separate choice.
- **My work** holds saved conversations. The first draft points back to the sidebar. During visual review the History badge briefly showed zero against a populated index. The workspace now reloads the list on leaving setup and displays the indexed total when there is no search query.
- The [archive scenario](../scripts/smoke-history.mjs) exposed copied files appearing newer than their messages. Recent tasks and history cards use the last included message date. File timestamps still detect active writers and changes. Earlier indexes fall back to a labeled file date until the next full refresh. A [regression test](../test/indexer_test.py) reverses file and conversation recency, checks that tool results do not move the date, and verifies a one-time backfill.
- The [guide](guide.md#choose-what-to-share) covers the two live paths, the offline sample, location of the original data and the separate learning approval.

**Local acceptance.** A metadata-only check found files from all three tools in the regular profile. A temporary service with its own home, an empty project folder and no provider access indexed a read-only snapshot of this development chat. A message-only query found the same Codex source in setup and in workspace search. The original working folder was outside the test workspace. Selecting a permitted folder produced an unsent, context-backed draft that appeared in My work. The copy and corresponding bytes of the active source had matching SHA-256 checksums before and after. The temporary profile and index were removed. No other personal conversations were imported. Real Claude subscription approval and an installation on a fresh operating system still require separate evidence.

### 17 December 2026 · Plan for the first workspace

Design for a developer installing Muster for the first time who already uses coding tools. The proportion with history is a hypothesis. The account holder has now also confirmed a first reply in a new Muster thread on the isolated profile.

1. Check the service computer for session files, without opening conversations or contacting a provider. Distinguish missing, empty, incomplete and inaccessible sources. Show one recommended next step, a clean start and the separate sample.
2. Remember the chosen path through installation, sign-in and restarts. Keep a 90-day default, offer date and project controls, and ask separately before model-based learning. Local search must work without credentials.
3. After approval, report indexing results and teach people how to recover from an empty range. Use actual project and session evidence to suggest work. Let the user review an unsent draft while preserving the original conversation.
4. Make My work, History and Learnings easy to find after setup. Support adding history later without repeating account setup or losing the first thread.
5. Verify both entry paths, sample isolation, saved settings, scoped search and corrections, a real local history snapshot and desktop upgrades. Record live provider checks and a clean OS install separately from fixture results.

### 17 December 2026 · Live Codex approval and history discovery

The account holder completed ChatGPT sign-in, selected a Codex model and ran **Send test request**. The isolated desktop service confirmed the selected model was verified. Setup reached History with indexing idle and no history approved. This verifies one live Codex connection. Claude subscription verification and a fresh macOS installation remain open.

The [history indicators](../server/app.ts) check for local source directories under the service’s home folder. The [indexer](../engine/indexer.py) reads files under those directories after the user chooses a scope. The isolated profile had none of the three source folders. The normal Mac profile contained session files for all three tools. Only file metadata was checked. No personal sessions were copied or indexed for this check. A provider login does not synchronize transcripts across profiles.

### 17 December 2026 · First setup response

On a cold launch two diagnostic reads exceeded the desktop client’s five-second deadline while Python loaded the search libraries. [Setup progress](../server/connections.ts) now starts a single background check, immediately reports **Checking…**, and keeps login and progress requests available. Python still imports the search libraries and the native terminal still launches a child before either check can pass. The [regression test](../test/setup-progress.test.ts) blocks a simulated cold check until two clients have received progress. The [managed installer test](../scripts/smoke-install.mjs) measured 10 ms to the first status response on this Mac and verified the final results separately.

One earlier live migration check exceeded the same deadline during a run that included two macOS sleep periods. The logs establish overlap only. Two separate reruns returned the expected first search result in 4,605 and 4,254 ms. The subsequent complete recovery build passed all nine stages and returned the same result in 1,873 ms. No client timeout was increased.

**Latest verification.** The rebuilt Apple silicon image and embedded service passed integrity checks. All nine stages of the [post-build run](../scripts/verify-onboarding.sh) passed sequentially without a retry, including 195 Node tests, 27 Python tests and both migration paths. The first search took 1,976 ms after a stopped migration and 1,884 ms after a running migration. These automated runs used local fixtures. The separate live Codex check is recorded above.

### 17 December 2026 · Recovering an interrupted sign-in

A second desktop login replaces the previous desktop session. During live testing a diagnostic client also used desktop sign-in. That could revoke the visible window’s session while leaving Pi’s pending request locked to its former owner. Use a separate authenticated web session for monitoring. The service now aborts a request immediately when its session is revoked. A different live session sees only the time remaining, never the original prompt, code or authorization link. It can start again when the first request ends. Setup checks the five-minute deadline after the computer wakes, even when the provider ignores cancellation.

The [two-window test](../scripts/smoke-onboarding.mjs) verifies session replacement, rejected stale cancellation requests, isolation of private prompts and automatic recovery. The [expiry test](../test/connections.test.ts) advances the clock while the provider leaves a prompt open. Both passed. The isolated Mac profile retained its installed packages and stayed on Accounts after the update. Live subscription approval still requires the account holder.

### 17 December 2026 · Subscription sign-in walkthrough

A fresh local profile on an Apple silicon development Mac installed all four packages online from the managed disk image. The first Codex attempt reached OpenAI, which displayed `invalid_auth_step`. The local callback listener was running. Pi had no saved Codex login afterward and no model request ran. This error occurred before model testing. The provider’s diagnostic alone does not identify a cause. The profile used private data and credential directories and shared the Mac’s browser and operating system.

The shared [sign-in screen](../web/setup-sign-in.tsx) now separates account choice, browser approval and optional model verification. The Mac app opens ChatGPT once for a new browser sign-in. The web client offers an explicit link. A failed browser page can leave the local app waiting until the attempt expires. **Restart ChatGPT sign-in** cancels the old request before obtaining a new link. Manual entry is behind a disclosure for successful approvals that could not reach the local callback. Device codes go only on the provider’s page. See [the account walkthrough](guide.md#choose-what-to-share).

**Regression coverage.** The [onboarding smoke test](../scripts/smoke-onboarding.mjs) runs Pi’s actual method selection and generates browser links locally. Chrome intercepts the provider page to simulate a rejected attempt. A restart must replace the old authorization state. The [device-code fixture](../test/fixtures/onboarding-auth.mjs) exercises reload and cancellation without contacting OpenAI. The Electron check counts browser launches across a progress poll. These checks passed alongside both TypeScript configurations, 193 Node tests and 27 Python tests. Live account approval and a real model response are tracked separately.

### 17 December 2026 · Guided onboarding and the first working session

This increment continues [Wave 2 PR #2](https://github.com/agentmuster/muster/pull/2) on `feat/wave-2-shared-workspace`. Its base remains [the first Mac iteration](https://github.com/agentmuster/muster/pull/1). The entries below describe earlier builds. For the current user flow see [the first-task guide](guide.md#choose-what-to-share) and [managed Mac builds](install.md#managed-mac-test-build).

**Installation and recovery.** The Mac host and managed CLI use the same [lifecycle](../desktop/lifecycle.mjs). The desktop key challenge verifies service identity before sign-in. Migration of a running source install additionally checks the installer definition and compares the login service PID with the listening process. It requires explicit confirmation, checks again before stopping, backs up the workspace and original login definition, and restarts the old service if replacement fails. Unknown listeners block replacement. The managed app includes Node, CPython, local search, the native terminal and a tested Pi fallback. The developer source installer still needs its build tools.

**Shared setup.** The [wizard](../web/setup.tsx) resumes from a [revisioned service record](../server/setup.ts). The service [stages and verifies Pi](../server/pi-install.ts) with Subagents, Dynamic Workflows and Claude Bridge before adopting a release. It records exact versions. Account setup runs only on the host. [Provider connections](../server/connections.ts) use Pi authentication or the official Claude Code client. A listed model can still lack access. Only a user-requested test returning the expected answer earns a verification mark. A provider is optional for local history.

**History and learning.** The [indexer](../engine/indexer.py) applies a fixed start date per message before building titles, excerpts, search, context and learning candidates. A fresh selection defaults to 90 days. Users can change the date range, include all dates, select an actual repository under the folder where a session began, or skip history. A new scope gets a separate index. The initial [learning run](../server/lessons.ts) reads a chronological snapshot, redacts the prompt, checkpoints successful batches and holds uncertain assignments out of active prompts. Ongoing learning and Coach have independent controls. Provider failures leave local search usable.

**First task.** My work holds Muster threads. History provides the original evidence. Resume original is available for eligible Pi sessions. Continue in Muster creates a separate thread. Start related task retrieves matching excerpts on send. The owner reviews the working folder, model and draft before sending. The thread menu reports the sources and rules supplied to Pi. A return visit can reopen the last thread on that client.

**Evidence from isolated Apple silicon tests**

- Both TypeScript configurations and both renderer builds passed, as did 193 Node tests and 27 Python tests. A fresh online install resolved Pi 1.10.0, Subagents 0.90.0, Dynamic Workflows 3.17.0 and Claude Bridge 0.13.3. A simulated failed update kept the same working launcher and user settings. Future installations resolve the latest stable versions again.
- The unsigned Apple silicon disk image passed the macOS disk image checksum check. Its embedded service matched the release manifest. The installed service verified all three extensions, the bundled Python and terminal, Codex OAuth discovery and OpenRouter API-key support under the login agent’s restricted environment.
- The [onboarding smoke test](../scripts/smoke-onboarding.mjs) starts without a Pi installation and uses an empty npm cache. It exercises offline fallback, preserved settings, cancellation, Pi's OpenRouter key flow with a disposable value, an HTTP 401, a successful model check, three history formats, a parent folder with a nested checkout, a cutoff-spanning conversation, reload during preparation and an unsent draft. A local model fixture captured the next real Pi request and confirmed project and global rules were supplied while excluded text stayed out. Electron opened the shared workspace and re-entered setup.
- The [learning tests](../test/lessons.test.ts) inject a quota failure, retry over 6,004 substantive messages and 14,001 acknowledgements, then repeat the import to check deduplication. Date and stale-window tests cover all three sources and invalid scope records. The [HTTP tests](../test/http.test.ts) reject sign-in operations from forwarded requests.
- The queue and action smoke suites passed on desktop Chrome, touch-emulated mobile web where applicable, and Electron. Run these against a completed build. One desktop terminal check timed out during a concurrent rebuild and passed in isolation.
- The managed installer tests use temporary login agents and isolated data. They cover corrupt archives, an occupied port, no provider, failure and retry of an empty scan, native terminal launch, update, rollback and removal with retained data. Both [stopped and running source migrations](../scripts/smoke-migration.mjs) use the preserved first iteration. The tests verify the backup and the original credentials, search, threads, preferences, automation and source checkout.

**Timeout investigation.** Run [the post-build checks](../scripts/verify-onboarding.sh) after both renderers and the managed service have finished building. They run one suite at a time, keep separate logs and stop on the first failure. The first full sequence exposed a five-second timeout during the first search after live migration. In a separate reproduction, opening a current SQLite index rewrote its schema marker and waited behind a writer. A one-session lookup took 5.37 seconds with that lock held and 0.056 seconds after removing the write. This isolates a contention problem. The original migration run did not record a lock trace. Small indexes also skip loading the numerical libraries until a semantic model is needed. A regression test holds an uncommitted update, sets the reader's lock wait to zero and verifies the prior committed title remains searchable.

**Final post-build run on December 17.** After packaging the search fix and verifying the DMG and embedded service, all nine stages passed in sequence without retries or timeout errors. The first lookup returned the expected prior session in 1,975 ms after migration of a stopped service and 1,901 ms after migration of a running one. Both used the same five-second client deadline. The migration fixture contained one session. Larger workspaces can take longer.

**Release validation still open.** The Mac disk image is an unsigned test build. These checks used temporary home directories on a development Mac and local model responses. A clean physical Mac or VM, live subscription approvals, real billing and an unaided newcomer walkthrough remain separate checks. No distribution release or production workspace migration is part of this increment.

### 15 December 2026 · Unified workspace and scoped setup

Both entry points now render [Workspace](../web/workspace.tsx). One CopilotKit conversation, [composer](../web/composer.tsx), thread channel, finder, Inbox and review and management panels serve both clients. The Mac host supplies native navigation, a folder picker and notifications. The inspector docks shared panels, preserves management edits during switches and supports keyboard and pointer resizing. The original baseline remains on its branch.

The service now verifies a challenge tied to the data folder before exchanging a desktop credential. A fresh setup pauses history and Coach. A saved source choice controls automatic, manual and finder indexing. Each new scope has separate index files. Existing histories and saved preferences are retained. A separate learning choice governs background learning and Toolsmith.

The in-memory walkthrough now covers two sources, an editable thread, the export diff, deferring staging, reviewing a lesson and a disabled automation, replay and applying a kept lesson. The browser sample rejects live API requests in the test harness. The Mac preview uses a separate profile and host. Template exports contain an allowlisted prompt preset and schedule only. Imports are local, editable and disabled.

### 15 December 2026 · Acceptance and delivery

[PR #2](https://github.com/agentmuster/muster/pull/2) is stacked on the unchanged first iteration at `5aae161`. No public release has been made. The entries below are the current status. Earlier entries are retained as a record of discoveries and fixes.

| Phase | Evidence on this branch | Remaining validation |
| --- | --- | --- |
| 2A · P0 | Both entry points render the shared React workspace. A fresh dependency install, both TypeScript checks, both production builds, 13 standalone desktop tests and the full suite of 189 Node and 24 Python tests passed. The builds still emit bundle-size and dependency warnings. | Maintain the inventory as features change. |
| 2B · P0 | Chrome, touch-emulated Chrome and Electron exercised live threads with fixture Pi. Ordered queue delivery, hold and resume, duplicate prevention, delayed navigation, switching with an unsent image, reload and the same persisted conversation across clients passed. Narrow Mac review restores focus after Escape. The context inspector shows the folder, model, thinking level and selected sources. | Physical Home Screen, Notification Center delivery, real microphone and live account checks remain. One Mac reload exceeded the original 10-second UI wait during concurrent builds. The service had the complete ordered messages. A repeat passed with a 20-second diagnostic wait. |
| 2C · P0 | The [inventory](WAVE_2_ACTIONS.md) records 235 shared actions exercised on both clients and 11 platform cases. [Workspace checks](../scripts/smoke-queue.mjs) cover sample and live fixture flows, MCP, the [module lifecycle](../scripts/smoke-module.mjs), a real terminal and browser control. [Additional checks](../scripts/smoke-actions.mjs) exercise saved rich output, questions, background work, source selection, file downloads, fake PR approval and Inbox, learning and Toolsmith decisions. Neither client needed the original browser entry point. | Physical permissions and external accounts remain separate. Fixture responses verify controls and request contents. They cannot prove every provider outcome or every edge case in the check column. |
| 2D · P0 | [GUI and CLI](install.md#managed-mac-test-build) share one versioned installer. It checks architecture, protocol, archive digest, service identity and sign-in. In an isolated macOS login agent the [install test](../scripts/smoke-install.mjs) verified custom port, no provider, reuse, busy port, incompatible and corrupt releases, index failure, empty index, retry and scoped search. Staging, explicit rollback and removal preserved seeded data. [Lifecycle tests](../test/lifecycle.test.ts) simulate activation failure and active jobs. The [source migration test](../scripts/smoke-migration.mjs) uses the first iteration at `5aae161` and verifies the retained checkout and previous login service definition. | The managed update and rollback used separate staged copies of the same version. Verify an older deployed release on a clean Mac, redistribution terms, native signing, notarization and supported architectures before distribution. |
| 2E · P1 | The [recording](images/muster-sample.mp4) lasts 52.5 seconds. It uses the packaged Mac preview and sample data. Automated checks compare the same task without history and with two sources, keep a lesson, review a disabled draft and apply the lesson to the next run. Browser sample tests reject attempts to reach a live API. | Independent first-use and timed newcomer trials are still needed. The recording starts in a ready sample. It measures neither download time nor a first-time user. |

**Results from the second audit.** A new question could inherit a disabled submit button if it immediately replaced an answered question. Each question now owns its input state. A browser notification opt-out survives reload, removed files lose their chat links and keyboard users can open listed paths with Enter or Space. The inspector honors a provider settings link even after a previous visit. Automated cases cover browser notification denial and retry, tray controls and click navigation through a captured notification, dialog cancellation and selection through the Mac picker boundary, and final speech results delivered twice. Physical permissions are still unverified.

The browser test previously printed a passing input result before all sockets had closed. It now releases the temporary connections and timer. Reruns must exit successfully. Keep the compiled renderers unchanged during browser checks. Replacing lazy-loaded assets during an earlier run prevented a terminal panel from opening.

**Migration evidence.** A disposable first-iteration source service created a thread, a lesson, a disabled automation, credentials, saved preferences and a searchable Pi session. The installer refused to replace it while running and required explicit migration when stopped. The managed service read the saved data and search results. Uninstall restored the prior login service definition and retained the checkout and account files. Both versions used this Mac and the baseline reused the checkout's installed JavaScript dependencies.

**Local build.** On arm64 macOS 15.7.4 the unsigned disk image is about 407 MiB. The runtime includes Node 24.24.0, CPython 3.12.16, the indexer dependencies, a tested native terminal module and optional Pi 1.5.2. The installer smoke test checks thread, settings, credentials, a lesson, a disabled automation and a query against the selected history scope. It removes its test login agent. No existing service needs to be stopped to run this test. The test image is an engineering artifact. This Mac had no Developer ID Application identity available for distribution.

**Reproduce.** Follow the installation commands in §10. Run `npm run smoke:queue` and `npm run smoke:actions` with Chrome and Electron installed. For a packaged service, run `npm run smoke:install` and `npm run smoke:install -- --migrate` on macOS. Set `MUSTER_CAPTURE_DIR` to save sample and fixture screens. The [managed build instructions](install.md#managed-mac-test-build) cover packaging and lifecycle checks. With FFmpeg available, `npm run record:demo` records only the isolated sample. Sample mode replaces the live workspace with fictional content. Anything typed or attached by the presenter remains visible.

The approved sequence defines P0 and P1. It does not list a separate P2 backlog. The remaining acceptance work above is part of the original definition of done.

### Historical checkpoint · Architecture and acceptance review

**Wave 2 remains in progress.** Reviewed [PR #2](https://github.com/agentmuster/muster/pull/2) at `24d2b9d` against the original handoff and [PR #1](https://github.com/agentmuster/muster/pull/1) at `5aae161`. Both were open. The four commits in #2 cover the first shared workflow. Keep the original workspace available.

| Wave | Verified at this checkpoint | Still required |
| --- | --- | --- |
| 2A | The queue works across both clients. The [inventory](WAVE_2_ACTIONS.md) has 246 checks. The installer experiments used isolated homes on Apple silicon. | Repeat installation and discovery in a clean macOS account or VM. Finish binary compatibility and redistribution checks before choosing a release format. |
| 2B | Both builds use the queue controls, thread channel and per-thread draft store. The Mac inspector resizes and restores its width. | Unify thread selection, API calls, typed events, stream reconciliation, composer, finder, history and context. The navigation, attachment and focus failures below need regression tests. |
| 2C | Both clients import several existing panels, including PRs, Automations and Learnings. | Move content out of modal containers, finish the inspector and close the action gaps. Shared imports alone do not establish parity. |
| 2D | The health check rejects redirects and HTML listeners. | A generic JSON success still passes. Verify service identity and compatibility, enforce source choices before indexing, implement resumable setup and validate signed install, upgrade, rollback and data retention. |
| 2E | Preview can demonstrate search, review and queue actions without a provider. | Preview returned 404 for lessons, Coach and automations, including after choosing Hold off. Finish the connected sample story, reset, privacy controls, template sharing and timed trials. |

**Independent checks.** A clean export of #2 passed both installs, both type checks, both builds, 184 Node tests (including 13 desktop tests), 23 Python tests and the [queue walkthrough](https://github.com/agentmuster/muster/blob/24d2b9d3a652ec6aef9c4d113a38eda3041ce25f/scripts/smoke-queue.mjs). The web build still reports large chunks and third-party directive warnings. Vite module output and the esbuild input list each showed one React and one React DOM package at 19.3.1 per renderer. Mac aliases React and substitutes its own patch viewer. The [web entry](https://github.com/agentmuster/muster/blob/24d2b9d3a652ec6aef9c4d113a38eda3041ce25f/web/main.tsx) and [Mac state](https://github.com/agentmuster/muster/blob/24d2b9d3a652ec6aef9c4d113a38eda3041ce25f/desktop/ui/state.ts) still define different thread types and API wrappers. Web retains CopilotKit, while [Mac](https://github.com/agentmuster/muster/blob/24d2b9d3a652ec6aef9c4d113a38eda3041ce25f/desktop/ui/conversation.tsx) handles text deltas separately.

**Additional hands-on checks with synthetic data.** With Electron and 768 px Chrome viewing one running thread, an image queued from Mac appeared in both clients. Two Enter presses on web queued one message. Remove on web, Send now on Mac, Stop on web and Resume on Mac produced the expected order and unique user message IDs after both clients reloaded. A separate Chrome check observed one active thread EventSource after each switch and restored a follow-up added during a network interruption without a page reload. These extra probes are separate from the committed smoke script. Physical phone PWA and live-provider behavior remain unverified.

| Reproduction | Observed result and required behavior |
| --- | --- |
| Fresh profile with one synthetic Pi session. Start the service, wait for the initial index and search before choosing sources. | Both revisions indexed the session locally. [Startup, timer, manual, reload and finder paths](../server/app.ts) need to honor saved source choices for fresh installs. Learning consent is separate. |
| Open A then B. Delay the web request for A during Back, immediately go Forward to B, then release A. | Both revisions returned to A, including its queue and URL. Only the most recent navigation should update the selected thread. |
| Type text and attach an image without sending. Switch to another thread and back. | On #2, Mac retained both and web retained only text. On #1, web lost both. The second editor stayed empty. Retain attachments per thread and clear them only after a successful send. |
| At 1000 px on Mac, focus Close inspector and press Escape. | Focus went to the document body. Return focus to the control that opened the inspector. |

### Historical checkpoint · 2A

- Fetched upstream. PR #1 was open and mergeable. Created `feat/wave-2-shared-workspace` from its tip `5aae161`, with `origin/main` at `24cfb48`. Keep the stack separate until #1 lands.
- The [action inventory](WAVE_2_ACTIONS.md) tracks 246 actions and checks across both renderers. Of those, 42 are marked as Mac gaps. Shared code alone does not count as tested parity.
- Built a disposable archive of the base before testing. All 178 Node and 23 Python tests passed, including the two-run HTTP event stream. Run with a synthetic home outside `/tmp`, which the file-sharing tests deliberately allow.

**Clean branch validation.** Exported the staged source into an empty directory. Root and desktop `npm ci`, both TypeScript checks, both renderer builds, all 13 standalone desktop tests, `npm test` (184 Node tests including desktop, 23 Python tests) and `npm run smoke:queue` passed. The web build still warns about large chunks and third-party directives. The HTTP event-stream test passed on both revisions. The historical stall did not reproduce. The test now closes its stream even after failure and checks the queue snapshot.

**First slice implemented.** [Queue controls](../web/queue.tsx), the [thread channel](../web/thread-channel.ts), [in-memory drafts](../web/thread-drafts.ts) and [queue contracts](../shared/queue.ts) now serve both layouts. The service owns queue order and includes the queue and hold flag in reconnect snapshots. Each selection has one thread event stream. A slow poll cannot overwrite a newer queue event, and the client never appends a late POST response. CopilotKit still owns the web conversation. Mac keeps its split view, with a draggable, keyboard-adjustable divider that remembers its width locally.

**Parity evidence.** `npm run smoke:queue` exercised production builds with synthetic data on desktop Chrome, touch-emulated mobile Chrome and Electron. Queue during streaming, collapse, expand, inspect an image, remove, send now, stop, resume and reload all passed. The test checks ordered and unique saved messages, a retained draft after switching threads, a distinct second editor, inspector resize and reopening the Mac thread on web. Mobile also exercised a failed send, the offline shell and recovery. [Checklist and tests](WAVE_2_ACTIONS.md#queue).

**Live-only defect found.** Electron's protocol forwarding omitted Origin, so the service rejected the first real Mac queue POST with 403. The [host relay](../desktop/muster.mjs) now restores a missing header only for JSON API posts from recognized pages on the configured origin. The service's Host, Origin and session checks remain in force. Unsupported origins and missing referrers are covered in [desktop tests](../test/desktop.test.ts).

**At the original checkpoint.** Start 2B by testing delayed navigation, image drafts and inspector focus. Share the composer and attachment lifecycle, slash command selection and long pastes. Keep web CopilotKit in place. Recheck the renderer dependency graphs after extraction, then verify stream reconciliation, long disconnects, display preferences, tool events and a real installed phone PWA.

### Historical checkpoint · Installer feasibility

Exploratory measurements on one Apple silicon Mac, macOS 15, with isolated homes, loopback ports and synthetic data. These were separate local experiments. The release format and production install path remain open.

| Check | Result and follow-up |
| --- | --- |
| Independent desktop | Built an unsigned arm64 app with Electron 45.5.0 and electron-builder in directory mode. With a fresh app profile, no service and only system binaries on PATH, launching with `--preview` reached the sample queue in 2.11 s and Send now worked. The app occupied about 269 MiB on disk. Its ZIP was 116 MiB. The timing included automation startup and one navigation. |
| Private service | Staged the 0.1.0 service from `npm pack` on the built PR #1 base. Included `tsx` in production dependencies for this experiment, since the service entry is TypeScript. Launched with a private arm64 Node 24.24.0 and standalone CPython 3.12.16 with the requirements installed. The service tree with runtimes occupied about 1.2 GiB and compressed to 252 MiB before pruning. Pi and Electron were separate. No release assets were published. |
| Startup and discovery | On first start the HTTP probe passed after 1.05 s and desktop-key sign-in plus status after 1.32 s. A second client discovered the same service from the temporary install's custom port and data folder. Existing Pi 1.5.2 in a clean home returned zero models, separately from healthy service and sign-in. No live prompt was sent. |
| Busy port | A second service failed with `EADDRINUSE`. The original desktop check accepted an unrelated 200 response. The updated check rejected that listener, disallows redirects and accepted the staged service. A generic JSON success response still cannot prove identity or compatibility. Add version and installation checks before automatic reuse in 2D. |
| Native terminal | Direct node-pty 1.1.0 loaded, but spawning failed with a non-executable helper. The existing [terminal loader](../server/terminal.ts) repaired the mode in a writable copy. A fixture shell produced the expected marker and exited 0. Set execute permissions before signing a read-only bundle. |
| Indexer | The private interpreter indexed one synthetic Pi transcript with two chunks and zero errors. Searching for `region` returned the expected excerpt. A one-session corpus skips semantic indexing. Check a larger fixture before sizing retrieval. |
| Redistribution and signing | Inspected local Node, Python, node-pty, Electron and wheel notices and Pi package metadata. Preserve third-party notices, including native libraries bundled in scientific wheels. Complete the transitive license review before distribution. Test Intel separately, sign nested executables and libraries, enable hardened runtime and follow [Apple’s notarization process](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution/). The desktop build still has `identity: null`. |
| Still open | A clean macOS account or VM, signed download, Intel build, managed Pi installation, authenticated provider, compatibility negotiation, launchd upgrade, rollback and uninstall remain untested. No login service or user install was changed. |

## 1. Start here in a new Codex chat

Open the **inner** repository folder, `~/playground/muster/muster`. Paste this into the new conversation.

> Read `docs/MUSTER_WAVE_2_HANDOFF.md` in full. This is the agreed plan for Muster Wave 2. Check the current branch, working tree, upstream main and PR #1 before editing. Preserve existing work. Read the implementation log and action inventory first. Continue from the next increment on the existing Wave 2 branch. Recheck the stack before changing its base. Keep the Mac split view, offline preview and mobile web experience working. Use the web implementation as the behavior reference. Report the branch and base, files changed, parity evidence, unresolved risks and the next increment. Keep PR #1 separate. Do not merge or publish a release as part of this work.

### Repository checkpoint

| Item | Verified at handoff |
| --- | --- |
| Repository | [agentmuster/muster](https://github.com/agentmuster/muster) |
| First iteration | [PR #1](https://github.com/agentmuster/muster/pull/1) was open and mergeable into `main` |
| Mac workspace | `feat/mac-desktop-workspace` at `5aae1616120827ee0d88facf7cd85586279af18a` |
| Upstream main | `24cfb48` at handoff. It did not yet contain the Mac workspace. |
| Handoff scope | The original handoff was local documentation written after the PR commit. The Wave 2 branch tracks this file and its implementation log. |

The branch creation instructions below describe the original starting point. If the Wave 2 branch exists, preserve its commits and continue there. From the inner repository, recheck the live state. The branch may have moved since this document was written.

```sh
git status -sb
git fetch origin
git log -1 --oneline
gh pr view 1 --repo agentmuster/muster --json state,baseRefName,headRefName,headRefOid,mergedAt
```

- If PR #1 has merged, verify the Mac UI is present and branch from updated `origin/main`.
- If still open, branch from its latest feature commit. Suggested branch name is `feat/wave-2-shared-workspace`. Target the first branch for a stacked PR so the diff shows only Wave 2. After #1 lands, reconcile with `main` and check the diff before retargeting, especially after a squash merge.
- If closed without merging, inspect the reason and the latest tree before selecting the base. Preserve the first iteration and any local changes. Carry this document into a new worktree if using one.

## 2. Product direction

The first iteration demonstrated that conversation and review work well side by side. The gap is that Mac users lose web capabilities when they stay in that view. The second problem appears even earlier. A developer must assemble multiple dependencies before reaching the product.

The release should make three outcomes obvious.

1. **Discover.** Find a decision, failed attempt or unfinished task across coding tools.
2. **Continue.** Start work with the right context and inspect exactly which sources the agent used.
3. **Improve.** Turn a correction into a reviewable lesson or a recurring task into an automation.

A creator should be able to demonstrate all three with safe sample data. A returning developer should land directly in their work.

### Why choose Option 2

| Approach | Benefit | Cost | Decision |
| --- | --- | --- | --- |
| 1. Open the complete web UI in Electron | Fastest route to existing actions | Inherits the web layout and modal workflow. The best parts of Mac review would need to be added back. | Retain temporarily as a fallback during migration. |
| 2. Share web features and compose them in a desktop layout | Preserves the split inspector and makes future features available across clients | Requires extracting features from the current web entry point and testing two layouts | **Selected.** Migrate one workflow at a time. |

The current Mac app already uses parts of the web UI. Preserve those investments. Remove **Open original workspace** only after every action has a replacement or an explicit platform-specific alternative.

## 3. Unified architecture

```mermaid
flowchart TD
    Web["Responsive web and mobile PWA"] --> UI["Shared React features"]
    Mac["Mac workspace and inspector"] --> UI
    Mac --> Host["Narrow Electron bridge"]
    Host --> Native["Windows, files, notifications and service lifecycle"]
    UI --> State["Thread state, drafts, commands and navigation"]
    State --> Client["Typed API and event handling"]
    Client --> Live["Local Muster service"]
    Client --> Demo["Isolated sample workspace"]
    Live --> Pi["Pi jobs and model providers"]
    Live --> History["Local session index"]
    Live --> Tools["Modules, MCP, learning and automations"]
```

### Implementation boundaries

| Layer | Responsibilities |
| --- | --- |
| Shared features | Thread, new thread, composer, session finder, inbox, questions, files, PR review, background tasks, actions, terminal, browser, automations, learnings, modules and MCP. Export content separately from modal or panel containers. |
| Shared state | One implementation for API calls, typed events, snapshots, reconnects, queued messages, per-thread drafts, settings and selected sources. Keep live jobs and history authoritative on the service. Keep layout preferences local to each client. |
| Web and PWA | Preserve narrow screens, touch controls, browser navigation, sign-in, notification preferences and existing routes. Use a sheet or full-screen view when the inspector cannot fit. |
| Mac | Own split panes, keyboard shortcuts, native folder selection, tray, notifications, deep links, login at startup and window lifecycle. Keep the renderer sandboxed and use a small, typed preload bridge. |
| Service and installer | Own indexing, Pi, access checks, approvals, persistent preferences, setup state, diagnostics and lifecycle. Browser and desktop connect to one service and one data directory. |
| Preview | Provide a sample implementation of the same feature contracts. Keep demo state in memory with no real credentials, session reads, provider calls, external actions or background jobs. |

**Original migration approach.** Start by extracting from `web/main.tsx` into reusable feature modules under `web/`. Keep shared data contracts in `shared/` where appropriate. Retain the web CopilotKit integration and current event semantics. Move rendering, state and transport boundaries one at a time. No new state library or separate desktop backend is required by this plan.

- Resolve the React and CopilotKit dependency graph before migrating the full composer. The original desktop build aliased React and substituted a small diff viewer. Choose a shared build or explicit dependency strategy that produces one React runtime per renderer. Test a clean checkout.
- Use one event subscription per active thread per renderer. Reconcile snapshots with streaming deltas, queued messages and final persisted messages by stable IDs. Drop updates from previously selected threads. Verify reconnect and double-submit behavior.
- Preserve the desktop session exchange, same-origin checks, browser cookie flow, content restrictions and explicit review confirmations. Keep credentials in the host or service. Never expose generic shell execution or unrestricted IPC to the renderer.
- A shared component can have different containers. For example, the same automation editor can appear in a Mac inspector and a web sheet. Switching containers should retain edits and the selected item.

### Code map for the next chat

| Start with | What to inspect |
| --- | --- |
| [Web entry](../web/main.tsx) · [Mac entry](../desktop/ui/workspace.tsx) · [Workspace](../web/workspace.tsx) · [Inspector](../web/inspector.tsx) | One React workspace and CopilotKit conversation, with a dock or an overlay for Mac review |
| [Contracts](../web/contracts.ts) · [Client](../web/client.ts) · [Thread channel](../web/thread-channel.ts) · [Drafts](../web/thread-drafts.ts) | Thread data, API transport, per-thread events, queue snapshots and unsent input |
| [Composer](../web/composer.tsx) · [Messages](../web/messages.tsx) · [Queue](../web/queue.tsx) · [History](../web/history.tsx) · [Files](../web/files.tsx) · [PRs](../web/pull-requests.tsx) | Rich replies, source selection, queue controls and reviewing work |
| [Modules](../web/modules.tsx) · [Automations](../web/automations.tsx) · [Learnings](../web/lessons.tsx) · [Inbox](../web/inbox.tsx) | Shared panels, review and consent. Mac preserves edits when switching panels |
| [Setup](../web/setup.tsx) · [Setup store](../server/setup.ts) · [Managed lifecycle](../desktop/lifecycle.mjs) · [Mac controls](../desktop/managed-host.mjs) | First run, source choice, recovery, discovery, staged replacement and rollback |
| [Electron host](../desktop/main.mjs) · [Preload](../desktop/preload.cjs) · [Client](../desktop/muster.mjs) · [Bundle](../desktop/bundle.mjs) · [Preview](../desktop/preview.mjs) | Native lifecycle, local authentication, asset routing, bundling and synthetic scenarios |
| [Server](../server/app.ts) · [Jobs](../server/jobs.ts) · [Pi config](../server/pi-config.ts) · [Indexer](../engine/indexer.py) | Session APIs, server events, retrieval, automatic indexing, provider discovery and local storage |
| [Installer](../install.sh) · [CLI](../bin/agentmuster.mjs) · [Desktop packaging](../desktop/package.json) | Existing install, update, service management and unsigned packaging paths |
| [Guide](guide.md) · [Mac guide](desktop.md) · [Install](install.md) · [Security](../SECURITY.md) · [Contributing](../CONTRIBUTING.md) | User-visible behavior, assumptions and test expectations |

The parent project's `Designs/` folder also contains `Muster-Review.png` and `Muster-for-Mac.pdf`. Use them for visual context if available. They are outside the Git checkout.

## 4. Desktop experience

**Layout rule.** Keep the current conversation visible while users inspect work or manage settings. The inspector is optional. Give the conversation the space when the inspector is closed.

| Left navigation | Center workspace | Right inspector |
| --- | --- | --- |
| New thread, search, Inbox, Threads, History and project filters | New thread, live conversation, rich replies, agent questions, attachments and queue | Sources, files, changes, PRs, activity, background tasks, terminal, browser and actions |
| Automations, Learnings, Modules, MCP and Settings | Retain the active thread or draft while workspace tools are open | Lists, selected item details, editable forms, run history and setup checks |
| Service health and indexing progress | Guided setup or recoverable offline state on first use | Environment checks, project choices, provider and data choices |

### Inspector behavior

| When the developer… | Show on the right |
| --- | --- |
| Starts a thread | Project folder, model, thinking level and selected context. Keep common controls accessible from the composer. |
| Searches history | Matching excerpts, engine, project, timestamps and available Continue, Split or New with context actions |
| Selects an Inbox request | Original messages, attachments, grouping reason, linked thread and editable Prepare or Act draft |
| Reviews a change | File list with counts, diff, full file or artifact preview, download and PR review |
| Inspects a run | Tool calls, results, test output, background jobs and failure details |
| Needs a shell or browser | Docked terminal or BrowserOS view with explicit takeover and return controls |
| Selects Automations | List with trigger, enabled state, last result and linked run. Open details, edit, run, disable or delete. |
| Selects Learnings | New and active lessons, evidence and history, scope, Coach settings, learning schedule and Toolsmith proposals |
| Selects Modules, MCP or Actions | Installed and available integrations, connection health, configuration, action preview, confirmations and recent runs |

**Interaction details**

- Make Automations and Learnings visible navigation destinations. Open a list first, then show the selected detail with a clear way back. Preserve list position, filters, the thread draft and unsaved form edits.
- Support resize, collapse, expand and restore. Remember widths locally. On smaller windows open the inspector over the center, restore focus when closed and avoid nested modal stacks.
- Never replace a pinned preview or an unfinished edit when a tool event arrives. Signal new changes with a count. Keep the selected diff and scroll position stable during streaming.
- Keep ⌘N for new thread, ⌘K for search, ⌘B for the sidebar, native back/forward, notification deep links and existing terminal shortcuts. Give every action a keyboard path, accessible name and visible focus.
- Design empty, loading, reconnecting, failed, unavailable and permission-denied states. State what happened and offer the next useful action.

## 5. Functional parity checklist

Treat this as the starting inventory. In 2A, walk the live web UI and its menus, shortcuts, conditional actions and error states. Add one row per action to a tracked checklist with web location, Mac location, shared component, test, status and any platform exception. Test both clients against the same synthetic cases.

| Area | Required behavior and acceptance evidence |
| --- | --- |
| Thread list and navigation | Preserve Needs you, Running and Recent, project and ticket labels, filtering, attention counts, seen state and deep links. Selecting a notification opens the correct thread once. |
| New thread and finder | Pick a folder, model and thinking level. Start directly or find prior sessions, show progress, cancel and retry. Attach up to six manually selected sources and inspect cited context. |
| History and continuity | Search Pi, Claude Code and Codex. Continue appends only to an eligible Pi session. Split forks Pi or imports cited Claude Code or Codex context into Pi. New with context leaves the original untouched. Preserve warnings for active or recently edited sessions. |
| Conversation | Use shared rich Markdown, tables, code, images, Coach and learning cards. Preserve supported thinking and tool display preferences, stop, retry, reload, streaming, questions and background job controls. |
| Composer | Searchable slash commands with keyboard selection, paste and drop images, long-paste chips with preview and copy, editable draft and attachment recovery on failure. Confirm Mac dictation support or provide a working OS dictation alternative. |
| Queue and context | Queue while running, send now, remove, resume held messages, show why a message is held and keep attachment previews. Show context details, selected sources, manual compaction and per-model automatic compaction settings. |
| Files and pull requests | Distinguish changes from artifacts. Support linked paths, rich diff views, inline previews where safe, open, download and remove from the list. Preserve provider setup, review checks, preview and merge confirmation. |
| Inbox | Refresh, regroup, promote, surface held discussions, show new lessons, inspect sources, mark done or reopen, link threads and run the configured automation. Preserve Prepare and Act choices. |
| Terminal, browser and actions | Keep terminal opt-in and session controls, browser takeover, return control, unavailable states, module forms, action previews and existing approval checks. |
| Automations | Create and edit interval, daily and Inbox triggers. Show scope, autonomy, limits, stop conditions, disabled state, failures, manual runs where supported and thread links. |
| Learnings | Review source evidence, add, keep, edit, retire and restore lessons. Preserve user-authored lessons, learning consent, history, Coach controls and Toolsmith proposal approval. |
| Modules and MCP | Browse, install, configure, connect, disconnect and diagnose providers with the same permission disclosures and actions as the web UI. |
| Platform essentials | Verify browser sign-in, desktop automatic sign-in, tray, native notifications, restart with active jobs, reconnect, keyboard access, responsive web and mobile PWA. |

## 6. One installer and service lifecycle

**Target experience.** Download a signed, notarized Mac disk image, drag Muster into Applications, open it and choose demo or live setup. No Terminal commands or Muster account should be required for the normal Mac path. A model provider may require authentication for live execution.

Developers should retain the existing entry point.

```sh
curl -fsSL https://agentmuster.io/install.sh | bash
```

Today the script checks Git, Node, Python and Pi, builds the service, creates a Python environment and registers a login service. The Mac app is built separately. Keep the source checkout workflow documented for contributors. For public distribution, use a common versioned release manifest and lifecycle implementation behind the GUI and CLI.

| Concern | Implementation plan |
| --- | --- |
| Distribution | Publish prebuilt assets for Apple silicon and Intel where supported. Sign nested binaries, notarize and verify a clean download on each supported architecture. Preserve the existing Linux CLI path without promising a Linux desktop client. |
| Dependencies | Bundle or privately manage the service Node runtime, native terminal module, Python interpreter and indexer dependencies. Detect existing Pi and offer a managed install if absent. Verify redistribution terms and binary compatibility during the feasibility check. |
| Discovery | Detect an existing service, installation directory, version, data folder, configured port and login service. Distinguish a healthy compatible install from an unrelated process on the same port. |
| Install and startup | Reuse a compatible service, offer migration for older installs and avoid competing services. Verify health, desktop sign-in and provider readiness separately. A healthy HTTP listener alone is insufficient. |
| Update and repair | Verify release integrity, stage updates, check version compatibility and preserve settings. Warn about active jobs before a restart. Roll back a failed update and show a redacted diagnostic report with retry and repair actions. |
| Uninstall | Remove managed components, offer to retain user data by default and leave unrelated developer tools and source repositories intact. |

**Installer feasibility check in 2A.** On a clean Mac profile, prove the demo can boot independently of the service. Run a packaged service with its own runtime, load the native terminal module and run the Python indexer on a fixture. Repeat with an existing install, a busy port and a provider that has not signed in. Record package size, cold start, architecture constraints and signing dependencies before committing to the release format. Keep the GUI and CLI on the same service version and data layout.

## 7. Guided onboarding in the conversation

Use the central conversation for guidance and the inspector for check results, choices and previews. Make the default experience work entirely through local checks and predefined actions. Once a provider is connected and the user agrees, Pi can suggest tasks and explain relevant history.

> **Welcome to Muster.** Find where you left off across coding tools, bring the right context into a new thread and review the result here.
>
> **Explore a sample workspace** · **Set up my workspace**

| Step | Conversation and right panel | Completion or recovery |
| --- | --- | --- |
| 1. Choose | Offer a resettable demo or live setup. Returning users resume their workspace. | Demo works offline without Pi, a provider, real transcripts or a running service. Provide a clear exit to live setup. |
| 2. Check the environment | Show the service state, installed tools, available session sources and suggested folders. Explain what each check reads. | Reuse a healthy install. Offer repair, retry, skip optional steps or continue in demo. |
| 3. Choose data | Let users select project folders and session sources. Explain what stays on disk and what a later model request can send. | Save choices locally. Allow no history, empty projects and later changes. Show accurate counts only after an approved scan. |
| 4. Connect a provider | Display configured Pi providers and models. Explain what needs a provider. Use the provider's supported sign-in flow. | Verify model availability. Keep local history browsing and demo available without credentials. Never ask for API keys in the conversation. |
| 5. Find work | Index approved sources locally with progress and retry. Offer recent sessions immediately when available. Request consent before provider-assisted analysis. | Show evidence-linked suggestions such as an unfinished export fix. If there is no history, open a starter task in the selected project. |
| 6. Start the first thread | Offer Continue, Split or New with context when applicable. Preview the folder, sources, provider and editable first message. | Create the thread once. Let the user send the message, review the response and open a change or source beside it. |
| 7. Personalize | After the first useful result, offer learning from corrections. Name the scope, time window, provider, Coach behavior and daily schedule. | Allow decline, review, later opt-in and revocation. Keep the existing learning choice for returning users. |
| 8. Automate | Suggest a relevant template, such as a weekday summary of unfinished work. Preview the trigger, scope, prompt and expected actions. | Save an editable, disabled draft. Require a deliberate enable action and link subsequent runs to their threads. |

### Behavior the implementation must enforce

- **Respect the difference between indexing and learning.** The current service starts local indexing shortly after launch and on a timer. The web learning offer comes after indexing. For fresh installs, enforce selected sources before startup, scheduled, manual and search-triggered indexing. A consent screen alone cannot enforce this. Preserve existing users' choices and make migration explicit.
- **Keep data use understandable.** Local search, Pi-assisted session discovery, context supplied with a live request, Coach and scheduled learning are distinct. Show when excerpts or prompts go to a model provider. Never treat consent to local indexing as permission for background analysis.
- **Make recovery predictable.** Persist a small, versioned setup record locally with completed steps, selected sources, consent decisions and recoverable failures. Recheck actual service and provider state on resume. Installing twice or retrying after a crash must not duplicate jobs, lessons or automations.
- **Keep setup actions bounded.** Define typed actions such as check service, choose folder, verify provider and start approved index. The model may recommend an action. The host or service validates and executes it. Preserve explicit confirmations for consequential actions. Prepare and Act are agent instructions, not an operating-system sandbox.
- **Reuse existing APIs.** Start with `/api/health`, `/api/status`, `/api/models`, `/api/index`, `/api/search`, `/api/finder`, `/api/threads/from-session`, `/api/lessons/learning` and `/api/automations`. Add only missing setup contracts. These endpoints do not currently constitute a complete onboarding workflow.

## 8. Creator experience and launch

**Opening line to test.** “Your coding agents forget each other. Muster brings their work together.”

Use one coherent example throughout the demo. The existing offline preview already includes a nightly export that missed 64 accounts, earlier sessions about region mapping, a sample code change and a question about staging. Build on those fixtures. Clearly label simulated activity and results.

| Time | What the creator does | What the audience sees |
| --- | --- | --- |
| 0–10 seconds | Open a preinstalled demo or the proposed browser demo | A recognizable problem and a workspace marked Sample data |
| 10–20 seconds | Open history | Related work across Codex, Claude Code and Pi |
| 20–30 seconds | Search for `region` | The earlier mapping decision with highlighted excerpts and provenance |
| 30–40 seconds | Pick two sources and start a Pi thread | An editable task that carries forward the earlier reasoning |
| 40–50 seconds | Open Review changes | Conversation, relevant diff and simulated test results together. The sample shows 64 missing accounts reduced to zero. |
| 50–60 seconds | Choose Hold off on staging, then open the suggested lesson and automation | The developer retains control and can reuse a correction or schedule a follow-up. |

The recording starts with a ready demo. Measure download and setup time separately. Do not imply that a synthetic result came from a live customer run.

### Make it easy to demonstrate and share

- **Demo mode.** Offer repeatable scenarios, reset, pause and replay. Add working sample endpoints for lessons, Coach and automation drafts, which the existing preview does not fully simulate. Test that demo actions cannot reach the live service.
- **Privacy mode.** Hide personal paths, identities, project names, private history, notification text and sensitive previews. Default to synthetic content for recordings. Show when redaction cannot guarantee safe sharing.
- **Shareable automation templates.** Export a versioned definition stripped of credentials, machine paths, transcripts and private identifiers. Show a human-readable import preview, remap local folders and connections, then require explicit enablement.
- **Before and after.** Show the same task without prior context and with selected sources, then demonstrate a reviewed lesson affecting the next run. Label illustrative results. Avoid unsupported performance claims.
- **Distribution.** Put the Mac download, interactive demo, developer installer and short recording near the top of the README or landing page. Provide a reproducible creator script. An optional browser demo should reuse the same synthetic fixtures and UI.

## 9. Delivery sequence

| Wave | Priority | Work and exit criteria |
| --- | --- | --- |
| **2A · Shared foundation** | P0 | Record the web action inventory, establish shared types, transport and feature boundaries, and prove one end-to-end interaction on both clients. Check installer feasibility in parallel. Keep first-iteration behavior intact. |
| **2B · Thread workspace** | P0 | Share new thread, history, finder, composer, streaming, queue, context and thread actions. Deliver the resizable inspector. Verify reconnect, draft recovery, keyboard navigation and narrow layouts. |
| **2C · Review and management** | P0 | Complete files, PRs, activity, terminal, BrowserOS, Inbox, Actions, Automations, Learnings, Modules and MCP. Verify the complete action inventory and remove fallback dependence. |
| **2D · Install and first run** | P0 | Deliver the common installation lifecycle, managed dependencies, local setup flow, discovery, scoped indexing, consent, first useful thread and recovery. Test clean installs and in-place upgrades. |
| **2E · Creator release** | P1 | Finish interactive scenarios, reset, privacy mode, template sharing, onboarding polish and launch materials. Validate the walkthrough with developers unfamiliar with Muster. |

**First implementation slice.** Use a running thread with a queued follow-up. Extract the web queue state and controls, render them in the Mac conversation and exercise queue, send now, remove and resume after a hold. Open and resize the inspector mid-stream, switch threads and return. Assert a single message, correct queue order, intact draft and no cross-thread leakage. Include a synthetic fixture and regression tests. This small slice checks the architecture before moving the complete conversation.

Keep each increment independently reviewable. Update the checklist, README, desktop guide and installer instructions as behavior changes. Avoid documenting proposed features as shipped.

## 10. Validation and release gates

Run from the inner repository root with the required development dependencies installed. Use a disposable test environment for installer and provider scenarios.

```sh
npm ci
python3 -m venv .data/test-venv
source .data/test-venv/bin/activate
python -m pip install -r requirements.txt
npm --prefix desktop ci
npm run typecheck
./node_modules/.bin/tsc -p desktop/tsconfig.json
npm --prefix desktop run ui
node --test test/desktop.test.ts
npm run build
npm test
# Requires Chrome. On Mac, install Electron first as described below.
npm run smoke:queue
npm run smoke:actions
```

For the interactive Mac preview, run `./desktop/node_modules/.bin/install-electron` and `npm --prefix desktop run preview`. For live testing, start the service at the repository root with `npm start` only if it is not already running. In a second terminal at the root, run `npm --prefix desktop start`. Use a test profile and synthetic data. See [desktop instructions](desktop.md).

**Historical baseline.** For PR #1, both type checks, web and desktop builds, 10 desktop tests and 23 Python tests passed. The web build emitted bundle warnings. The normal Node launcher hit an IPC permission error. A separate run hit file and process permission errors, including `/bin/ps`, and an HTTP event-stream test failed before the suite stalled. Reproduce on the base commit and the new branch under comparable conditions. Investigate the event-stream failure before relying on it for parity. Record any unverified results. The second audit on this branch passed the event-stream case and both full test suites.

**Minimum regression coverage**

- Exercise shared workflows in desktop, wide web, narrow web and mobile PWA. Include keyboard-only use, resizing, navigation, reload, disconnect and recovery.
- Verify no double sends, missing tool results or lost queued follow-ups. Confirm desktop and browser display the same persisted thread after reconnect.
- Test no provider, no sessions, index failure, declined consent, provider unavailable, interrupted onboarding and reinstall. Verify the sample workspace does not read real history or contact a provider.
- Exercise clean installation, existing service reuse, custom port, incompatible version, active jobs, failed update, rollback and uninstall with retained data. Verify signing and notarization on a clean Mac before public release.

### Proposed public beta targets

These are goals to validate with timed trials, not current performance claims.

| Measure | Target | How to check |
| --- | --- | --- |
| Download to interactive sample | Under 60 seconds on a documented typical connection | Measure download start through first usable sample interaction. Record network and machine details. |
| Launch to first useful experience | Under 2 minutes | Time first launch to a relevant session opened, a context-backed draft or a completed sample review. Track live and demo separately. |
| Manual commands for standard Mac installation | Zero | Observe a clean Mac install without Terminal. |
| Mandatory Muster signup | Zero | Start a demo and local workspace without a Muster account. Distinguish provider sign-in. |
| Web action coverage | 100% accounted for | Each action passes on both clients or has a documented, tested platform exception. Report exceptions separately. |
| Duplicated core feature implementations | Zero | Confirm both clients import the same feature logic and state transitions. |
| Creator walkthrough | Under 90 seconds, aiming for 60 | Have a new developer complete the scenario without coaching or private data. |
| Existing user data lost on upgrade | Zero | Compare seeded threads, settings, lessons, automations and history before update, after update and after rollback. |

**Definition of done.** A new user can demonstrate the product without credentials, bring their own work into a live thread with clear consent, review a change beside the conversation and carry the result into a lesson or automation. Existing users can upgrade without losing data or access to web features.
