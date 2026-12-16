# Changelog - Logbook Waypoint Server

All notable changes to the `@logbookfordevs/waypoint` package will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Next Release

## [0.3.2] - 2026-12-16

### Changed
- The T3 send now composes the message from the project's Pending Annotations (comment, element, selector, viewport, source hint and element edits) and uploads up to eight Target screenshots to T3 as image attachments. `POST /api/t3/draft` returns the message for review, and `POST /api/t3/nudge` accepts an edited `message` with the drafted `annotationIds`. Both stay extension-only. A repeated request with the same retry key reuses the first attempt, and uploads are discarded when the send fails.
- Notes (`note: true`, anchored by a Target `text_quote`) are listed in the T3 message with their quoted passage and no ID, and are resolved by Waypoint once T3 accepts the message. `waypoint read` summaries include `note` and each Target's `quote`.

## [0.3.1] - 2026-12-02

### Added
- `waypoint read` and the `--url` scope option accept local `file://` URLs, so agents can work on Annotations made on HTML files opened from disk: use one file for a Page, or a directory ending in `/*` for every file under it. Exact-ID reads include local file Annotations, and surveys group them by folder.
- `waypoint t3 login --url <MCP URL>`, `waypoint t3 status`, and `waypoint t3 logout` connect Waypoint to T3 Code so the extension's Send to T3 button can queue a read request into a T3 thread. Logout revokes the sign-in in T3 (`--local-only` skips that), and signing in again revokes the previous sign-in.

### Changed
- The package depends on `@modelcontextprotocol/client` to talk to T3 Code. Waypoint still exposes no MCP server of its own.

## [0.3.0] - 2026-10-28

### Removed
- The MCP server and its tools are retired. Agents now use the `waypoint` CLI, guided by the bundled `waypoint` skill, so no tool definitions load into agent context when nobody is annotating.
- `waypoint watch`, `--events`, `--cursor`, the Watch HTTP route, and the Watch journal are removed. Ask the agent to read Waypoint (`waypoint read <url>`); it detects Variant cancellation by re-reading an Annotation that returns to Pending without `variant_request`.
- The `@modelcontextprotocol/sdk` dependency is removed with the MCP server.

### Added
- `waypoint read`, `inspect`, `claim`, `release`, `resolve`, `discard`, `dismiss-notice`, `delete`, `delete-project`, `export`, `screenshot`, `attachment`, `variants`, and `cleanup-mcp` commands for agents; each prints one JSON payload.
- `waypoint variants request` and `replace` accept an optional per-candidate `summary` (up to 200 characters) that the extension shows beside the Variant and Survey returns.

### Changed
- Run the installer again, or run `waypoint cleanup-mcp` for npm installs, to remove the old `logbook-waypoint` MCP registration from global agent configurations. The installer skips this with `WAYPOINT_SKIP_MCP_CLEANUP=1`.
- Update the `waypoint` skill (the installer and `waypoint update` do this). `get_project_context` has no CLI equivalent.
- `engines` now requires Node.js 22.23.4+, 24.22.1+, or 26.12.1+, the releases that fix the October 2026 Node.js security advisories, including the Brotli decoder out-of-bounds write (CVE-2026-111497).
- `waypoint variants request` now asks agents to build structural Variants in source with the project's styling system and to use candidate CSS to select between them.

### Fixed
- The local server rejects compressed request bodies (`Content-Encoding: br`, `gzip`, or `deflate`) with HTTP 415 instead of decompressing them, so request handling no longer reaches Node's Brotli decoder.
- Updated `body-parser` to 2.4.0 and `qs` to 6.17.0 for their published denial-of-service fixes.
- `curl -fsSL https://waypoint.logbookfordevs.com/install.sh | bash` now completes after installing the skill, writing the installation metadata that `waypoint update` requires. Previously the Skills CLI consumed the piped script, so `waypoint update` reported "Cannot identify this installation"; re-run the installer once to repair an affected install.

## [0.2.1] - 2026-10-16

### Changed
- `get_annotation_screenshot` now returns `screenshot.path`, a local image file, instead of inline base64 by default. Set `include_data: true` to receive the previous `data_url` as well.

## [0.2.0] - 2026-09-30

### Changed
- The GitHub installer includes the Waypoint skill without prompting, using AFK when available or npx otherwise. Updates retain the `--skip-skill` preference; `--yes` re-enables installation. Skill failures leave the CLI installed and show a retry command.
- npm-based `waypoint update` now runs the Skills CLI to refresh the global Waypoint skill after the package update. If that step fails, the CLI remains updated and prints a retry command.
- `waypoint watch <url>` now emits lightweight current Pending and Claimed snapshots; use `--events` for detailed changes and `read_annotations` with an ID for Survey context.
- `read_annotations` now requires an Annotation ID or URL scope.

### Removed
- Removed `watch_annotations` from MCP. Existing MCP callers should run `waypoint watch <url>` through the CLI.

## [0.1.5] - 2026-09-16

### Added
- GitHub release installations now offer the model-invoked Waypoint workflow skill through the Skills CLI's agent selection.
- Added a foreground `waypoint watch <url>` consumer with human-readable output, complete NDJSON MCP envelopes, `--once`, explicit cursor resumption, bounded reconnect backoff, backpressure, and clean signal handling.

