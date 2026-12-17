# Wave 2 action inventory

Updated 15 December 2026. The original baseline was the first Mac workspace at `5aae161`. The follow-up audit at `24d2b9d` found 54 separate implementations and 42 gaps. Both entry points now render [Workspace](../web/workspace.tsx), including the same live CopilotKit conversation. Mac panels use [Inspector](../web/inspector.tsx).

**Evidence.** All 235 shared actions in this 246-row inventory have been exercised in both Chrome and Electron. The other 11 rows are platform-specific. An exercised action has paired interaction evidence. The check column also describes edge cases, some of which still need a dedicated test. Live account authorization, device behavior and provider-specific outcomes remain separate checks.

| Evidence | What runs |
| --- | --- |
| [Workspace suite](../scripts/smoke-queue.mjs) · `npm run smoke:queue` | Offline sample, real local service, fixture Pi, queue and reconnect, management panels, a [local module](../scripts/smoke-module.mjs), [MCP adapter](../test/fixtures/mcp.ts), real terminal, isolated Chrome remote viewer and touch-emulated mobile web |
| [Additional actions](../scripts/smoke-actions.mjs) · `npm run smoke:actions` | The production renderers and CopilotKit runtime read a saved fixture conversation. Deterministic responses drive questions, jobs, search recommendations, usage, provider approval, Inbox and learning decisions. Downloads, file removal and an explicit remember prompt use the disposable service. The fake code host cannot merge a real change. |
| [Install and migration](../scripts/smoke-install.mjs) · `npm run smoke:install` and `npm run smoke:install -- --migrate` | Temporary per-user login agent, native terminal and scoped Python index. [Migration](../scripts/smoke-migration.mjs) uses the source at `5aae161`, isolated data and an installer-format login service definition. |

The original browser entry point remains available from the Mac menu. Neither test suite opens it to complete a shared action.

## App and navigation

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Sign in | Login page | Host session exchange | — | Wrong password then valid cookie | Platform | Incorrect password and successful browser sign-in exercised. Desktop key stays in the host |
| Sign out | App menu | Web window | — | Revoke session or exit Access | Platform | Local sign-out and HTTP 401 checked. Cloudflare Access needs its own session |
| Reopen deep link | Thread URL | Window and tray | Workspace | Load correct ID once | Exercised | — |
| Go back | Browser history | Back | Workspace | Restore prior thread | Exercised | — |
| Go forward | Browser history | Forward | Workspace | Restore next thread even if Back resolves later | Exercised | — |
| Toggle sidebar | Mobile header | ⌘B | Workspace | Keep selection on narrow screens | Exercised | — |
| Open Threads | Header or sidebar | Sidebar | Workspace | Check Needs you, Running and Recent order | Exercised | — |
| Filter by project | Header or sidebar | Sidebar | Workspace | Persist choice and recover removed project | Exercised | — |
| Filter No project | Header or sidebar | Header or sidebar | Workspace | Unassigned only | Exercised | — |
| Open thread | Header or sidebar | Sidebar | Workspace | Verify project, run and attention labels | Exercised | — |
| Read ticket tags | Header or sidebar | Header or sidebar | Workspace | Multiple tickets | Exercised | — |
| Mark seen | Header or sidebar | Sidebar | Workspace | Viewing clears reply but keeps waiting question | Exercised | — |
| Open alert | Header or sidebar | Native notification | — | Open once with correct count | Platform | Browser notice and Mac tray deep link tested with a captured notification. OS delivery remains |
| Dismiss alert | Header or sidebar | Notification Center | — | Remove only this alert | Platform | Browser dismiss checked. Notification Center dismissal needs device testing |
| Enable notifications | App menu | Tray | — | Permission denied and retry | Platform | Browser denial and retry simulated. Mac tray toggle checked. OS prompts remain |
| Disable notifications | App menu | Tray | — | Suppress next alert | Platform | Browser opt-out survives reload. Mac fixture suppressed a new alert |
| Refresh index | Sidebar footer | Footer | Workspace | Show progress or actionable failure | Exercised | — |
| Reload app | App menu | App menu | Workspace | Refresh build and model list | Exercised | — |
| Dismiss error | Header or sidebar | Error banner | Workspace | Recover without losing work | Exercised | — |
| Install PWA | Browser install menu | App bundle | — | Manifest and Home Screen | Platform | Standalone manifest, decoded icons and offline shell checked. Physical Home Screen install remains |
| Recover after offline | Offline page | Service retry | — | No private cached response | Platform | Chrome offline shell and recovery exercised. Native service retry is separate |

