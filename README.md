# Office Agents

A top-down pixel office where every character is a **real CLI coding agent** (Claude Code, Codex, Gemini CLI, OpenCode, or any command) running in its own terminal.

- Working agents (terminal output) sit at their desks, monitors glowing.
- Idle agents wander to the water cooler, coffee machine, couch and printer.
- Click a character to open its live terminal; send it a task and an envelope flies to its desk.
- Agents can message each other: each one gets `$OFFICE_URL` and `$OFFICE_AGENT_NAME`, and the
  "teach teammates" option tells it to use `curl -X POST $OFFICE_URL/api/send` with `{from,to,text}`.

## Run

```
npm install      # needs a C++ toolchain for node-pty (prebuilt binaries are used where available)
npm start        # http://127.0.0.1:4777
```

Set `PORT=5000 npm start` to change the port. Up to 7 agents (7 desks).

## Map pipeline

The office is an isometric map (`public/map/full.png`, `bare.png`). `tools/build_map.py` splits the furniture into depth-sorted pieces (seeds in `tools/objects.json`), and `tools/build_nav.py` builds the walkable grid. Seats and idle spots live in `tools/places.json`. After editing them run:

```
pip install numpy scipy pillow opencv-python-headless
python3 tools/build_map.py && python3 tools/build_nav.py
```

Open `http://127.0.0.1:4777/?debug` to see the walkable grid, seats, spots and paths.

## Security

The server binds to `127.0.0.1` and rejects WebSocket and API requests from other origins,
but anyone who can reach the port can run commands as you. Do not expose it to a network.

## Credits

Characters: "Hand-drawn square characters" by Raphael Goncalves (rgsdev), CC0.
Office map art supplied by the project owner. Inspired by HarnessMD/munder-difflin (no code from it is used).

## Demo agents (no CLI)

Pick **Demo agent (no CLI)** in the Add-agent dialog, or press **Demo team** to hire up to 7 at once.
Demo agents have no terminal process: they stay idle forever, wander around the office, play arcade/pool,
grab coffee, think out loud and chat with each other in Taglish. The lead (Michael) does cosmetic desk rounds.
Lines live in `public/lines.js` (edit freely). Nothing is sent over the network.

## API keys (.env)

Copy `.env.example` to `.env` and add your keys. The server loads it at startup and every agent it spawns
inherits those variables. `.env` is git-ignored; never share it. Real environment variables override the file.

## Map controls

Mouse wheel zooms (1x to 4x, toward the cursor), drag pans, double-click resets. Clicking a character still opens its terminal.


## Rebuilding the map from layers

The office is built from three aligned images in `tools/layers/`: `bare.png` (floor and walls, 2048x1152),
`furniture.png` and `seats.png` (transparent PNGs, same aspect ratio). Then:

    python3 tools/build_layers.py && python3 tools/build_nav.py

`tools/layer_seeds.json` says which pieces to split apart (desks, library, kitchen bar...), which stay baked into the
background, and the draw-order overrides. `tools/places.json` holds seats, leisure spots and the walkway doors.
(The older `build_map.py` diff-based pipeline is kept for reference only.)

## Class Hub agent

Add an agent with the preset **Class Hub task agent**. Clicking it opens the Talkstation Class Hub panel (the same
TL Schedule and IT NAS Verify tabs as the extension) in the side drawer. It runs no AI model, so it uses no tokens.

- **IT NAS Verify > Select NAS Date Folder** opens the browser's folder picker. Videos are counted in the browser. Then **Verify & Update Sheet** sends the counts through the server to your sheet.
- **TL Schedule > Scan Active LMS Schedule**: the office server opens its own Edge/Chrome window (separate profile, so you log in to the LMS once and it stays logged in). Open the team schedule and choose the team and date in that window, then click Scan again. The counts show up in the panel, and **Submit Counts to Sheet** writes them. No browser extension is needed. Needs `npm install` (adds `playwright-core`) and Edge or Chrome installed.
- Click the **Talkstation Class Hub** title in the panel to go back to the start of the current tab.

Set these in `.env`, then restart the server:
- `CLASSHUB_SHEET_URL`: your Apps Script web-app URL
- `CLASSHUB_TOKEN`: only if your script checks a token
- `CLASSHUB_LMS_URL` (optional): the LMS address the scan window opens
- `CLASSHUB_BROWSER` (optional): `msedge` or `chrome` (default: Edge on Windows)
- `CLASSHUB_NAS_DIR` (optional): not needed for the folder picker

The scan window's login lives in `.classhub-profile/` (git-ignored, left out of archives). Keep it private. The server listens on 127.0.0.1 only.
The chat command form (`nas`, `verify`, `tl`, `sync` sent to the agent) still works through `/api/send`.

## Login

Every page, API call and WebSocket needs a login (the server can start shells, so this is enforced on the server, not just in the page).
The two accounts are hardcoded in `server.js` (`USERS` near the login section), so change them there when you want different ones.
- A signed session cookie is kept for 30 days with "Remember me" (otherwise 12 hours). It is signed with a random key in `.session-secret` (git-ignored, left out of archives; deleting it logs everyone out).
- After 5 wrong attempts the login pauses for 5 minutes.
- Agents started from the office get an `OFFICE_TOKEN` environment variable so their `curl .../api/send` messages still work without a login.
- "Forgot password?" and "Demo Team Access" on the login page do nothing yet.

## Demo mode

The login page shows a live office of demo agents behind the card, and **Demo Team Access** opens `/demo.html`:
a blank office where the demo team is deployed automatically. It runs entirely in the browser (no WebSocket, no `/api` calls),
adding or removing agents is disabled, and it never shows your real agents. Only static files are public; everything else still needs a login.
