# Nene & Muka (`muka-pet`)

> **Beta (`0.9.0-beta.1`):** This project is in active beta. Expect rough edges, layout quirks across unusual monitor/DPI setups, and occasional bugs. Windows 10/11 is the primary supported platform (UI Automation window tracking uses PowerShell/Win32).

An Antigravity companion plugin and transparent desktop shimeji overlay featuring **Nene**, a late-night coder, and **Muka**, her articulated desk centipede. Both react in real time to Antigravity lifecycle hooks — thinking, reading, editing, running commands, spawning subagents, hitting errors, and waiting for command approvals.

---

## Previews

| Side Pane (Activity) | Side Pane (Session Diary) |
| :---: | :---: |
| ![Side pane activity view](docs/previews/pane-coding.png) | ![Side pane ruled notebook diary](docs/previews/pane-diary.png) |

| In-Window Overlay & Live Diff Card | Outside Dock Widget |
| :---: | :---: |
| ![In-window overlay with paper speech bubble and live diff card](docs/previews/bubble-coding.png) | ![Outside dock widget](docs/previews/dock-coding.png) |

| Context Menu — Care & Snacks | Context Menu — Settings & Stream |
| :---: | :---: |
| ![Context menu care tab](docs/previews/menu-care.png) | ![Context menu settings tab](docs/previews/menu-settings.png) |

---

## What It Does

Three synchronized surfaces driven by one local append-only event bus (`events.jsonl`):

- **In-window overlay (`overlay/`):** Follows the Antigravity window, climbs edges and interior panels via Windows UI Automation (with manual layout calibration fallback), locks in near the active editor or terminal, and displays live syntax-highlighted diff/command cards beside an ivory paper speech bubble.
- **Outside dock (`overlay/dock-window.mjs`):** Slides into the bottom-right corner of whichever monitor your cursor is on when Antigravity is unfocused or minimized. Click to refocus Antigravity.
- **Side-pane MCP App (`ui/`):** Opens inside Antigravity's side pane or sidebar (`open_pet`) with pixel tick vitals (`mood`, `energy`, `exp`), hand-drawn snack shelf, pose previews, and four notebook tabs: **activity**, **changes**, **this turn**, and **diary**.

### Core Features

- **2D SVG & 3D Toon renderers:** Switch live between the crisp 2D vector puppet and a cel-shaded Three.js 3D rig (falls back automatically to 2D if WebGL is unavailable).
- **Subagent Baby Mukas:** Spawning subagents hatches mini Mukas (up to 6 on-screen plus a `+N` counter) carrying the agent's role pill; they scurry off-screen, show up as state-dot icons in the dock, and return with a scroll when finished.
- **Approval alarm:** When Antigravity waits for command approval, Nene runs to bottom center at 1.15x scale and knocks on the glass with a WebAudio double knock while the dock pulses amber and sends a desktop notification if unfocused.
- **Animalese voice:** Local WebAudio chirps on new bubbles and reactions (default volume `0.25`, capped at 80 chars). Toggleable in settings.
- **Git reflog awareness:** Watches `.git/logs/HEAD` (including git worktrees) and remote reflogs for short reactions to commits, amends, checkouts, merges, resets, and pushes.
- **Test scoreboard:** Parses test summaries from `node:test`, `jest`, `vitest`, `pytest`, `cargo test`, and `go test`. Muka holds up a `✓ P  ✗ F` scoreboard for 6s; Nene gets flustered on failures.
- **Night owl & break nudges:** Between `01:00` and `04:59` local time Nene wears a shoulder blanket. After 90 continuous minutes of activity she offers a break nudge (`ok, stretching` or `later` to snooze 30m).
- **Wardrobe unlocks:** Leveling up unlocks 6 cosmetics in both 2D and 3D renderers (`scarf` lv 2, `cat ears` lv 3, `beanie` lv 5, `muka bowtie` lv 7, `star pin` lv 10, `winter coat` lv 12).
- **Turn timeline:** Double-click Nene to open a step-by-step panel for the current turn; click a step to inspect its card and replay its pose for 3s.
- **Session diary:** Folds daily workspace activity into local markdown entries (`YYYY-MM-DD.md`) at local midnight.
- **OBS stream window:** Opens a 480x300 taskbar-free window titled `Nene & Muka Stream` with `clear`, `green` (`#00FF00`), or `dark` (`#11131B`) backgrounds. Stream-safe mode is always enforced (titles only — never code lines, diffs, prompts, or command output).
- **Zero-step autostart:** Launching Antigravity boots the plugin's MCP server, which starts the overlay automatically (with a `SessionStart` / first-turn hook fallback). Dismissing Nene keeps her closed until Antigravity restarts; closing Antigravity exits the overlay after ~20s.

---

## Requirements