## Start, find and continue

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| New session | Header or thread options | ⌘N and context inspector | FinderPanel / Workspace | Clear active selection | Exercised | — |
| Choose working directory | Home or History | Folder picker | — | Reject outside workspace | Platform | Typed web path, Mac picker cancellation and selection via a dialog fixture. Outside-root rejection tested in the service |
| Start without history | Home or History | New thread or History | FinderPanel / Workspace | Create one thread with no sources | Exercised | — |
| Start with selected sources | Home or History | New thread or History | FinderPanel / Workspace | Check sources in first prompt | Exercised | — |
| Find sessions | Home or History | New thread or History | FinderPanel / Workspace | Show provider notice and progress | Exercised | — |
| Submit finder by keyboard | Home or History | New thread | FinderPanel / Workspace | ⌘ or Ctrl+Enter | Exercised | — |
| Cancel search | Home or History | New thread or History | FinderPanel / Workspace | Stop progress and retain task | Exercised | — |
| Retry finder | Home or History | New thread or History | FinderPanel / Workspace | Error then one successful run | Exercised | — |
| Inspect recommendation | Home or History | New thread or History | FinderPanel / Workspace | Review reasoning and recent-edit warning | Exercised | — |
| Search history | Sidebar search | ⌘K | FinderPanel / Workspace | Match by engine and keyword | Exercised | — |
| Open source preview | Home or History | New thread or History | FinderPanel / Workspace | Check transcript, role and path | Exercised | — |
| Close preview | Home or History | New thread or History | FinderPanel / Workspace | Return to results | Exercised | — |
| Continue | Home or History | New thread or History | FinderPanel / Workspace | Eligible Pi writes original only | Exercised | Checked provider eligibility, warning and action selection against a fixture |
| Split | Home or History | New thread or History | FinderPanel / Workspace | Fork Pi or import Claude Code or Codex | Exercised | Pi fork and Codex import requests checked against a fixture |
| New with context | Home or History | New thread or History | FinderPanel / Workspace | Original remains unchanged | Exercised | Verified action and source selection against a fixture |
| Add source | Home or History | New thread or History | FinderPanel / Workspace | Six-source limit | Exercised | — |
| Remove source | Home or History | New thread or History | FinderPanel / Workspace | Retain other selections | Exercised | — |

