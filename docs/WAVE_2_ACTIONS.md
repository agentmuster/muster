# Wave 2 action inventory

Checked on 15 December 2026 against the Mac workspace at `5aae161`. The reference is the running web build with a disposable home, synthetic history and fake Pi. The walkthrough covered sign-in, home, history, the app and thread menus, a running queue, slash commands, management dialogs, terminal opt-in and a 390 px viewport. Conditional controls, errors, keyboard handlers and integration flows were also traced in source. No provider, external action or real approval was used.

Each row names the control or expected outcome to test. **Separate** means distinct implementations. **Shared** means shared code exists, with end-to-end parity still to verify. **Gap** means the Mac split view still needs the action. **Platform** marks a difference that still needs validation. **Exercised** refers only to the [synthetic checks](#queue) described below. “Web window” means Open original workspace. Keep that fallback until gaps and platform decisions have been verified.

**Review at `24d2b9d`.** Of 246 rows, 10 are Exercised, 126 Shared, 54 Separate, 42 Gap and 14 Platform. These categories describe implementation and evidence for each row. They cannot be used to calculate a completion percentage. See the [handoff review](MUSTER_WAVE_2_HANDOFF.md#implementation-log) for additional checks and reproductions.

## App and navigation

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Sign in | Login page | Host session exchange | — | Wrong password then valid cookie | Platform | Desktop key stays in host |
| Sign out | App menu | Web window | — | Revoke session or exit Access | Platform | Host signs in automatically |
| Reopen deep link | Thread URL | Window and tray | — | Load correct ID once | Separate | — |
| Go back | Browser history | Back | — | Restore prior thread | Separate | — |
| Go forward | Browser history | Forward | — | Restore next thread even if Back resolves later | Separate | Web returned to the stale thread on both revisions |
| Toggle sidebar | Mobile header | ⌘B | — | Keep selection on narrow screens | Separate | — |
| Open Threads | Header or sidebar | Sidebar | — | Check Needs you, Running and Recent order | Separate | — |
| Filter by project | Header or sidebar | Sidebar | — | Persist choice and recover removed project | Separate | — |
| Filter No project | Header or sidebar | Web window | — | Unassigned only | Gap | — |
| Open thread | Header or sidebar | Sidebar | — | Verify project, run and attention labels | Separate | — |
| Read ticket tags | Header or sidebar | Web window | — | Multiple tickets | Gap | — |
| Mark seen | Header or sidebar | Sidebar | — | Viewing clears reply but keeps waiting question | Separate | — |
| Open alert | Header or sidebar | Native notification | — | Open once with correct count | Platform | OS permissions |
| Dismiss alert | Header or sidebar | Notification Center | — | Remove only this alert | Platform | — |
| Enable notifications | App menu | Tray | — | Permission denied and retry | Platform | — |
| Disable notifications | App menu | Tray | — | Suppress next alert | Platform | — |
| Refresh index | Sidebar footer | Footer | — | Show progress or actionable failure | Separate | — |
| Reload app | App menu | Web window | — | Refresh build and model list | Gap | Mac reload alone does not clear model cache |
| Dismiss error | Header or sidebar | Error banner | — | Recover without losing work | Separate | — |
| Install PWA | Browser install menu | App bundle | — | Manifest and Home Screen | Platform | Web installation only |
| Recover after offline | Offline page | Service retry | — | No private cached response | Platform | Service worker on web |

## Start, find and continue

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| New session | Header or thread options | ⌘N | — | Clear active selection | Separate | — |
| Choose working directory | Home or History | Folder picker | — | Reject outside workspace | Platform | Native picker on Mac |
| Start without history | Home or History | New thread or History | — | Create one thread with no sources | Separate | — |
| Start with selected sources | Home or History | New thread or History | — | Check sources in first prompt | Separate | — |
| Find sessions | Home or History | New thread or History | — | Show provider notice and progress | Separate | — |
| Submit finder by keyboard | Home or History | New thread | — | ⌘ or Ctrl+Enter | Separate | — |
| Cancel search | Home or History | New thread or History | — | Stop progress and retain task | Separate | — |
| Retry finder | Home or History | New thread or History | — | Error then one successful run | Separate | — |
| Inspect recommendation | Home or History | New thread or History | — | Review reasoning and recent-edit warning | Separate | — |
| Search history | Sidebar search | ⌘K | — | Match by engine and keyword | Separate | — |
| Open source preview | Home or History | New thread or History | — | Check transcript, role and path | Separate | — |
| Close preview | Home or History | New thread or History | — | Return to results | Separate | — |
| Continue | Home or History | New thread or History | — | Eligible Pi writes original only | Separate | — |
| Split | Home or History | New thread or History | — | Fork Pi or import Claude Code or Codex | Separate | — |
| New with context | Home or History | New thread or History | — | Original remains unchanged | Separate | — |
| Add source | Home or History | New thread or History | — | Six-source limit | Separate | — |
| Remove source | Home or History | New thread or History | — | Retain other selections | Separate | — |

## Conversation and composer

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Change model | Thread | Conversation | — | Check unavailable saved model | Separate | — |
| Change thinking level | Thread | Conversation | — | Respect model capabilities | Separate | — |
| Read rich reply | Thread | Conversation | — | Markdown, code and table | Separate | — |
| Copy reply | Thread | Web window | — | Copy exact text | Gap | — |
| Copy code block | Thread | Web window | — | Preserve newlines | Gap | — |
| Open chat image | Thread | Conversation | — | Full-size local image | Separate | — |
| Close image | Thread | Conversation | — | Return to reply | Separate | — |
| Expand thinking | Thread | Web window | — | Inspect saved reasoning | Gap | — |
| Show thinking | Thread | Web window | — | Persist visibility | Gap | — |
| Show tool calls | Thread | Web window | — | Persist visibility | Gap | — |
| Expand tool result | Thread | Activity | — | Inspect saved result | Separate | — |
| Read Coach card | Thread | Web window | — | Paused call visible when tools hidden | Gap | — |
| Read learning card | Thread | Web window | — | Distinguish from agent text | Gap | — |
| Inspect saved output | Thread | Web window | — | Reconnect and compare | Gap | — |
| Stop reply | Thread | Conversation | — | Stop job from header or composer | Separate | — |
| Retry reply | Thread | Web window | — | Confirm branch without undoing edits | Gap | — |
| Reload messages | Thread | Web window | — | Preserve unsent text | Gap | — |
| Send message | Thread | Conversation | — | Enter once, ignore IME composition | Separate | — |
| Insert newline | Thread | Conversation | — | Shift+Enter | Separate | — |
| Browse slash commands | Thread | Slash button | — | Filter by prefix | Gap | Only inserts slash |
| Navigate commands | Thread | Web window | — | Arrow keys wrap | Gap | — |
| Select command | Thread | Web window | — | Tap, Enter or Tab | Gap | — |
| Dismiss commands | Thread | Web window | — | Escape keeps text | Gap | — |
| Attach image | Thread | Conversation | — | Accept supported type and reject invalid file | Separate | — |
| Paste image | Thread | Conversation | — | Clipboard image only | Separate | — |
| Drop image | Thread | Web window | — | Multiple files | Gap | — |
| Remove attachment | Thread | Conversation | — | Other images remain | Separate | — |
| Paste long text | Thread | Web window | — | Create chip and preserve payload | Gap | — |
| Preview paste | Thread | Web window | — | Read all lines | Gap | — |
| Copy paste | Thread | Web window | — | Preserve whitespace | Gap | — |
| Remove paste | Thread | Web window | — | Keep typed text | Gap | — |
| Start dictation | Thread | OS dictation pending | — | Permission and unavailable states | Platform | Verify on device |
| Stop dictation | Thread | OS dictation pending | — | Final words inserted once | Platform | — |
| Answer select | Thread | Conversation | QuestionCard | One option | Shared | — |
| Confirm question | Thread | Conversation | QuestionCard | Yes | Shared | — |
| Decline question | Thread | Conversation | QuestionCard | No | Shared | — |
| Submit written answer | Thread | Conversation | QuestionCard | Input and multiline editor | Shared | — |
| Skip question | Thread | Conversation | QuestionCard | Cancel pending dialog | Shared | — |
| Open background work | Thread | Conversation | BackgroundPanel | Count and strip agree | Shared | — |
| Inspect job | Thread | Conversation | BackgroundPanel | Refresh output and status | Shared | — |
| Stop background work | Thread | Conversation | BackgroundPanel | Confirm and check stopped state | Shared | — |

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
| Inspect hold reason | Queue row | Queue row | QueuePanel | Discussion, scope, owner, sender and note | Shared | Discussion covered by render test, other labels need UI fixtures |
| View queued thumbnail | Queue row | Queue row | QueuePanel | Decode an upload sent by another client | Exercised | — |
| Open queued image | Queue row | Queue row | QueuePanel | Open authenticated link in a second window | Shared | Offline preview blocks external windows |
| Recover text draft | Composer | Composer | createThreadDrafts | Leave and return mid-run, verify other editor is empty | Exercised | Unsent image was lost on web and retained on Mac |
| Reconnect | Reload thread | Reload thread | threadChannel | Check held queue and final conversation on reload | Exercised | No provider in fixture |
| Resize during a reply | Responsive layout | Inspector divider | Mac Inspector | Drag, ArrowLeft, expand, restore, close and reopen | Exercised | Mac split view only. Escape from the narrow inspector lost focus |

## Context and review

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Read usage | Thread header or Files | Composer | — | Show percent when available | Separate | — |
| Inspect context details | Thread header or Files | Web window | — | Tokens, capacity and unknown state | Gap | — |
| Compact now | Thread header or Files | Web window | — | Disable while busy | Gap | — |
| Set auto-compact | Thread header or Files | Web window | — | Persist by model and respect folder override | Gap | — |
| Reset threshold | Thread header or Files | Web window | — | Pi default restored | Gap | — |
| View sources | Thread header or Files | Web window | — | Disabled before first retrieval | Gap | — |
| Inspect cited excerpt | Thread header or Files | Web window | — | Open matching session | Gap | — |
| Open file from chat | Thread header or Files | Web window | — | Link only listed path | Gap | — |
| List changes | Thread header or Files | Changes | — | Verify counts | Separate | — |
| List artifacts | Thread header or Files | Inspector | — | Separate reports from code | Gap | — |
| Inspect diff | Thread header or Files | Changes | — | Binary or missing baseline | Separate | Mac patch renderer |
| Toggle whole file | Thread header or Files | Web window | — | Expand diff context | Gap | — |
| Preview file | Thread header or Files | Web window | — | Safe text, image, PDF or sandboxed report | Gap | — |
| Open file | Thread header or Files | Changes | — | Open current version | Separate | — |
| Download file | Thread header or Files | Changes | — | Correct bytes and name | Separate | — |
| Remove listing | Thread header or Files | Web window | — | Disk file remains | Gap | — |
| Open PR from chat | Thread header or Files | Web window | — | Configured provider link | Gap | — |

## Pull requests

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Set up provider | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Missing or unconfigured provider | Shared | — |
| Open provider link | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Correct repository | Shared | — |
| Inspect description | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Expand details | Shared | — |
| Load diff | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Closed or failed state | Shared | — |
| Expand file | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Inspect one patch | Shared | — |
| Collapse file | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Retain other files | Shared | — |
| Expand all | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Every patch visible | Shared | — |
| Collapse all | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Return to file list | Shared | — |
| Refresh review | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Changed head invalidates review | Shared | — |
| Mark reviewed | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Only open, current head | Shared | — |
| Check merge | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Block failing checks | Shared | — |
| Cancel merge | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | No mutation | Shared | — |
| Confirm merge | Files → Pull requests | Inspector → Pull requests | PullRequestsPanel | Explicit approval on fake host only | Shared | — |

## Inbox

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Refresh feeds | Inbox | Inbox | — | Progress and failure | Separate | — |
| Show done | Inbox | Inbox | — | Include handled requests | Separate | — |
| Hide done | Inbox | Inbox | — | Return to open only | Separate | — |
| Regroup | Inbox | Web window | — | Recover from grouping failure | Gap | — |
| Open new lessons | Inbox | Web window | — | Digest links to review | Gap | — |
| Inspect request | Inbox | Inbox | — | People, summary and source messages | Separate | — |
| Open original message | Inbox | Inbox | — | Provider deep link | Separate | — |
| Inspect attachment | Inbox | Inbox | — | Preview request image | Separate | — |
| Inspect discussions | Inbox | Web window | — | Held messages and reason | Gap | — |
| Promote message | Inbox | Web window | — | Create request | Gap | — |
| Start session | Inbox | Inbox | — | Unsent linked draft with images | Separate | — |
| Choose Prepare | Inbox | Inbox | — | Inspect investigation instructions | Platform | Mac per-request choice |
| Choose Act | Inbox | Inbox | — | Inspect branch instructions | Platform | Mac per-request choice |
| Open linked thread | Inbox | Inbox | — | Restore draft on empty thread | Separate | — |
| Hand to automation | Inbox | Web window | — | Enabled automation only | Gap | — |
| Mark done | Inbox | Inbox | — | Also check linked thread banner | Separate | — |
| Reopen request | Inbox | Inbox | — | Also check linked thread banner | Separate | — |

## Terminal and BrowserOS

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Toggle terminal | Terminal | Separate window | TerminalPanel | Ctrl+backtick | Platform | Verify shortcut in both windows |
| Turn on terminal | Terminal | Terminal window | TerminalPanel | Explicit consent or disabled by policy | Shared | — |
| New terminal | Terminal | Terminal window | TerminalPanel | Start shell in selected folder | Shared | — |
| Switch shell | Terminal | Terminal window | TerminalPanel | Restore active session | Shared | — |
| Close shell | Terminal | Terminal window | TerminalPanel | End only chosen session | Shared | — |
| Hide terminal | Terminal | Terminal window | TerminalPanel | Keep shell alive | Shared | — |
| Turn off terminal | Terminal | Terminal window | TerminalPanel | Check disabled state | Shared | — |
| Send control key | Terminal | Terminal window | TerminalPanel | Mobile Ctrl latch | Shared | — |
| Send Ctrl+C | Terminal key bar | Terminal window | TerminalPanel | Interrupt fixture process | Shared | — |
| Paste in terminal | Terminal | Terminal window | TerminalPanel | Clipboard permission denial | Shared | — |

## Browser control

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Take control | BrowserOS | BrowserOS viewer | viewer.ts | Pause work or show unavailable state | Shared | — |
| Hide viewer | BrowserOS | BrowserOS viewer | viewer.ts | Keep takeover active | Shared | — |
| Reopen viewer | BrowserOS | BrowserOS viewer | viewer.ts | Preserve paused banner | Shared | — |
| Return control | BrowserOS | BrowserOS viewer | viewer.ts | Resume only on explicit return | Shared | — |
| Choose tab | BrowserOS | BrowserOS viewer | viewer.ts | Switch target | Shared | — |
| Refresh tabs | BrowserOS | BrowserOS viewer | viewer.ts | Show current list | Shared | — |
| Navigate | BrowserOS | BrowserOS viewer | viewer.ts | Enter URL | Shared | — |
| New tab | BrowserOS | BrowserOS viewer | viewer.ts | Open separate target | Shared | — |
| Change layout | BrowserOS | BrowserOS viewer | viewer.ts | Desktop or responsive | Shared | — |
| Zoom | BrowserOS | BrowserOS viewer | viewer.ts | Inspect remote content | Shared | — |
| Fit page | BrowserOS | BrowserOS viewer | viewer.ts | Restore framing | Shared | — |
| Send pointer input | BrowserOS | BrowserOS viewer | viewer.ts | Touch and mouse mapping | Shared | — |
| Send text | BrowserOS | BrowserOS viewer | viewer.ts | Clear mobile input | Shared | — |
| Send Tab | BrowserOS | BrowserOS viewer | viewer.ts | Advance focus | Shared | — |
| Send Enter | BrowserOS | BrowserOS viewer | viewer.ts | Submit focused field | Shared | — |
| Send Backspace | BrowserOS | BrowserOS viewer | viewer.ts | Delete one character | Shared | — |
| Answer page prompt | BrowserOS | BrowserOS viewer | viewer.ts | Forward entered text | Shared | — |
| Accept dialog | BrowserOS | BrowserOS viewer | viewer.ts | Confirm on fixture only | Shared | — |
| Cancel dialog | BrowserOS | BrowserOS viewer | viewer.ts | Dismiss without action | Shared | — |
| Close stuck tab | BrowserOS | BrowserOS viewer | viewer.ts | Target frozen tab only | Shared | — |

## Automations

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Create automation | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Blank form | Shared | — |
| Edit automation | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Restore name, folder and prompt | Shared | — |
| Set interval | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Validate minimum minutes | Shared | — |
| Set daily time | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Check local clock | Shared | — |
| Limit to weekdays | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Skip weekends | Shared | — |
| Choose Inbox trigger | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Prevent duplicate rule | Shared | — |
| Choose Prepare | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Show instructions | Shared | — |
| Choose Act | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Show limits | Shared | — |
| Set stop condition | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Reveal run cap | Shared | — |
| Set maximum runs | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Validate range | Shared | — |
| Save | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Invalid or empty prompt | Shared | — |
| Cancel edit | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Discard changes | Shared | — |
| Enable | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Next run shown | Shared | — |
| Disable | App menu → Automations | Workspace menu → Automations | AutomationsPanel | No scheduled execution | Shared | — |
| Run now | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Scheduled only, report failure | Shared | — |
| Open last thread | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Navigate to correct run | Shared | — |
| Delete | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Confirm deletion | Shared | — |

## Learnings

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Accept initial offer | App menu → Learnings | Web window | LearnOffer | Only after index | Gap | — |
| Decline initial offer | App menu → Learnings | Web window | LearnOffer | Choice persists | Gap | — |
| Dismiss learning result | App menu → Learnings | Web window | LearnOffer | Hide digest | Gap | — |
| Add lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Keep user authorship | Shared | — |
| Remember in chat | App menu → Learnings | Conversation | Service | Recognize explicit prefix | Separate | — |
| Select review tab | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Fresh count | Shared | — |
| Select active tab | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Exclude retired | Shared | — |
| Select retired tab | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Show inactive rules | Shared | — |
| Show evidence | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Reveal quotes | Shared | — |
| Keep lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Clear new status | Shared | — |
| Edit lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Update wording and enforcement | Shared | — |
| Change scope | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Project, folder or global | Shared | — |
| Save lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Learning cannot overwrite | Shared | — |
| Cancel edit | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Original remains | Shared | — |
| Retire lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Move out of active | Shared | — |
| Restore lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Return to active | Shared | — |
| Delete retired lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Check removal | Shared | — |
| Toggle Daily | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Persist schedule | Shared | — |
| Set learning window | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Select supported days | Shared | — |
| Learn now | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Progress, busy, failure | Shared | — |
| Toggle Coach | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Persist enabled state | Shared | — |
| Change Coach model | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Disable when off | Shared | — |
| Inspect Coach history | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Show decisions | Shared | — |
| Open Toolsmith thread | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Source run | Shared | — |
| Expand proposal | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Review findings | Shared | — |
| Approve improvement | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Start only after approval | Shared | — |
| Dismiss proposal | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Remove from review | Shared | — |

## Modules and actions

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Show installed | App menu → Modules | Workspace menu → Modules | ModulesSettings | Empty list | Shared | — |
| Browse registry | App menu → Modules | Workspace menu → Modules | ModuleStore | Show availability | Shared | — |
| Refresh registry | App menu → Modules | Workspace menu → Modules | ModuleStore | Handle offline failure | Shared | — |
| Inspect permissions | App menu → Modules | Workspace menu → Modules | ModuleStore | Check hosts and secrets before install | Shared | — |
| Install from link | App menu → Modules | Workspace menu → Modules | ModuleStore | Validate repository and revision | Shared | — |
| Confirm install | App menu → Modules | Workspace menu → Modules | ModuleStore | Fixture only | Shared | — |
| Cancel install | App menu → Modules | Workspace menu → Modules | ModuleStore | Nothing installed | Shared | — |
| Update module | App menu → Modules | Workspace menu → Modules | ModuleStore | Preview change | Shared | — |
| Roll back | App menu → Modules | Workspace menu → Modules | ModuleStore | Restore previous version | Shared | — |
| Remove module | App menu → Modules | Workspace menu → Modules | ModuleStore | Confirm removal | Shared | — |
| Open settings | App menu → Modules | Workspace menu → Modules | ModulesSettings | Select installed module | Shared | — |
| Enable module | App menu → Modules | Workspace menu → Modules | ModulesSettings | Persist state | Shared | — |
| Disable module | App menu → Modules | Workspace menu → Modules | ModulesSettings | Hide disabled actions | Shared | — |
| Connect | App menu → Modules | Workspace menu → Modules | ModulesSettings | Check permission disclosure | Shared | — |
| Disconnect | App menu → Modules | Workspace menu → Modules | ModulesSettings | Clear active connection | Shared | — |
| Save configuration | App menu → Modules | Workspace menu → Modules | ModulesSettings | Required inputs and failures | Shared | — |
| Choose action | Actions | Actions | ActionsPanel | Inspect form | Shared | — |
| Configure missing module | Actions | Actions | ActionsPanel | Return to settings | Shared | — |
| Preview action | Actions | Actions | ActionsPanel | Show consequences | Shared | — |
| Go back | Actions | Actions | ActionsPanel | No side effect | Shared | — |
| Confirm action | Actions | Actions | ActionsPanel | Only approved fake action | Shared | — |
| Inspect result | Actions | Actions | ActionsPanel | Display failure details | Shared | — |

## MCP

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Inspect connection | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Unavailable adapter or cached tools | Shared | — |
| Check connection | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Busy elsewhere or failed | Shared | — |
| Enable server | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Persist choice | Shared | — |
| Disable server | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Block checks | Shared | — |
| Sign in | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | OAuth on synthetic endpoint | Shared | — |
| Open approval page | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Only supported URL | Shared | — |
| Complete sign-in | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Reject bad callback | Shared | — |
| Cancel operation | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Stop pending check | Shared | — |
| Add server | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Name and HTTPS URL | Shared | — |
| Select authentication | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Auto, OAuth or none | Shared | — |
| Save server | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | Prevent duplicate name | Shared | — |
| Cancel add | App menu → MCP connections | Workspace menu → MCP connections | McpConnections | No change | Shared | — |
