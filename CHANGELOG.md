# Changelog

All notable changes to Logbook Waypoint will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Next Release

### Changed
- The Waypoint toolbar is now a dock at the bottom center of the page, always in the same place while Waypoint is open. It no longer drags; collapse it to Thelu or press ⌥H to get it out of the way. Panels and tooltips open upward from it, and the Variant dock and multi-target tray sit above it.
- The Agent and Journal switch shows icons instead of words, with the names in tooltips and for screen readers.

### Added
- **Copy a screenshot from Agent mode.** A camera button in the toolbar copies the visible page with its annotation pins as an image, as Journal mode already did. ⌥S does the same in both modes.
- **Record a clip.** The camcorder button or ⌥R records the current tab for up to 60 seconds, for motion a screenshot cannot show. Waypoint hides itself while recording; finish with ⌥R or Chrome's sharing bar, then preview and download the video. Clips stay on your device and are not attached to Annotations.
- The Waypoint skill suggests `grabit` for turning a screen recording into stills when an agent cannot watch video.
- Option (Alt) shortcuts work while the page has focus and you are not typing: ⌥A starts or stops pinning, ⌥J switches Agent and Journal, ⌥Q opens the Queue or Journals, ⌥C copies all, ⌥T sends to T3, and ⌥H hides or shows Waypoint. Toolbar tooltips show each shortcut, and **Settings → Keyboard** lists them. Your recorded hotkey still works as an extra pin key.

## [0.3.2] - 2026-12-16

### Changed
- **Send to T3** now sends the annotations themselves instead of a read request: each comment with its element, selector, viewport, source hint and element edits, plus up to eight Target screenshots as images. The agent can start working from the message without running the CLI first. Open **Message** in the picker to review or edit the text before sending. The thread list shows only open threads; settled ones are left out.

### Added
- **Notes on text.** Select a passage while the toolbar is showing and choose **Annotate** to leave a note on it. The passage stays highlighted with a pin, survives edits elsewhere on the page, and reopens for editing from its pin. Notes are marked done automatically once sent to T3, so the agent only answers them; turn on **Track as task** to keep one Pending for an agent.

## [0.3.1] - 2026-12-02

### Added
- **Send to T3** asks a T3 Code thread to read every pending annotation in the project, like typing “check my Waypoint” in the chat. Connect once with `waypoint t3 login --url <MCP URL>` and turn on **Settings → Send to T3 Code** for the toolbar button. Each send asks which thread to use, preselecting your last open thread for that project or the page's T3 project; settled threads are listed last. Waypoint queues a short message after any running turn, and the agent reads the work through the `waypoint` skill as usual.
- Agents can read and work on Annotations made on HTML files opened from disk. `waypoint read` and the `--url` scopes accept `file://` URLs: a file for one Page, or a directory ending in `/*`. Exact-ID reads include local file Annotations too.
- The Waypoint popup explains how to turn on **Allow access to file URLs** when Chrome is blocking a local file, instead of offering a reload that cannot help.

### Fixed
- **Sync now** works on local HTML files.

### Changed
- The curl installer and GitHub-channel `waypoint update` now install the Waypoint skill from the GitHub repository instead of the copy inside the release archive, matching npm updates. Skill fixes no longer need a new CLI release.

## [0.3.0] - 2026-10-28

### Removed
- Waypoint no longer ships an MCP server or Watch. Agents now use the `waypoint` CLI (`waypoint read`, `claim`, `resolve`, and the rest), guided by the bundled `waypoint` skill, so no tool definitions load into agent context when nobody is annotating. `waypoint watch`, `--events`, and `--cursor` are gone: ask your agent to read Waypoint after you annotate, and it detects a cancelled Variant Set by re-reading. Agents without skill support or a shell can use the extension's copy and paste flow.