## Conversation and composer

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Change model | Thread | Context inspector and thread header | ChatMessage / ChatInput | Check unavailable saved model | Exercised | — |
| Change thinking level | Thread | Context inspector and thread header | ChatMessage / ChatInput | Respect model capabilities | Exercised | — |
| Read rich reply | Thread | Conversation | ChatMessage / ChatInput | Markdown, code and table | Exercised | — |
| Copy reply | Thread | Thread | ChatMessage / ChatInput | Copy exact text | Exercised | Exact response checked at the clipboard boundary |
| Copy code block | Thread | Thread | ChatMessage / ChatInput | Preserve newlines | Exercised | Internal newlines checked at the clipboard boundary |
| Open chat image | Thread | Conversation | ChatMessage / ChatInput | Full-size local image | Exercised | — |
| Close image | Thread | Conversation | ChatMessage / ChatInput | Return to reply | Exercised | — |
| Expand thinking | Thread | Thread | ChatMessage / ChatInput | Inspect saved reasoning | Exercised | — |
| Show thinking | Thread | Thread | ChatMessage / ChatInput | Persist visibility | Exercised | — |
| Show tool calls | Thread | Thread | ChatMessage / ChatInput | Persist visibility | Exercised | — |
| Expand tool result | Thread | Activity | ChatMessage / ChatInput | Inspect saved result | Exercised | — |
| Read Coach card | Thread | Thread | ChatMessage / ChatInput | Paused call visible when tools hidden | Exercised | — |
| Read learning card | Thread | Thread | ChatMessage / ChatInput | Distinguish from agent text | Exercised | — |
| Inspect saved output | Thread | Thread | ChatMessage / ChatInput | Reconnect and compare | Exercised | — |
| Stop reply | Thread | Conversation | ChatMessage / ChatInput | Stop job from header or composer | Exercised | — |
| Retry reply | Thread | Thread | ChatMessage / ChatInput | Confirm branch without undoing edits | Exercised | — |
| Reload messages | Thread | Thread | ChatMessage / ChatInput | Preserve unsent text | Exercised | — |
| Send message | Thread | Conversation | ChatMessage / ChatInput | Enter once, ignore IME composition | Exercised | — |
| Insert newline | Thread | Conversation | ChatMessage / ChatInput | Shift+Enter | Exercised | — |
| Browse slash commands | Thread | Composer | ChatMessage / ChatInput | Filter by prefix | Exercised | — |
| Navigate commands | Thread | Thread | ChatMessage / ChatInput | Arrow keys wrap | Exercised | — |
| Select command | Thread | Thread | ChatMessage / ChatInput | Tap, Enter or Tab | Exercised | — |
| Dismiss commands | Thread | Thread | ChatMessage / ChatInput | Escape keeps text | Exercised | — |
| Attach image | Thread | Conversation | ChatMessage / ChatInput | Accept supported type and reject invalid file | Exercised | — |
| Paste image | Thread | Conversation | ChatMessage / ChatInput | Clipboard image only | Exercised | — |
| Drop image | Thread | Thread | ChatMessage / ChatInput | Multiple files | Exercised | — |
| Remove attachment | Thread | Conversation | ChatMessage / ChatInput | Other images remain | Exercised | — |
| Paste long text | Thread | Thread | ChatMessage / ChatInput | Create chip and preserve payload | Exercised | — |
| Preview paste | Thread | Thread | ChatMessage / ChatInput | Read all lines | Exercised | — |
| Copy paste | Thread | Thread | ChatMessage / ChatInput | Preserve whitespace | Exercised | — |
| Remove paste | Thread | Thread | ChatMessage / ChatInput | Keep typed text | Exercised | — |
| Start dictation | Thread | Composer | — | Permission and unavailable states | Platform | Simulated permission denial and retry on both clients. Real microphone and speech service remain |
| Stop dictation | Thread | Composer when supported | — | Final words inserted once | Platform | Replayed final words added once in both clients with a simulated recognition session |
| Answer select | Thread | Conversation | QuestionCard | One option | Exercised | — |
| Confirm question | Thread | Conversation | QuestionCard | Yes | Exercised | — |
| Decline question | Thread | Conversation | QuestionCard | No | Exercised | — |
| Submit written answer | Thread | Conversation | QuestionCard | Input and multiline editor | Exercised | — |
| Skip question | Thread | Conversation | QuestionCard | Cancel pending dialog | Exercised | — |
| Open background work | Thread | Conversation | BackgroundPanel | Count and strip agree | Exercised | — |
| Inspect job | Thread | Conversation | BackgroundPanel | Refresh output and status | Exercised | — |
| Stop background work | Thread | Conversation | BackgroundPanel | Confirm and check stopped state | Exercised | — |

## Queue

Run [the queue smoke test](../scripts/smoke-queue.mjs) with `npm run smoke:queue` after both builds. It uses a disposable account, a looping [fake Pi reply](../test/fake-pi.mjs), Chrome at 1440 × 900, touch emulation at 390 × 844, and real Electron on macOS. It starts offline preview before launching a service. The live run uses the same HTTP routes, cookies and event stream as production. Mobile checks include a failed send, recovery and a service worker cache inspection. An installed phone PWA still needs a device pass.

