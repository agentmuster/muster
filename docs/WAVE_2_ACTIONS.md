# Wave 2 action inventory

Updated 15 December 2026. The original baseline was the first Mac workspace at `5aae161`. The follow-up audit at `24d2b9d` found 54 separate implementations and 42 gaps. Both entry points now render [Workspace](../web/workspace.tsx), including the same live CopilotKit conversation. Mac panels use [Inspector](../web/inspector.tsx).

**Evidence.** Of 246 rows, 25 are Exercised, 210 are Shared and 11 are Platform. Exercised means observed in automated interactions on both clients, including synthetic scenarios. Shared means code is reachable from both clients and still needs a per-action acceptance check. Platform means different host behavior or permission requirements. These counts do not establish 100% parity. See [queue and creator checks](../scripts/smoke-queue.mjs).

## App and navigation

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Sign in | Login page | Host session exchange | — | Wrong password then valid cookie | Platform | Desktop key stays in host |
| Sign out | App menu | Web window | — | Revoke session or exit Access | Platform | Host signs in automatically |
| Reopen deep link | Thread URL | Window and tray | Workspace | Load correct ID once | Exercised | — |
| Go back | Browser history | Back | Workspace | Restore prior thread | Exercised | — |
| Go forward | Browser history | Forward | Workspace | Restore next thread even if Back resolves later | Exercised | — |
| Toggle sidebar | Mobile header | ⌘B | Workspace | Keep selection on narrow screens | Shared | — |
| Open Threads | Header or sidebar | Sidebar | Workspace | Check Needs you, Running and Recent order | Shared | — |
| Filter by project | Header or sidebar | Sidebar | Workspace | Persist choice and recover removed project | Shared | — |
| Filter No project | Header or sidebar | Header or sidebar | Workspace | Unassigned only | Shared | — |
| Open thread | Header or sidebar | Sidebar | Workspace | Verify project, run and attention labels | Exercised | — |
| Read ticket tags | Header or sidebar | Header or sidebar | Workspace | Multiple tickets | Shared | — |
| Mark seen | Header or sidebar | Sidebar | Workspace | Viewing clears reply but keeps waiting question | Shared | — |
| Open alert | Header or sidebar | Native notification | — | Open once with correct count | Platform | OS permissions |
| Dismiss alert | Header or sidebar | Notification Center | — | Remove only this alert | Platform | — |
| Enable notifications | App menu | Tray | — | Permission denied and retry | Platform | — |
| Disable notifications | App menu | Tray | — | Suppress next alert | Platform | — |
| Refresh index | Sidebar footer | Footer | Workspace | Show progress or actionable failure | Shared | — |
| Reload app | App menu | App menu | Workspace | Refresh build and model list | Shared | — |
| Dismiss error | Header or sidebar | Error banner | Workspace | Recover without losing work | Shared | — |
| Install PWA | Browser install menu | App bundle | — | Manifest and Home Screen | Platform | Web installation only |
| Recover after offline | Offline page | Service retry | — | No private cached response | Platform | Service worker on web |

## Start, find and continue

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| New session | Header or thread options | ⌘N | FinderPanel / Workspace | Clear active selection | Shared | — |
| Choose working directory | Home or History | Folder picker | — | Reject outside workspace | Platform | Native picker on Mac |
| Start without history | Home or History | New thread or History | FinderPanel / Workspace | Create one thread with no sources | Shared | — |
| Start with selected sources | Home or History | New thread or History | FinderPanel / Workspace | Check sources in first prompt | Exercised | — |
| Find sessions | Home or History | New thread or History | FinderPanel / Workspace | Show provider notice and progress | Shared | — |
| Submit finder by keyboard | Home or History | New thread | FinderPanel / Workspace | ⌘ or Ctrl+Enter | Shared | — |
| Cancel search | Home or History | New thread or History | FinderPanel / Workspace | Stop progress and retain task | Shared | — |
| Retry finder | Home or History | New thread or History | FinderPanel / Workspace | Error then one successful run | Shared | — |
| Inspect recommendation | Home or History | New thread or History | FinderPanel / Workspace | Review reasoning and recent-edit warning | Shared | — |
| Search history | Sidebar search | ⌘K | FinderPanel / Workspace | Match by engine and keyword | Exercised | — |
| Open source preview | Home or History | New thread or History | FinderPanel / Workspace | Check transcript, role and path | Shared | — |
| Close preview | Home or History | New thread or History | FinderPanel / Workspace | Return to results | Shared | — |
| Continue | Home or History | New thread or History | FinderPanel / Workspace | Eligible Pi writes original only | Shared | — |
| Split | Home or History | New thread or History | FinderPanel / Workspace | Fork Pi or import Claude Code or Codex | Shared | — |
| New with context | Home or History | New thread or History | FinderPanel / Workspace | Original remains unchanged | Shared | — |
| Add source | Home or History | New thread or History | FinderPanel / Workspace | Six-source limit | Exercised | — |
| Remove source | Home or History | New thread or History | FinderPanel / Workspace | Retain other selections | Shared | — |