### Changed
- Run the installer again (`curl -fsSL https://waypoint.logbookfordevs.com/install.sh | bash`) to update the CLI and skill and remove the old `logbook-waypoint` MCP registration from global agent configurations; set `WAYPOINT_SKIP_MCP_CLEANUP=1` to opt out. For npm installs, run `waypoint update` and then `waypoint cleanup-mcp`. Remove project-level MCP entries yourself, and update the skill if you installed it separately.
- Replace MCP tool calls with CLI commands. See the [Agent CLI guide](docs/CLI_GUIDE.md) for the mapping.
- The installer and `waypoint update` now require Node.js 22.23.4+, 24.22.1+, or 26.12.1+, the releases that fix the October 2026 Node.js security advisories. Older Node versions stop with a message naming the versions to install.
- The annotate shortcut now opens a hidden Waypoint toolbar and starts pin mode in one press; when the toolbar is already open, it toggles pin mode. New installs default to ⌃⇧. (Ctrl+Shift+. on Windows and Linux), and ⌃⇧W (Alt+Shift+W) shows or hides Waypoint. Existing installs keep their current bindings; change them at `chrome://extensions/shortcuts`.
- Waypoint now opens in Agent mode on local development hosts and private network addresses, and in Journal mode on other sites. Each of those two groups remembers your last mode choice, so Agent mode remains one click away for reviewers annotating staging or production. A previously saved global mode is not carried over.
- Variants open in a compact dock at the bottom edge of the page instead of a popover beside the element. Every candidate is one click or number key away, the agent's one-line rationale shows above the dock, Keep names the Variant it will keep, and discard, cancel, and hide live in a ⋯ menu.
- The Waypoint skill now guides agents to build divergent, named Variants in the project's own styling system (Tailwind, CSS Modules, styled-components, or plain CSS), using candidate CSS only to switch between them, and to review the kept Variant as production code before resolving.
- Journal notes open without waiting for Agent source detection or screenshot capture.
- Journal selection resumes after saving a new note, so consecutive notes can be pinned without reactivating the pen.

### Fixed
- Dark mode accent text, borders, focus rings, and indicators are readable again, including the Queue's "other routes" link. A dedicated foreground accent replaces the fill color those elements were using.
- Dark mode accent buttons, active tabs, and other accent fills now stand apart from the surface instead of blending into it.
- The Journal visibility button shows a closed eye while the journal is hidden, instead of the same open eye in both states.

## [0.2.0] - 2026-09-30

### Added
- Added local Journal mode to the extension toolbar, with named journals, taped text notes, hand-drawn highlights and arrows, and reattachment for missing targets, kept separate from the agent Queue.
- Data & Storage separates Agent and Journal maintenance, including confirmed deletion of all journals and notes without removing Agent data.
- Journal mode can copy the visible page with its notes and drawings as a screenshot, with a short shutter sound after a successful copy.

### Changed
- Extension menus use more consistent typography, and hovering an element then pressing Enter starts an Agent annotation or Journal note.
- The GitHub installer includes the Waypoint skill by default, preferring AFK and falling back to npx with the universal global target. It remembers `--skip-skill` for updates, accepts `--yes` to re-enable installation, and keeps CLI installation successful if the skill step fails.
- npm-based `waypoint update` now refreshes the global Waypoint skill after updating the CLI and prints a retry command if the skill step fails; installation guidance recommends the curl installer for the bundled CLI and skill.
- `waypoint watch <url>` now shows current Pending and Claimed IDs by default, with detailed changes available through `--events`; agents can read a selected ID for its full Survey context.
- `read_annotations` now requires an Annotation ID or URL scope.

### Removed
- Removed the `watch_annotations` MCP tool. Run `waypoint watch <url>` to watch annotations.

## [0.1.5] - 2026-09-16

### Added
- Added a guided practice exercise in Core Workflow and expanded the website documentation with setup verification, lifecycle decisions, and recovery steps.
- GitHub release installations now recommend Waypoint's agent workflow skill and can open the Skills CLI for user-selected agent harnesses.
- Added `waypoint watch <url>` as a foreground Queue consumer, with complete NDJSON envelopes, bounded one-result mode, explicit cursor resumption, and reconnect handling.