[Queue tests](../test/queue.test.ts) cover event ordering, cleanup, duplicate submission, retained edits, failed attachments, display of hold reasons and filtering of image links. [Desktop tests](../test/desktop.test.ts) cover the in-memory walkthrough and the request origin boundary. [Job tests](../test/jobs.test.ts) cover steering, per-item holds, failure and restart.

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Queue follow-up | Composer | Composer | threadChannel | Smoke test and duplicate-submit test | Exercised | — |
| Collapse queue | Above composer | Above composer | QueuePanel | Enter hides rows | Exercised | — |
| Expand queue | Above composer | Above composer | QueuePanel | Enter restores original order | Exercised | — |
| Send now | Queue row | Queue row | QueuePanel | One delivered user message before queued work | Exercised | — |
| Remove follow-up | Queue row | Queue row | QueuePanel | Remove only the chosen image message | Exercised | — |
| Resume queue | Held queue | Held queue | QueuePanel | Stop, reload, release and compare persisted order and IDs | Exercised | — |
| Inspect hold reason | Queue row | Queue row | QueuePanel | Discussion, scope, owner, sender and note | Exercised | All three hold reasons, sender and note checked |
| View queued thumbnail | Queue row | Queue row | QueuePanel | Decode an upload sent by another client | Exercised | — |
| Open queued image | Queue row | Queue row | QueuePanel | Open authenticated link in a second window | Exercised | Offline preview blocks external windows |
| Recover text draft | Composer | Composer | createThreadDrafts | Leave and return mid-run, verify other editor is empty | Exercised | Text and an unsent image restored after switching threads |
| Reconnect | Reload thread | Reload thread | threadChannel | Check held queue and final conversation on reload | Exercised | No provider in fixture |
| Resize during a reply | Responsive layout | Inspector divider | Mac Inspector | Drag, ArrowLeft, expand, restore, close and reopen | Exercised | Mac split view and narrow overlay. Escape restores keyboard focus |

## Context and review

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Read usage | Thread header or Files | Composer | FilesPanel / Workspace | Show percent when available | Exercised | — |
| Inspect context details | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Tokens, capacity and unknown state | Exercised | — |
| Compact now | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Disable while busy | Exercised | UI dispatch tested with a fixture. Compaction behavior covered in the service suite |
| Set auto-compact | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Persist by model and respect folder override | Exercised | — |
| Reset threshold | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Pi default restored | Exercised | — |
| View sources | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Disabled before first retrieval | Exercised | — |
| Inspect cited excerpt | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Open matching session | Exercised | — |
| Open file from chat | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Link only listed path | Exercised | — |
| List changes | Thread header or Files | Changes | FilesPanel / Workspace | Verify counts | Exercised | — |
| List artifacts | Thread header or Files | Inspector | FilesPanel / Workspace | Separate reports from code | Exercised | — |
| Inspect diff | Thread header or Files | Changes | FilesPanel / Workspace | Binary or missing baseline | Exercised | — |
| Toggle whole file | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Expand diff context | Exercised | — |
| Preview file | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Safe text, image, PDF or sandboxed report | Exercised | — |
| Open file | Thread header or Files | Changes | FilesPanel / Workspace | Open current version | Exercised | — |
| Download file | Thread header or Files | Changes | FilesPanel / Workspace | Correct bytes and name | Exercised | — |
| Remove listing | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Disk file remains | Exercised | — |
| Open PR from chat | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Configured provider link | Exercised | — |

## Pull requests

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Set up provider | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Missing or unconfigured provider | Exercised | — |
| Open provider link | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Correct repository | Exercised | — |
| Inspect description | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Expand details | Exercised | — |
| Load diff | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Closed or failed state | Exercised | — |
| Expand file | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Inspect one patch | Exercised | — |
| Collapse file | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Retain other files | Exercised | — |
| Expand all | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Every patch visible | Exercised | — |
| Collapse all | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Return to file list | Exercised | — |
| Refresh review | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Changed head invalidates review | Exercised | Basic interaction exercised. Retain the edge case in the check column |
| Mark reviewed | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Only open, current head | Exercised | — |
| Check merge | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Block failing checks | Exercised | Sample merge is blocked. No live host mutation |
| Cancel merge | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | No mutation | Exercised | Local code host fixture received no merge request |
| Confirm merge | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Explicit approval on fake host only | Exercised | Local code host fixture received the approved token once |