## Conversation and composer

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Change model | Thread | Conversation | ChatMessage / ChatInput | Check unavailable saved model | Shared | — |
| Change thinking level | Thread | Conversation | ChatMessage / ChatInput | Respect model capabilities | Shared | — |
| Read rich reply | Thread | Conversation | ChatMessage / ChatInput | Markdown, code and table | Shared | — |
| Copy reply | Thread | Thread | ChatMessage / ChatInput | Copy exact text | Shared | — |
| Copy code block | Thread | Thread | ChatMessage / ChatInput | Preserve newlines | Shared | — |
| Open chat image | Thread | Conversation | ChatMessage / ChatInput | Full-size local image | Shared | — |
| Close image | Thread | Conversation | ChatMessage / ChatInput | Return to reply | Shared | — |
| Expand thinking | Thread | Thread | ChatMessage / ChatInput | Inspect saved reasoning | Shared | — |
| Show thinking | Thread | Thread | ChatMessage / ChatInput | Persist visibility | Shared | — |
| Show tool calls | Thread | Thread | ChatMessage / ChatInput | Persist visibility | Shared | — |
| Expand tool result | Thread | Activity | ChatMessage / ChatInput | Inspect saved result | Shared | — |
| Read Coach card | Thread | Thread | ChatMessage / ChatInput | Paused call visible when tools hidden | Shared | — |
| Read learning card | Thread | Thread | ChatMessage / ChatInput | Distinguish from agent text | Shared | — |
| Inspect saved output | Thread | Thread | ChatMessage / ChatInput | Reconnect and compare | Shared | — |
| Stop reply | Thread | Conversation | ChatMessage / ChatInput | Stop job from header or composer | Exercised | — |
| Retry reply | Thread | Thread | ChatMessage / ChatInput | Confirm branch without undoing edits | Shared | — |
| Reload messages | Thread | Thread | ChatMessage / ChatInput | Preserve unsent text | Shared | — |
| Send message | Thread | Conversation | ChatMessage / ChatInput | Enter once, ignore IME composition | Exercised | — |
| Insert newline | Thread | Conversation | ChatMessage / ChatInput | Shift+Enter | Shared | — |
| Browse slash commands | Thread | Composer | ChatMessage / ChatInput | Filter by prefix | Shared | — |
| Navigate commands | Thread | Thread | ChatMessage / ChatInput | Arrow keys wrap | Shared | — |
| Select command | Thread | Thread | ChatMessage / ChatInput | Tap, Enter or Tab | Shared | — |
| Dismiss commands | Thread | Thread | ChatMessage / ChatInput | Escape keeps text | Shared | — |
| Attach image | Thread | Conversation | ChatMessage / ChatInput | Accept supported type and reject invalid file | Exercised | — |
| Paste image | Thread | Conversation | ChatMessage / ChatInput | Clipboard image only | Shared | — |
| Drop image | Thread | Thread | ChatMessage / ChatInput | Multiple files | Shared | — |
| Remove attachment | Thread | Conversation | ChatMessage / ChatInput | Other images remain | Exercised | — |
| Paste long text | Thread | Thread | ChatMessage / ChatInput | Create chip and preserve payload | Shared | — |
| Preview paste | Thread | Thread | ChatMessage / ChatInput | Read all lines | Shared | — |
| Copy paste | Thread | Thread | ChatMessage / ChatInput | Preserve whitespace | Shared | — |
| Remove paste | Thread | Thread | ChatMessage / ChatInput | Keep typed text | Shared | — |
| Start dictation | Thread | Composer | — | Permission and unavailable states | Platform | Verify on device |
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
| Read usage | Thread header or Files | Composer | FilesPanel / Workspace | Show percent when available | Shared | — |
| Inspect context details | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Tokens, capacity and unknown state | Shared | — |
| Compact now | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Disable while busy | Shared | — |
| Set auto-compact | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Persist by model and respect folder override | Shared | — |
| Reset threshold | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Pi default restored | Shared | — |
| View sources | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Disabled before first retrieval | Shared | — |
| Inspect cited excerpt | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Open matching session | Shared | — |
| Open file from chat | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Link only listed path | Shared | — |
| List changes | Thread header or Files | Changes | FilesPanel / Workspace | Verify counts | Exercised | — |
| List artifacts | Thread header or Files | Inspector | FilesPanel / Workspace | Separate reports from code | Shared | — |
| Inspect diff | Thread header or Files | Changes | FilesPanel / Workspace | Binary or missing baseline | Shared | — |
| Toggle whole file | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Expand diff context | Shared | — |
| Preview file | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Safe text, image, PDF or sandboxed report | Shared | — |
| Open file | Thread header or Files | Changes | FilesPanel / Workspace | Open current version | Shared | — |
| Download file | Thread header or Files | Changes | FilesPanel / Workspace | Correct bytes and name | Shared | — |
| Remove listing | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Disk file remains | Shared | — |
| Open PR from chat | Thread header or Files | Thread header or Files | FilesPanel / Workspace | Configured provider link | Shared | — |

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
| Refresh feeds | Inbox | Inbox | InboxList | Progress and failure | Shared | — |
| Show done | Inbox | Inbox | InboxList | Include handled requests | Shared | — |
| Hide done | Inbox | Inbox | InboxList | Return to open only | Shared | — |
| Regroup | Inbox | Inbox | InboxList | Recover from grouping failure | Shared | — |
| Open new lessons | Inbox | Inbox | InboxList | Digest links to review | Shared | — |
| Inspect request | Inbox | Inbox | InboxList | People, summary and source messages | Shared | — |
| Open original message | Inbox | Inbox | InboxList | Provider deep link | Shared | — |
| Inspect attachment | Inbox | Inbox | InboxList | Preview request image | Shared | — |
| Inspect discussions | Inbox | Inbox | InboxList | Held messages and reason | Shared | — |
| Promote message | Inbox | Inbox | InboxList | Create request | Shared | — |
| Start session | Inbox | Inbox | InboxList | Unsent linked draft with images | Shared | — |
| Choose Prepare | Inbox | Inbox | InboxList | Inspect investigation instructions | Shared | — |
| Choose Act | Inbox | Inbox | InboxList | Inspect branch instructions | Shared | — |
| Open linked thread | Inbox | Inbox | InboxList | Restore draft on empty thread | Shared | — |
| Hand to automation | Inbox | Inbox | InboxList | Enabled automation only | Shared | — |
| Mark done | Inbox | Inbox | InboxList | Also check linked thread banner | Shared | — |
| Reopen request | Inbox | Inbox | InboxList | Also check linked thread banner | Shared | — |