### Changed
- MCP tool descriptions are concise by default; the Waypoint skill carries project inference, Survey-before-Inspect, claim-before-edit, lifecycle, and Variant cancellation guidance.
- Explicit loopback scopes are documented and tested as successful empty Queue reads before a project has stored its first Annotation.
- Whole-set cancellation publishes `change_type: "variant_cancelled"` through Watch.
- Watch guidance now separates durable server capture, event consumption, and host-controlled agent attention; it does not renew Claims during human Variant review.

### Fixed
- Resolution Records now expose their Design Action-only MCP contract, report ordinary-Annotation misuse with a direct recovery step, and accept application routes and repository-relative source paths as portable evidence.

## [0.1.4] - 2026-09-08

### Changed
- Variant requests now reject metadata-only implementations and require browser-presentable `pending_changes` or scoped CSS, while clarifying that coding agents reconcile temporary source Scaffold after Keep or Cancel.
- Added atomic replacement for unresolved Variant Sets; cancellation now clearly ends comparison, and requesting another set without newly authored intent reports a direct error.

## [0.1.3] - 2026-09-07

### Added
- Added `waypoint update` for npm global and GitHub installer installations, preserving the installation location and channel. GitHub updates download the installer over HTTPS before running it. Older GitHub installs need one rerun of their original installer to enable detection; restart the server or reconnect the MCP agent after updating.

### Changed
- Clarified that live annotation watching uses repeated cursor-based Watch calls and does not require a scheduled automation.
- Watch now requires a URL scope on the first call and retains it in continuation cursors, avoiding unrelated project activity. Start a new scoped Watch to replace older cursors.
- Scoped annotation operations treat `localhost` and `127.0.0.1` as aliases while preserving protocol, port, and path boundaries.
- Clarified agent guidance to clean up temporary Variant code when the user cancels a set.

## [0.1.2] - 2026-09-07

### Fixed
- `waypoint restart` starts the background server instead of failing with an unknown `node` command.
- MCP project discovery includes only usable loopback scopes and never returns Annotation bodies when no supported projects remain.

## [0.1.1] - 2026-08-28

### Added
- Waypoint annotation lifecycle, Watch, Variant, Design Action, Work Notice, and Resolution Record contracts
- MCP tools for durable annotation watching, screenshot retrieval, lifecycle updates, Variant delivery, and finalization
- Batched `inspect_annotations` diagnostics for selected Annotation IDs
- HTTP, JSON, and legacy SSE connection guidance for MCP clients
- Version information in the health endpoint and package-derived CLI version output
- Dual CLI distribution through npm and checksummed GitHub release archives from one tagged release

### Changed
- Made `waypoint start` run in the background by default, with `--foreground` for terminal-attached sessions
- Renamed the package and commands for Logbook Waypoint while retaining loopback port compatibility
- Hardened host, origin, payload, attachment, annotation ID, and persistence validation
- Made Watch recovery durable across server restarts and annotation recreation
- Made `read_annotations` return compact project-scoped summaries, with project discovery before cross-project annotation bodies and one normalized Target shape
- Made Watch deliver the same compact Survey context as scoped Queue reads while preserving revision and deduplication metadata
- Made MCP Page URL filters include every query or hash View State on that pathname, while complete Captured URLs remain exact
- Replaced remote update checks with local extension compatibility guidance
- Clarified repository-based setup before publication, corrected streamable HTTP client guidance, and linked the complete MCP workflow and tool reference

### Fixed
- Preserved lifecycle, Variant, screenshot, attachment, and Design Action state during full synchronization
- Prevented unresolved Variant Sets from being mutated or deleted through ordinary annotation operations
- Prevented deleted annotations from being resurrected by stale extension state

### Removed
- Automatic remote release checks and promotional console notices
- LAN and WSL binding support

## [0.1.3] - 2025-08-05

### Added
- File locking mechanism to prevent save race conditions
- Data comparison in sync endpoint to skip redundant saves
- Enhanced logging for file operations

### Fixed
- ENOENT errors during concurrent annotation saves
- Variable scope bug in fallback write mechanism
- CLI version now reads from package.json instead of hardcoded value

### Changed
- Improved error handling with proper fallback mechanisms
- Better concurrent operation handling

## [0.1.2] - 2025-08-04

### Added
- SSE transport implementation for Claude Code integration
- Bidirectional synchronization with smart conflict resolution
- Session management for transport connections
- Enhanced startup logging with annotation counts

### Fixed
- SSE transport timeout issues with Claude Code
- Annotation persistence across server restarts

## [0.1.0] - 2025-08-03

### Added
- Initial release of vibe-annotations-server (MIT foundation)
- HTTP API for Chrome extension communication
- MCP tool implementations (read_annotations, delete_annotation, get_project_context)
- SSE endpoint for AI coding agent integration
- CLI with start/stop/restart/status commands
- Atomic file operations for data persistence
- Multi-project detection and warnings
- Graceful shutdown handling

### Security
- Local-only operation (127.0.0.1)
- No external dependencies for core functionality