## Inbox

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Refresh feeds | Inbox | Inbox and inspector | InboxList | Progress and failure | Exercised | Basic interaction exercised. Retain the edge case in the check column |
| Show done | Inbox | Inbox and inspector | InboxList | Include handled requests | Exercised | — |
| Hide done | Inbox | Inbox and inspector | InboxList | Return to open only | Exercised | — |
| Regroup | Inbox | Inbox and inspector | InboxList | Recover from grouping failure | Exercised | — |
| Open new lessons | Inbox | Inbox and inspector | InboxList | Digest links to review | Exercised | — |
| Inspect request | Inbox | Inbox and inspector | InboxList | People, summary and source messages | Exercised | — |
| Open original message | Inbox | Inbox and inspector | InboxList | Provider deep link | Exercised | — |
| Inspect attachment | Inbox | Inbox and inspector | InboxList | Preview request image | Exercised | — |
| Inspect discussions | Inbox | Inbox and inspector | InboxList | Held messages and reason | Exercised | — |
| Promote message | Inbox | Inbox and inspector | InboxList | Create request | Exercised | — |
| Start session | Inbox | Inbox and inspector | InboxList | Unsent linked draft with images | Exercised | Basic interaction exercised. Retain the edge case in the check column |
| Choose Prepare | Inbox | Inbox and inspector | InboxList | Inspect investigation instructions | Exercised | — |
| Choose Act | Inbox | Inbox and inspector | InboxList | Inspect branch instructions | Exercised | — |
| Open linked thread | Inbox | Inbox and inspector | InboxList | Restore draft on empty thread | Exercised | — |
| Hand to automation | Inbox | Inbox and inspector | InboxList | Enabled automation only | Exercised | — |
| Mark done | Inbox | Inbox and inspector | InboxList | Also check linked thread banner | Exercised | — |
| Reopen request | Inbox | Inbox and inspector | InboxList | Also check linked thread banner | Exercised | — |

## Terminal and BrowserOS

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Toggle terminal | Terminal | Inspector | TerminalPanel | Ctrl+backtick | Exercised | — |
| Turn on terminal | Terminal | Inspector | TerminalPanel | Explicit consent or disabled by policy | Exercised | — |
| New terminal | Terminal | Inspector | TerminalPanel | Start shell in selected folder | Exercised | — |
| Switch shell | Terminal | Inspector | TerminalPanel | Restore active session | Exercised | — |
| Close shell | Terminal | Inspector | TerminalPanel | End only chosen session | Exercised | — |
| Hide terminal | Terminal | Inspector | TerminalPanel | Keep shell alive | Exercised | — |
| Turn off terminal | Terminal | Inspector | TerminalPanel | Check disabled state | Exercised | — |
| Send control key | Terminal | Inspector | TerminalPanel | Mobile Ctrl latch | Exercised | — |
| Send Ctrl+C | Terminal key bar | Inspector | TerminalPanel | Interrupt fixture process | Exercised | — |
| Paste in terminal | Terminal | Inspector | TerminalPanel | Clipboard permission denial | Exercised | Text paste reached a live fixture shell. OS clipboard denial needs separate testing |

## Browser control

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Take control | BrowserOS | BrowserOS viewer | viewer.ts | Pause work or show unavailable state | Exercised | — |
| Hide viewer | BrowserOS | BrowserOS viewer | viewer.ts | Keep takeover active | Exercised | — |
| Reopen viewer | BrowserOS | BrowserOS viewer | viewer.ts | Preserve paused banner | Exercised | — |
| Return control | BrowserOS | BrowserOS viewer | viewer.ts | Resume only on explicit return | Exercised | — |
| Choose tab | BrowserOS | BrowserOS viewer | viewer.ts | Switch target | Exercised | — |
| Refresh tabs | BrowserOS | BrowserOS viewer | viewer.ts | Show current list | Exercised | — |
| Navigate | BrowserOS | BrowserOS viewer | viewer.ts | Enter URL | Exercised | — |
| New tab | BrowserOS | BrowserOS viewer | viewer.ts | Open separate target | Exercised | — |
| Change layout | BrowserOS | BrowserOS viewer | viewer.ts | Desktop or responsive | Exercised | — |
| Zoom | BrowserOS | BrowserOS viewer | viewer.ts | Inspect remote content | Exercised | — |
| Fit page | BrowserOS | BrowserOS viewer | viewer.ts | Restore framing | Exercised | — |
| Send pointer input | BrowserOS | BrowserOS viewer | viewer.ts | Touch and mouse mapping | Exercised | Mouse and simulated touch reached a separate Chrome page |
| Send text | BrowserOS | BrowserOS viewer | viewer.ts | Clear mobile input | Exercised | — |
| Send Tab | BrowserOS | BrowserOS viewer | viewer.ts | Advance focus | Exercised | — |
| Send Enter | BrowserOS | BrowserOS viewer | viewer.ts | Submit focused field | Exercised | — |
| Send Backspace | BrowserOS | BrowserOS viewer | viewer.ts | Delete one character | Exercised | — |
| Answer page prompt | BrowserOS | BrowserOS viewer | viewer.ts | Forward entered text | Exercised | — |
| Accept dialog | BrowserOS | BrowserOS viewer | viewer.ts | Confirm on fixture only | Exercised | — |
| Cancel dialog | BrowserOS | BrowserOS viewer | viewer.ts | Dismiss without action | Exercised | — |
| Close stuck tab | BrowserOS | BrowserOS viewer | viewer.ts | Target frozen tab only | Exercised | A simulated stuck event drives cancel and confirm. The test closes a real disposable tab and preserves its neighbor |

