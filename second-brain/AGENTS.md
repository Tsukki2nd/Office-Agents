# Office Agents — Shared AI Rules

Every AI model or CLI agent (`claude`, `codex`, `gemini`, `opencode`) working in `office-agents` shares this memory folder.

## Session Start (Mandatory)
1. Read `second-brain/state.md` in full before proposing changes, editing code, or running commands.
2. Check `Gotchas` and `Decisions` so previous choices are not undone.

## Project Focus
- Stay strictly scoped to `office-agents`.
- Prioritize deterministic local tool/script execution with clear task states and handoffs over AI-only prompt loops.

## Session End (Mandatory)
Before finishing your response or ending a session, update `second-brain/state.md`:
- Check off completed items in `Tasks` and update `Current state`.
- Record any new technical choices in `Decisions` and pitfalls in `Gotchas`.
- Update `Next up` with the single immediate next action.
- Prepend a dated entry (`YYYY-MM-DD`) to `Progress log`.