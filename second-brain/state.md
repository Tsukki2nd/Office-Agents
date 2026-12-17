# State: Office Agents

Last updated: 2026-12-11

## What this is
A pixel-art isometric office (`127.0.0.1:4777`) where characters represent agents and local task runners, supporting real CLI agents (Claude Code, Codex, Gemini CLI, OpenCode, plain shell, or custom commands), demo agents, and deterministic local tool execution.

Run: `npm install`, then `npm start`, then open `http://127.0.0.1:4777` (`?debug` shows the walk grid, seats, spots, and paths).

## Goal
Connect custom tools and scripts to Office Agents so agents can perform concrete, deterministic local tasks—with clear task state, outputs, and teammate handoffs—while keeping AI optional rather than required for every task.

## Map of the code
| Path | Contents |
|---|---|
| `server.js` | HTTP + WebSocket server, agent PTYs, working/idle detection, `/api/send` messaging, presets |
| `public/app.js` | Map rendering, A* pathfinding, agent behavior, chats, `xterm.js` terminal panel, add-agent dialog |
| `public/lines.js` | Scripted Taglish thoughts and banter (no AI calls) |
| `public/index.html`, `public/style.css` | UI layout and styling |
| `public/map/` | Map images, depth-sorted furniture pieces, nav grid, seats/spots |
| `tools/build_layers.py`, `tools/build_nav.py` | Active map pipeline (inputs: `tools/layers/`, `tools/layer_seeds.json`, `tools/places.json`) |
| `tools/build_map.py` | Old diff-based map pipeline, kept for reference only |
| `workspace/` | Default working folder for spawned agents (git-ignored) |

## Tasks
- [ ] Clean up local env/repo gotchas (`env` vs `.env`, nested `office-agents/office-agents/` folder, README pipeline notes) and verify live `npm start` + WebSocket/PTY flow.
- [ ] Define callable tool/script tasks (command, `cwd`, args, env) so agents can execute deterministic custom tools without relying on AI prompts.
- [ ] Track real task execution and outcomes (`queued`, `running`, `succeeded`, `failed`, `needs_attention`) and outputs beyond raw terminal byte activity.
- [ ] Connect tool completion/failure to teammate `/api/send` handoffs and office UI states/visuals.

## Current state
- Built: spawning agents across 7 desks, live `xterm.js` terminals, agent-to-agent messages (`/api/send`), idle wandering and Taglish chats, demo team, name-label toggle, zoom and pan.
- Real tasks / custom tools: not connected yet.
- Checked on 2026-12-11: `server.js`, `public/app.js`, and `public/lines.js` pass `node --check`.

## Gotchas
- `server.js` loads keys from `.env`, but the current folder has a file named `env` (no dot), which is not read and not covered by `.gitignore`.
- `tools/build_layers.py` deletes and regenerates `public/map/pieces/`, so do not hand-edit those images.
- The server runs commands as your user account. Keep it bound to `127.0.0.1`.
- There is an empty nested `office-agents/` folder inside the project root.

## Next up
1. Rename `env` to `.env`, remove the empty nested `office-agents/` folder, and verify `npm install` + `npm start` live.
2. Pick the first custom tool/script to expose as a deterministic task in `server.js` and the UI.

## Decisions
- 2026-12-11: Focus strictly on `office-agents`, keep all project memory inside `office-agents\second-brain\` pointed to by root `handoff.md`, and prioritize deterministic tool execution over AI-only workflows.

## Progress log (newest first)
- 2026-12-11: Organized project memory into `office-agents\second-brain\` (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `state.md`) with root `handoff.md` as the single entry pointer.
- 2026-12-11: Added initial handoff and agent rule files. No code changes.