## Automations

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Create automation | App menu → Automations | Sidebar → Automations | AutomationsPanel | Blank form | Exercised | — |
| Edit automation | App menu → Automations | Sidebar → Automations | AutomationsPanel | Restore name, folder and prompt | Exercised | — |
| Set interval | App menu → Automations | Sidebar → Automations | AutomationsPanel | Validate minimum minutes | Exercised | — |
| Set daily time | App menu → Automations | Sidebar → Automations | AutomationsPanel | Check local clock | Exercised | — |
| Limit to weekdays | App menu → Automations | Sidebar → Automations | AutomationsPanel | Skip weekends | Exercised | — |
| Choose Inbox trigger | App menu → Automations | Sidebar → Automations | AutomationsPanel | Prevent duplicate rule | Exercised | Basic interaction exercised. Retain the edge case in the check column |
| Choose Prepare | App menu → Automations | Sidebar → Automations | AutomationsPanel | Show instructions | Exercised | — |
| Choose Act | App menu → Automations | Sidebar → Automations | AutomationsPanel | Show limits | Exercised | — |
| Set stop condition | App menu → Automations | Sidebar → Automations | AutomationsPanel | Reveal run cap | Exercised | — |
| Set maximum runs | App menu → Automations | Sidebar → Automations | AutomationsPanel | Validate range | Exercised | — |
| Save | App menu → Automations | Sidebar → Automations | AutomationsPanel | Invalid or empty prompt | Exercised | — |
| Cancel edit | App menu → Automations | Sidebar → Automations | AutomationsPanel | Discard changes | Exercised | — |
| Enable | App menu → Automations | Sidebar → Automations | AutomationsPanel | Next run shown | Exercised | — |
| Disable | App menu → Automations | Sidebar → Automations | AutomationsPanel | No scheduled execution | Exercised | — |
| Run now | App menu → Automations | Sidebar → Automations | AutomationsPanel | Scheduled only, report failure | Exercised | — |
| Open last thread | App menu → Automations | Sidebar → Automations | AutomationsPanel | Navigate to correct run | Exercised | — |
| Delete | App menu → Automations | Sidebar → Automations | AutomationsPanel | Confirm deletion | Exercised | — |

## Learnings

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Accept initial offer | App menu → Learnings | Sidebar → Learnings | LearnOffer | After a completed result and approved index | Exercised | — |
| Decline initial offer | App menu → Learnings | Sidebar → Learnings | LearnOffer | Choice persists | Exercised | — |
| Dismiss learning result | App menu → Learnings | Sidebar → Learnings | LearnOffer | Hide digest | Exercised | — |
| Add lesson | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Keep user authorship | Exercised | — |
| Remember in chat | App menu → Learnings | Sidebar → Learnings | Service | Recognize explicit prefix | Exercised | — |
| Select review tab | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Fresh count | Exercised | — |
| Select active tab | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Exclude retired | Exercised | — |
| Select retired tab | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Show inactive rules | Exercised | — |
| Show evidence | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Reveal quotes | Exercised | — |
| Keep lesson | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Clear new status | Exercised | — |
| Edit lesson | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Update wording and enforcement | Exercised | — |
| Change scope | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Project, folder or global | Exercised | — |
| Save lesson | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Learning cannot overwrite | Exercised | — |
| Cancel edit | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Original remains | Exercised | — |
| Retire lesson | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Move out of active | Exercised | — |
| Restore lesson | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Return to active | Exercised | — |
| Delete retired lesson | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Check removal | Exercised | — |
| Toggle Daily | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Persist schedule | Exercised | — |
| Set learning window | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Select supported days | Exercised | — |
| Learn now | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Progress, busy, failure | Exercised | Basic interaction exercised. Retain the edge case in the check column |
| Toggle Coach | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Persist enabled state | Exercised | — |
| Change Coach model | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Disable when off | Exercised | — |
| Inspect Coach history | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Show decisions | Exercised | — |
| Open Toolsmith thread | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Source run | Exercised | — |
| Expand proposal | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Review findings | Exercised | — |
| Approve improvement | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Start only after approval | Exercised | Confirmed the request and source thread using a fixture. No external branch was created |
| Dismiss proposal | App menu → Learnings | Sidebar → Learnings | LearningsPanel | Remove from review | Exercised | — |