### Changed
- Scoped Queue reads now explicitly support optimistic empty project URLs, while MCP descriptions stay concise and the installed skill carries detailed workflow guidance.
- Variant cancellation now publishes an explicit `variant_cancelled` Watch change so agents do not mistake a user decision for lost work.
- The Waypoint skill now treats watching as a standing responsibility, uses background CLI output only when the agent harness can surface it, and falls back to cursor-based checks at workflow boundaries.

### Fixed
- Extension settings now close with Escape even when focus is outside the panel.
- Data & Storage can delete Annotations with unfinished Variants after an explicit confirmation that includes discarding those Variants.
- Documentation headings and reading widths are more comfortable, and section links and code blocks wrap on narrow screens.
- Resolution Records now identify themselves as Impeccable Design Action artifacts, report invalid usage before inspecting evidence, and accept application routes and repository-relative source paths.

## [0.1.4] - 2026-09-08

### Changed
- Variant Sets now accept only browser-presentable `pending_changes` or scoped CSS, keeping the Waypoint picker as the authoritative comparison control while agents remain free to build temporary structural alternatives.
- Agents can atomically replace every candidate in an unresolved Variant Set without cancelling the comparison or losing its original presentation.

### Fixed
- Queue actions remain legible in Night Watch, including manual synchronization and opening an Annotation.
- Unresolved Variant Sets remain accessible from the Queue when a redesigned Target can no longer be located on the page.
- Queue synchronization now accepts server-side Variant cancellation instead of repeatedly pushing stale cached Variant state back to the server.

## [0.1.3] - 2026-09-07

### Added
- Added `waypoint update` for npm global and GitHub installer installations, with installation-channel detection and preserved install locations.

### Changed
- Redesigned the Variant picker with a draggable panel, compact wheel navigation, a View all list, and clearer comparison and confirmation controls.
- Live annotation watching now begins with an explicit URL scope and retains that scope in continuation cursors, while scoped operations treat `localhost` and `127.0.0.1` as aliases.
- Clarified agent guidance for cleaning up temporary Variant code when a Variant Set is cancelled.

### Fixed
- Kept the Variant picker within the viewport, corrected clipped selection and hover styling, and added Escape navigation and dismissal.
- Prevented periodic Queue refreshes from alternating between original and preview text or making annotation pins disappear.

## [0.1.2] - 2026-09-07

### Added
- A responsive Waypoint marketing and documentation website with interactive workflow examples, complete product guides, Day Chart and Night Watch appearances, and honest pre-release status.

### Changed
- Redesigned the extension settings as an accessible route logbook and refined toolbar behavior, themed settings artwork, and responsive layout.

### Fixed
- Preserved copy previews when annotated pages rerender through their application framework.
- Kept the settings panel within the available viewport on constrained screens.
- Queue discovery no longer recommends production URLs that scoped MCP reads cannot accept.

### Security
- Hardened dependency updates, continuous integration, and tagged publishing with pinned automation, production audits, secret scanning, and workflow security checks.

## [0.1.1] - 2026-08-28

### Added
- Waypoint-branded extension, local server, CLI, storage, annotation IDs, and MCP configuration
- Dual CLI distribution through npm and checksummed GitHub release archives from one tagged release
- Annotation lifecycle with pending, claimed, resolved, and discarded states
- Durable Watch delivery for agents, including restart recovery and revision-safe cursors
- Named annotation variants with active selection, cancellation, finalization, and scaffold cleanup
- React source identity for annotated elements through a bounded read-only probe
- Design Actions for freeform or guided Impeccable workflows, with resolution records and optional Variant Intent
- Element screenshots, image attachments, and refined floating-toolbar controls
- Optional JSON import/export, project context, bulk cleanup, keyboard inspection, and annotation appearance settings
- A responsive Waypoint marketing and documentation website with interactive workflow examples, complete product guides, Day Chart and Night Watch appearances, and honest pre-release status
- Batched MCP inspection for selected Annotations and complete diagnostic Target context
- Multi-Target Annotations for one shared feedback request across two to eight ordered Targets on the same page
- Queue sync status with manual retry for local changes awaiting the server
- A global Data & Storage manager with project summaries, maintenance guidance, and confirmed project-wide or all-data deletion
- Workflow-first MCP documentation with concrete calls, compact Survey guidance, diagnostic Inspect guidance, and a complete 19-tool reference
- A basic-to-advanced user guide for annotation, Queue, copy/export, MCP, Design Actions, settings, and local-data behavior
- Precise Target correction during inspection with arrow keys and optional compact Smaller and Larger pointer controls

