# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Agentic OS — an Electron desktop app that is a control panel for Claude Code itself. The main page (live) sends prompts to real Claude Code sessions using the user's subscription login (no API key) and visualizes tokens/context/model, subagent activity, a news ticker, and a Desktop-folder work-dir picker. Distinct from the sibling project "Agentic Controller" (Tauri task board at `~/Desktop/Agentic Controller`).

## Commands

- `npm start` — run the app (Electron)
- `./node_modules/.bin/electron . --remote-debugging-port=9223` — run with CDP enabled for headless UI verification (see Verification below)
- No build step, no bundler, no tests yet — plain JS, CommonJS in `src/main/`, browser scripts in `src/renderer/`

## Architecture

Three layers, communicating only via IPC (contextIsolation on, no nodeIntegration):

- **`src/main/`** (Node/Electron main process)
  - `claude.js` — the engine. `ClaudeSession` spawns the `claude` CLI per turn:
    `claude -p <prompt> --output-format stream-json --verbose --include-partial-messages --permission-mode acceptEdits [--model alias] [--resume session_id]`.
    It parses line-delimited JSON and re-emits simplified events (`init`, `text`, `context`, `turn-usage`, `subagent-start`, `tool-use`, `tool-result`, `result`, `error`, `done`). Conversation continuity = `--resume` with the `session_id` from the `system/init` event. Changing model/cwd resets the session. Subagents-off = `--disallowedTools Task Agent`.
  - `news.js` — ticker feed: Anthropic newsroom scrape + `anthropics/claude-code/releases.atom` + `status.anthropic.com/api/v2/summary.json`; sources fail independently.
  - `folders.js` — directory listing + `fs.watch` for the folder grid.
- **`src/preload.js`** — the entire renderer API surface (`window.agentic.*`). Add new IPC here, not ad hoc.
  - `store.js` — JSON config persistence in userData (`agentic-config.json`); one-level deep merge on patch; `config:set` broadcasts `config:changed`.
  - `vault.js` — Obsidian vault graph (nodes = notes, edges = wikilinks + shared tags), note reader, term-frequency search. Vault path from config (`/Volumes/storage/vaults/jake`).
  - `tasks.js` — task board + scheduler (`agentic-tasks.json`): lanes scheduled/queued/running/done/failed; schedules now/at/recurring; one run at a time, 30s tick, spawns its own headless `claude -p`; macOS notifications on done/fail; crash recovery on boot.
  - `extensions.js` — scans real `~/.claude/skills`, `~/.claude/commands`, plugin-cache skills, `claude mcp list`. Toggle = physically move to `skills-disabled/`/`commands-disabled/` (affects terminal Claude Code too). Create writes real SKILL.md / command md.
  - `history.js` — JSONL usage/cost log (`agentic-history.jsonl`): turns, tool events, task runs; summary/sessions/events queries for Visibility.
  - `profile.js` — JAKE page: one-shot claude call over real context (CLAUDE.md/memories/profile doc) → JSON profile; saves write back to the vault (`Me/agentic-os-profile.md`).
- **`src/renderer/`** — no framework, no deps. `app.js` owns main-page state + the tab router + config application (accent/density/costume/tab label); `router.js` defines `window.registerPage(name, {init(el), show()})` and `window.bus` (channels: 'claude', 'tasks', 'config', 'page'); `crab.js` draws the pixel-crab mascot from character grids on canvas (instance palette, `.setAccent()`, `.setCostume()`).
- **`src/renderer/pages/<name>.{js,css}`** — one module per tab (rag, jake, tasks, skills, visibility, settings), registered via `registerPage`; `init(el)` runs once lazily on first tab open. CSS classes are page-prefixed (`rag-`, `jake-`, `tasks-`, `sk-`, `vis-`, `set-`). CSP forbids `style=`/`onclick=` attributes in innerHTML — dynamic styles go through `el.style.*`, handlers through addEventListener.

### stream-json facts (verified against the real CLI)

- `system/init` → `session_id`, `model`, `cwd`
- `stream_event` wraps raw API events; text arrives as `content_block_delta`/`text_delta`; every event carries `parent_tool_use_id` (null = main agent, set = inside a subagent)
- `result` → cumulative `usage`, `total_cost_usd`, and `modelUsage[model].contextWindow` (use this for context %, never hardcode — Fable reports 1M)
- Subagent spawns are `tool_use` blocks named `Task` or `Agent` (handle both names)
- Headless `-p` mode cannot answer permission prompts — that's why `--permission-mode acceptEdits` is passed

## Design source of truth

`wireframe/pages/<page>/` holds a mockup image + an instructions `.md` per page (main, RAG, JAKE: ME, Tasks, Skills, visabilty, settings). The main page's exact tokens come from `wireframe/pages/main/Agentic OS.html`: cream `#f4f2ec`, ink `#2b2723`, accent `#d9743a`, live-blue `#4f83b8`, folder-yellow `#f4bf4f`; fonts Hanken Grotesk (UI) + JetBrains Mono (data), bundled locally in `src/renderer/assets/fonts/` (strict CSP — no CDN anything). When building a new page, read its wireframe md first and reuse the tokens in `styles.css`.

## Verification (no test framework — drive the real app)

Launch with the debug port, then use the CDP helper pattern (Node ≥22 has global WebSocket): connect to `ws://127.0.0.1:9223`, `Runtime.evaluate` to click/type/read the DOM, `Page.captureScreenshot` to look at it. A ready-made driver exists in past session scratchpads (`cdp.js`: `eval` / `shot` / `prompt` subcommands) — recreate it if gone. Do NOT use osascript keystrokes: other Electron apps on this machine (Claude Desktop, the design tool) are also named "Electron" and can steal focus.

## Gotchas

- `.ticker__track` has huge intrinsic width — `.console`/containers need `min-width: 0` or the whole layout blows out horizontally.
- `requestAnimationFrame` throttles when the window is occluded; crab draws once in its constructor and `backgroundThrottling: false` is set — keep both.
- GUI apps launched from Finder don't get the shell PATH; `claude.js#findClaudeBinary()` probes `~/.local/bin`, `~/.claude/local`, Homebrew paths. Extend that list rather than assuming `claude` resolves.
- Long folder names: grid columns must be `minmax(0, 1fr)` and cards `min-width: 0`, or the third column silently overflows.
- Renderer CSP blocks inline styles/scripts and all external hosts — set styles via JS `style` properties and keep assets local.