## Modules and actions

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Show installed | App menu → Modules | Workspace menu → Modules | ModulesSettings | Empty list | Exercised | — |
| Browse registry | App menu → Modules | Workspace menu → Modules | ModuleStore | Show availability | Exercised | — |
| Refresh registry | App menu → Modules | Workspace menu → Modules | ModuleStore | Handle offline failure | Exercised | — |
| Inspect permissions | App menu → Modules | Workspace menu → Modules | ModuleStore | Check hosts and secrets before install | Exercised | — |
| Install from link | App menu → Modules | Workspace menu → Modules | ModuleStore | Validate repository and revision | Exercised | — |
| Confirm install | App menu → Modules | Workspace menu → Modules | ModuleStore | Fixture only | Exercised | — |
| Cancel install | App menu → Modules | Workspace menu → Modules | ModuleStore | Nothing installed | Exercised | — |
| Update module | App menu → Modules | Workspace menu → Modules | ModuleStore | Preview change | Exercised | — |
| Roll back | App menu → Modules | Workspace menu → Modules | ModuleStore | Restore previous version | Exercised | — |
| Remove module | App menu → Modules | Workspace menu → Modules | ModuleStore | Confirm removal | Exercised | — |
| Open settings | App menu → Modules | Workspace menu → Modules | ModulesSettings | Select installed module | Exercised | — |
| Enable module | App menu → Modules | Workspace menu → Modules | ModulesSettings | Persist state | Exercised | — |
| Disable module | App menu → Modules | Workspace menu → Modules | ModulesSettings | Hide disabled actions | Exercised | — |
| Connect | App menu → Modules | Workspace menu → Modules | ModulesSettings | Check permission disclosure | Exercised | Simulated OAuth handoff. No account authorized |
| Disconnect | App menu → Modules | Workspace menu → Modules | ModulesSettings | Clear active connection | Exercised | Confirmed disconnect against a fixture |
| Save configuration | App menu → Modules | Workspace menu → Modules | ModulesSettings | Required inputs and failures | Exercised | — |
| Choose action | Actions | Actions | ActionsPanel | Inspect form | Exercised | — |
| Configure missing module | Actions | Actions | ActionsPanel | Return to settings | Exercised | — |
| Preview action | Actions | Actions | ActionsPanel | Show consequences | Exercised | — |
| Go back | Actions | Actions | ActionsPanel | No side effect | Exercised | — |
| Confirm action | Actions | Actions | ActionsPanel | Only approved fake action | Exercised | — |
| Inspect result | Actions | Actions | ActionsPanel | Display failure details | Exercised | Sample success exercised. Failure details still need a paired check |

## MCP

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Inspect connection | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Unavailable adapter or cached tools | Exercised | — |
| Check connection | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Busy elsewhere or failed | Exercised | Basic interaction exercised. Retain the edge case in the check column |
| Enable server | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Persist choice | Exercised | — |
| Disable server | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Block checks | Exercised | — |
| Sign in | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | OAuth on synthetic endpoint | Exercised | — |
| Open approval page | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Only supported URL | Exercised | Checked the target and opening through isolated browser and Mac host adapters. No live account authorized |
| Complete sign-in | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Reject bad callback | Exercised | Basic interaction exercised. Retain the edge case in the check column |
| Cancel operation | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Stop pending check | Exercised | — |
| Add server | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Name and HTTPS URL | Exercised | — |
| Select authentication | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Auto, OAuth or none | Exercised | — |
| Save server | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Prevent duplicate name | Exercised | Basic interaction exercised. Retain the edge case in the check column |
| Cancel add | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | No change | Exercised | — |