### Changed
- Made `waypoint start` run in the background by default, with `--foreground` for terminal-attached sessions
- Rebuilt the product from the final MIT-licensed foundation under the Logbook Waypoint identity
- Reworked the extension around the Atlantic Chartroom Driftwood palette, with Day Chart and Night Watch appearances and product-role colors for actions, navigation, signals, and pins
- Reorganized Element edits below the annotation brief with an adaptive expanding rail, saved-change markers, and compact optional Variant and Design Action controls
- Hardened the local server to loopback-only access with strict host, origin, request-size, and identifier validation
- Made annotation routes preserve full paths, queries, and hashes
- Improved selector portability, target re-anchoring, keyboard navigation, design rollback, and queues larger than 50 annotations
- Made unscoped MCP Queue reads discovery-only so agents must select a project before annotation bodies are returned
- Made Watch deliver the same compact Survey context as scoped Queue reads while preserving revision-safe reactive delivery
- Made Queue follow-ups survive server outages by retaining unsynced saves, deletions, and Design or Variant Intent removals until synchronization recovers
- Replaced remote update promotion with local extension/server compatibility guidance
- Added HTTP and JSON MCP connection guidance for coding agents
- Replaced the inherited contribution template with Waypoint-specific setup, validation, contract, pull request, and release guidance
- Grouped annotation-experience preferences in an expanded-by-default disclosure, widened the settings surface, and let users hide pointer Target controls without disabling keyboard correction

### Fixed
- Prevented deleted annotations from returning during synchronization
- Made the connected extension automatically pull server lifecycle changes, while manual recovery reconciles them before reporting the Queue as up to date
- Removed resolved and discarded pins from the active page canvas while retaining their Queue history
- Refreshed the open Queue immediately after successful manual synchronization, without requiring it to be reopened
- Updated canvas pins and toolbar counts immediately after permanently deleting an annotation from the Queue
- Stopped annotation targeting when opening the Queue so background hover and Escape behavior no longer overlap Queue management
- Matched annotations by Page across query and hash changes while showing pins only when their captured Targets resolve in the current View State
- Preserved annotation lifecycle, Variant, screenshot, and attachment data across sync and restart boundaries
- Kept unresolved Variant Sets protected from ordinary mutation or deletion
- Restored target selection and badge placement across shadow DOM, repeated elements, and rerendered pages
- Made hiding Design Actions affect authoring UI without invalidating existing requests
- Kept manual Queue synchronization retryable while the server is unavailable and limited offline counts to locally proven unsynced changes
- Made commentless text edits retain their pin, use a meaningful Queue label, and restore their original text when deleted
- Made Site access settings show whether the current page is already enabled instead of always offering an unnecessary permission action

### Removed
- Public page-world annotation automation and mutation APIs
- Promotional update badges, banners, embedded release notes, and remote server update checks
- LAN and WSL server binding

## [1.0.0] - 2025-08-04

### Added
- Initial release of Vibe Annotations Chrome extension (MIT foundation)
- Visual annotation system for localhost development
- MCP integration for AI coding agents
- Light/dark theme support with system preference detection
- Persistent inspection mode for multiple annotations
- Pin-based annotation system with numbered badges
- Route-scoped annotation management
- Chrome Storage API integration
- Real-time synchronization with external server
- File protocol support for local HTML files
- Iconify integration with 200k+ icons
- Zero layout shift editing experience

### Fixed
- Server race conditions causing ENOENT errors
- Badge numbering inconsistencies
- Variable scope issues in error handling
- Redundant sync operations

### Security
- Localhost-only operation for development focus
- Minimal permissions model
- No external network requests from extension
