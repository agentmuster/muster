# Muster Wave 3 | Task review

**24 December 2026 · Mac review build**

The ten workflows share the [task review panel](../web/continuity.tsx) and an [authenticated service endpoint](../server/continuity.ts). The [user guide](guide.md#review-a-task) covers each workflow. Keep the [Wave 2 handoff](MUSTER_WAVE_2_HANDOFF.md) as the baseline.

## Try the desktop demo

Use a Mac with Git, Node 22.23 or later, npm and Xcode command line tools. Follow the [managed build instructions](install.md#managed-mac-test-build) to prepare Python and Pi, or reuse a verified runtime at `.data/release-runtime`. The demo uses the development renderer. It needs a built web app and desktop UI.

```sh
npm ci
npm --prefix desktop ci
./desktop/node_modules/.bin/install-electron
npm run build
npm --prefix desktop run ui
# Only when the release runtime is absent, with uv installed
test -d .data/release-runtime || bash scripts/prepare-runtime.sh
npm run smoke:continuity -- --explore
```

The example opens with a private temporary home, a local repository and fictional history. It simulates Pi responses, disables the terminal and does not use your subscriptions. Quit Electron or press Return in the launching terminal to close it. Demo changes are discarded.

1. Inspect the Mac release thread. The prior test covered a different commit. Make an unsent draft.
2. Choose **Check what changed → Context recovery**. Restore the missing constraint about retries. Read the combined draft before sending anything.
3. Choose **Toolsmith → Scan this project**. Inspect the matching sessions and the control case. Try enabling the reminder and rolling it back.
4. Use **Share challenge** to give a teammate the decision without sending the conversation.
5. Choose **History** to open the sample Codex session as a separate Muster thread. Review a decision, preview a handoff or change a scoped lesson. The automated suite also exercises failures and concurrent work with running workers.

## Scope and action inventory

| Priority | Feature and first commit | Operation, effect and limits |
|---|---|---|
| P0 | Resume · `8cf2be0` | Reads local Git state. Selected links go to the optional GitHub reader. Opening a draft rechecks the evidence and records a checkout checkpoint. Ancestry alone cannot prove a fix still behaves correctly. |
| P0 | Context recovery · `d4c894a` | Pi compaction events save a bounded checkpoint. The inspector compares visible wording and lets the owner select sentences for the composer. A paraphrase, an implicit reversal or unavailable summary needs judgment. |
| P0 | Toolsmith · `5cff3a9` | The scoped Python report deduplicates steps and looks for a failed command followed by a different command with no recorded error. Comparisons use earlier runs, the latest withheld case and a control. One reversible reminder per folder can pause a matching Pi bash call. It supports a limited set of npm, pnpm, yarn and bun tasks. It never executes recovered commands. |
| P0 | Challenge · `93a1b8b` | Saves a self-contained HTML exercise from an allowlist of flags, a count and a scenario. Answers use local rules. The transcript, repository and links stay outside the file. |
| P1 | Decisions · `22bbfef` | Records accepted and deferred items from the owner, queue or Dispatcher. The latest available accepted decision guides a text match against the diff. The developer decides whether edits violate it. |
| P1 | Completion · `8ed6f25` | With confirmation, runs Node's test runner on the host. Records the result, revision, environment and checkout state. Checks cover Node's discovered tests. Ignored files and external services can change independently. |
| P1 | Handoff · `5e3ec93` | Saves a local draft or opens a new Pi thread or installed CLI. Requires an explicit insert at a ready CLI prompt. The receiving client handles sign-in and quota. Review before submitting. |
| P1 | Repeated failures · `722ee32` | Groups bash failures in a run by command, error and worktree stamp. At three, the owner can inspect, dismiss, draft or stop. Common polling commands are excluded. |
| P2 | Memory · `07818b4` | Changes an active scoped lesson, optionally updates matching unsent text, and guards rollback against later edits. Historical messages are preserved. Reconcile opened clients and custom skills manually. |
| P2 | Coordination · `b8ca987` | Compares tracked replacements of the same base lines across active worktrees. Opens an unsent note or dismisses that revision. Independent paths, idle histories and edits with no common lines cannot establish an interface conflict here. |

The app stores review records beneath the service data directory in `continuity/`. It keeps the existing lesson store, per-thread JSON and per-window composer. Treat saved decisions and drafts as private. The browser and Electron use the same service. No new merge or automatic send permission is granted.

## GitHub evidence

Use the matching `agentmuster/muster-modules` checkout with `packages/github-evidence`. The module adds read-only checks separately from the existing Bitbucket review and merge capability. Install from the checkout folder and enable **GitHub evidence** in **Modules**. A token is optional for public repositories.

```sh
node bin/agentmuster.mjs module add --folder "$PWD/../muster-wave-3-modules/packages/github-evidence"
```

The reader checks the requested repository, pull request, destination commit, merge ancestry and available checks. An unavailable provider is displayed as unknown. The exercise below uses a public pull request and needs no personal token.

## Reproduce the checks

Run from an independently built checkout. The desktop cases require Chrome. Do not rebuild the renderer during a test run.

```sh
bash scripts/verify-onboarding.sh
node scripts/smoke-recovery.mjs
MUSTER_TEST_WEB=1 npm run smoke:continuity
MUSTER_CHECK_PUBLIC_PR=1 MUSTER_TEST_STACK=1 npm run smoke:continuity
```

Set `MUSTER_TEST_MODULES` to the absolute directory containing the GitHub module if it is outside the default sibling checkout. To exercise the packaged build, copy the app from the mounted image to a temporary directory. Extract its `Contents/Resources/service.tgz` into an empty folder. Point `MUSTER_TEST_APP` at the copied `Contents/MacOS/Muster` executable and `MUSTER_TEST_RELEASE` at the extraction root. The desktop test launches that app with a disposable Chromium profile and starts its bundled service separately. Installer and migration behavior have independent tests.

- [Desktop suite](../scripts/smoke-continuity.mjs) covers the ten panels, stale checks, cancellation, reloading a correction, a new Pi draft and an offline challenge round trip. Set `MUSTER_CAPTURE_DIR` to save test screenshots. `MUSTER_TEST_WEB=1` adds wide and narrow Chrome checks.
- [Pi suite](../scripts/smoke-recovery.mjs) uses the real Pi executable, local streamed model responses, manual compaction and threshold compaction. A fresh task verifies that a matching command is paused, the suggested alternative succeeds and rollback removes the rule.
- `MUSTER_TEST_CLIENTS=1 npm run smoke:continuity` runs the installed Codex and Claude Code CLIs in temporary profiles on a Mac with the paths in the script. It blocks networking for the CLI processes and tests unsent text only. The ordinary desktop suite uses a test receiver.
- With `MUSTER_TEST_RELEASE` set, run `node scripts/smoke-review-restart.mjs` and `python3 scripts/smoke-review-scope.py`. They check rollback across service processes, revoked decisions and the scoped report against duplicate, old and excluded sessions.
- [Service tests](../test/continuity.test.ts) cover source and branch binding, stale approvals, scope isolation, edits during undo, independent changes, cancellation, polling and mismatched follow-up commands.

## Build record

The app starts at `b6aff17b` and the modules repository at `d65c4644`. The first integrated P0 package passed the four scripted desktop cases. The ten-feature package exposed a process-group problem during cancellation review. Runtime revision `1b0f246` gives each test run its own process group. The matching module revision is `0feb3c0`.

The unsigned Apple silicon review image was built on macOS 15.7.4 using bundled Node 24.24.0, Pi 1.10.0 and Electron 45.5.0. The image passed `hdiutil verify`. Its copied app archive and service matched the build output byte for byte.

| Artifact | SHA-256 |
|---|---|
| Mac disk image | `1636a70fa917a6cbefce69ffa2cb1626724aa6da862bf881181cc77e67ef809b` |
| Embedded service archive | `1a6bf2dfaa729e4ebb4bcbb0f50a584f118d14e7ba60f2e08659ce3765af9131` |

The packaged ten-feature run passed, including a live read of public PRs #1, #2 and #3, a cancelled long-running test and both web sizes. The separate real Pi suite passed. The offline native-client checks verified text at the input prompt and a byte-for-byte comparison of a synthetic Codex source after opening its task in Claude Code. Both TypeScript checks, 218 Node tests and 29 Python tests passed. Test evidence comes from disposable profiles on one Mac.

## Remaining release checks

A clean macOS installation, private repository permission changes, a signed-in Codex-to-Claude task through the first resulting change, account quota exhaustion, and a human accessibility and usability review remain open. Only the specific behaviors above were exercised. The existing installer, release channel and licensing files remain unchanged.
