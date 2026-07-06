# Main page — how it works

Built and live as of 2026-07-05 (`src/renderer/`). Design source: `Agentic OS.html` + `main page.png` in this folder.

## Layout (top to bottom)

**Title bar** — draggable, native macOS traffic lights (hiddenInset), centered "Agentic OS — Home".

**News ticker** — dark bar, orange LIVE badge with pulsing dot. Merges three feeds every 15 min, each tagged:
- `UPDATE` → Claude Code releases (github releases.atom)
- `NEW` → Anthropic newsroom headlines (anthropic.com/news)
- `NOTE` → status.anthropic.com (incidents show first with ⚠)
Click any headline to open it in the browser. Each source fails independently — offline just means a stale ticker.

**Tabs** — Main is live; RAG / JAKE / Tasks / Skills / Visibility / Settings show a "coming soon" overlay (wireframes for each live in `wireframe/pages/`). Right side: green `connected` dot, turns red on session errors.

**Left rail**
- *Crab card* — pixel crab drawn on canvas from character grids (no images, `crab.js`). Idles with claw wiggles + blinks, bounces while Claude writes, wears holiday costumes by date (flag ~Jul 4, pumpkin Oct, Santa Dec, hearts ~Feb 14, party hat New Year).
- *TOKENS* — cumulative input+output tokens this app run, with progress bar.
- *CONTEXT* — donut ring: (input + cache tokens) ÷ the active model's real context window, reported live by the CLI (Fable = 1M).
- *MODEL* — click to cycle Auto → Opus → Sonnet → Haiku. Changing model starts a fresh session.

**Center**
- *Transcript* — header shows agent state (idle/running) + current work dir. Your prompts render as orange bubbles, Claude's replies stream in live with a blinking caret, tool calls appear as small mono chips (BASH, READ…), subagent spawns as orange chips.
- *Prompt bar* — Enter sends, Shift+Enter newline, Esc cancels a running turn. **Drop a folder onto the bar to make it the work dir.**
- *SUBAGENTS* — master toggle (off = the CLI is launched with `--disallowedTools Task Agent`). The three cards light up with a mini crab + the task label while a subagent runs, and dim when its result comes back.

## Engine

`src/main/claude.js` spawns the `claude` CLI headless per turn:
`claude -p <prompt> --output-format stream-json --verbose --include-partial-messages --permission-mode acceptEdits [--model <alias>] [--resume <session_id>]`
Uses the Claude Code subscription login — no API key. Follow-up prompts resume the same session (conversation memory persists). Changing model or work dir resets the session.

**Desktop panel (right)** — folder cards for the current directory (starts at ~/Desktop). Single-click a card = set it as the agent's work dir (blue border + `• LIVE` badge, status card below updates). Double-click = browse into it; `↰ up` goes back. The grid live-refreshes when folders change on disk.