- **OS:** Windows 10 or 11 (overlay window tracking, UIA inspection, and Win32 focus helpers target Windows; core server/tests run on any OS with Node).
- **Node.js:** v22+ (tested on Node 24; native TypeScript type-stripping is used for tests).
- **Antigravity:** Local plugin support (`%USERPROFILE%\.gemini\config\plugins\`).

---

## Installation

1. Clone the repository and install dependencies:
   ```powershell
   git clone https://github.com/stargirl99/nene.git
   cd nene
   npm install
   ```

2. Build the bundles and install the plugin into Antigravity:
   ```powershell
   npm run build
   npm run install-plugin
   ```
   `npm run install-plugin` copies the plugin bundle into `%USERPROFILE%\.gemini\config\plugins\muka-pet\` and writes `launcher.json` pointing to this repo's local Electron binary for autostart.

3. Restart Antigravity (or reload plugins / the `muka-pet_companion` MCP server).
   - The overlay starts automatically with Antigravity.
   - To open the side pane inside Antigravity, ask the agent to open Nene & Muka (`open_pet`) or select it from the sidebar.

> **Note:** If you move or rename the cloned repository folder, re-run `npm run install-plugin` so `launcher.json` updates its path to `node_modules\electron`.

### Manual Launch (Optional)

You can also run the overlay or standalone floating window directly during development:

```powershell
npm run shimeji      # launch the Electron transparent overlay manually
npm run float        # launch the standalone side-pane view in a browser app window
npm run float:mini   # compact floating window
```

---

## Controls & Hotkeys

| Input | Action |
| :--- | :--- |
| `Ctrl+Alt+N` | Hide or show Nene & Muka (overlay + dock) |
| `Ctrl+Alt+M` | Summon Nene to your cursor (or show the dock if cursor is outside Antigravity) |
| Click Nene / Muka | Pet Nene or tickle Muka |
| Drag & release Nene | Pick up and fling across the window |
| Double-click Nene | Open the current turn timeline panel |
| Right-click Nene / Muka | Open the 3-tab notebook menu (`care · closet · settings`) |
| Menu keys | `←`/`→` switch tabs · `↑`/`↓`/`Home`/`End` navigate · `Enter`/`Space` activate · `Esc` close |

### Focus Mode

Toggle **focus mode** from the right-click menu (`settings`) or the moon button on the dock. Focus mode mutes voice audio, break nudges, desktop notifications, diff cards, and thought bubbles. The approval alarm stays visual-only (Nene still taps the glass and the dock pulses amber).

### Layout Calibration

If Windows UI Automation cannot detect your Antigravity panes, open `settings` -> **calibrate** and drag boxes over the chat input, side pane, terminal, and editor tabs. The calibration is saved locally and automatically used as a fallback.

### OBS Stream Setup

1. Open `settings` in the right-click menu and switch **stream** from `off` to `clear`, `green`, or `dark`.
2. In OBS, add a **Window Capture** source targeting `Nene & Muka Stream`.
3. If using `green`, add a **Chroma Key** filter (Key Color Type: Green) on the OBS source.

---

## Local Data & Privacy

All state stays strictly on your machine — there is no telemetry, cloud sync, or external network requests (all fonts are embedded offline at build time). Secret-like tokens (`API_KEY`, `Bearer`, `sk-*`, `ghp_*`, `AKIA*`, connection strings, etc.) are automatically masked by `server/redact.mjs` before appearing in diff cards, logs, or transcripts.

Runtime files are stored in:
```text
%USERPROFILE%\.gemini\antigravity\plugin_data\muka-pet\
  events.jsonl          # local hook & care event bus
  overlay-prefs.json    # renderer, focus mode, voice, outfit, calibration, stream, autostart prefs
  pet-state.json        # cached derived state
  diary\today.json      # current local day counters
  diary\YYYY-MM-DD.md   # archived daily diary notes
```

---

## Development & Tests

```powershell
npm test             # run unit, reducer, physics, 3D, contrast, and UI lint tests
npm run build        # bundle dist/app.html, dist/overlay.html, dist/dock.html, dist/server.mjs
npm run install-plugin
```

---

## Known Beta Limitations

- **Windows-only overlay tracking:** Window following, UIA pane detection, and dock focus helpers require Windows PowerShell/Win32.
- **UIA selector drift:** Antigravity UI updates may shift accessibility labels; use **calibrate** as an immediate fallback.
- **Mixed-DPI monitors:** Edge cases around per-monitor DPI scaling during drag/dock transitions are still being hardened.
- **Restarting the MCP server mid-session** can reset the session boot timestamp if Nene was previously dismissed.

---

## Credits & Fonts

UI typography is bundled offline under the SIL Open Font License 1.1 via `@fontsource/*`:
- **Instrument Serif**
- **IBM Plex Sans** & **IBM Plex Mono**
- **Departure Mono**