## Terminal and BrowserOS

| Action | Web location | Mac location | Shared component | Test or check | Status | Platform exception or gap |
| --- | --- | --- | --- | --- | --- | --- |
| Toggle terminal | Terminal | Inspector | TerminalPanel | Ctrl+backtick | Shared | — |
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
| Edit automation | App menu → Automations | Workspace menu → Automations | AutomationsPanel | Restore name, folder and prompt | Exercised | — |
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
| Accept initial offer | App menu → Learnings | App menu → Learnings | LearnOffer | After a completed result and approved index | Shared | — |
| Decline initial offer | App menu → Learnings | App menu → Learnings | LearnOffer | Choice persists | Shared | — |
| Dismiss learning result | App menu → Learnings | App menu → Learnings | LearnOffer | Hide digest | Shared | — |
| Add lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Keep user authorship | Shared | — |
| Remember in chat | App menu → Learnings | Conversation | Service | Recognize explicit prefix | Shared | — |
| Select review tab | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Fresh count | Shared | — |
| Select active tab | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Exclude retired | Shared | — |
| Select retired tab | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Show inactive rules | Shared | — |
| Show evidence | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Reveal quotes | Shared | — |
| Keep lesson | App menu → Learnings | Workspace menu → Learnings | LearningsPanel | Clear new status | Exercised | — |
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
| Go back | Actions | Actions | ActionsPanel | No side effect | Exercised | — |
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
