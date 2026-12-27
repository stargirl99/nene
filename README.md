# Nene & Muka (`muka-pet`)

> **Beta (`0.9.0-beta.1`):** Active beta targeting **Windows 10/11**, **macOS 13+**, and **Linux (X11 & Wayland)** for both **Antigravity IDE** and **Antigravity App**. Window tracking, accessibility pane scanning, and focus helpers use native OS drivers (PowerShell/Win32 on Windows, JXA + optional Swift `AXUIElement` on macOS, Python 3 `libX11` / Wayland compositor IPC + optional AT-SPI2 on Linux) with zero native npm addons.

An offline Antigravity companion plugin and transparent desktop shimeji overlay featuring **Nene**, a late-night coder, and **Muka**, her articulated desk centipede. Driven by Antigravity lifecycle hooks and local transcript/swarm watchers, both react in real time to thinking, reading, editing, running commands, `/swarm` workers, subagents, errors, and command approval prompts.

---

## Previews

| Side Pane — Activity, Context & Telemetry | Side Pane — Session Diary & Model Breakdown |
| :---: | :---: |
| ![Side pane activity view with context ribbon, model gauge, API value ledger, and swarm roster](docs/previews/pane-coding.png) | ![Side pane ruled notebook diary with per-model API value breakdown](docs/previews/pane-diary.png) |

| In-Window Overlay, Swarm Copies & Diff Card | 3D Three.js Cel-Shaded Rig & Layered Wardrobe |
| :---: | :---: |
| ![In-window 2D overlay with autonomous Baby Muka swarm workers, speech bubble, and syntax-highlighted diff card](docs/previews/bubble-coding.png) | ![3D cel-shaded Three.js Nene wearing layered beret, half-rim glasses, plaid flannel, matcha hoodie, and scarf beside desk vinyl, Muka, and Baby Mukas](docs/previews/stage-3d.png) |

| Outside Dock Widget & Swarm Chips | Floating Subagent Inspector Window |
| :---: | :---: |
| ![Outside dock widget with synced outfit, desk prop, context gauge, cost footer, and clickable swarm chips](docs/previews/dock-coding.png) | ![Floating Subagent Inspector window showing worker model, context left, cost, and chronological activity steps](docs/previews/agent-inspector.png) |

| Right-Click Menu — Care, Sprint & Respawn | Right-Click Menu — Closet & Outfit Presets | Right-Click Menu — Settings & Audio |
| :---: | :---: | :---: |
| ![Right-click menu care tab with telemetry strip, vitals, Pomodoro sprint presets, snacks, and copy respawn strip](docs/previews/menu-care.png) | ![Right-click menu closet tab with category tabs, 3-slot outfit presets, and visual swatch grid](docs/previews/menu-closet.png) | ![Right-click menu settings tab with inline volume slider, switch toggles, and stream controls](docs/previews/menu-settings.png) |

---

## Architecture & Surfaces

All surfaces read one local append-only event log (`events.jsonl`), share preferences through `overlay-prefs.json` (watched live via `server/event-watcher.mjs`), and resolve outfits and themes through `ui-shared/appearance.mjs`:

- **In-window overlay (`overlay/main.mjs`, `overlay/shimeji.ts`):** Transparent always-on-top Electron stage aligned to the active Antigravity IDE or App window. Climbs edges and interior panels via OS accessibility scanning (Windows UI Automation, macOS AXUIElement, or Linux AT-SPI2, with manual box calibration fallback), perches near the active editor or terminal, and renders speech bubbles and live syntax-highlighted diff/command cards (with one-click copy).
- **Outside dock (`overlay/dock-window.mjs`, `overlay/dock.ts`):** Slides into the bottom-right corner of whichever monitor the cursor occupies while Antigravity is unfocused or minimized (toggleable from the Dock `×` button, System Tray, Side Pane, or Settings). Displays Nene in her synced outfit with her miniature desk prop, context `%` + daily cost footer, writing word-count pill on prose files, and clickable swarm worker chips.
- **Side-pane MCP App (`ui/`, `server/index.mjs`):** Opens inside Antigravity's side pane or sidebar (`open_pet`) with the project context ribbon (project, git branch, and live writing word counts), model context gauge + turns-left burn estimate, API value ledger, collapsible swarm roster with inline worker inspection, vitals (`mood`, `energy`, `exp`), snack shelf, pinned micro-notes, pose previews, and five notebook tabs: **activity**, **changes**, **commands**, **this turn**, and **diary** (with inline filtering on activity and commands feeds).
- **Floating Subagent Inspector (`overlay/agent-window.mjs`, `overlay/agent.ts`):** Native-frame `440x520` window opened by clicking any Baby Muka copy on the overlay or dock. Streams redacted tool calls, reasoning summaries, swarm board posts, context left, and token/cost totals for that specific worker with step-kind filter pills (`all | tool | thought | board | error`), smart scroll lock (`↑ N new`), and per-step copy (0 background polling when closed).
- **OBS stream window (`overlay/stream-window.mjs`):** Taskbar-free `480x300` capture window titled `Nene & Muka Stream` with `clear`, `green` (`#00FF00`), or `dark` (`#11131B`) backdrops and enforced stream-safe scrubbing (generic `copy` badges and generic action titles only).
- **System tray & outfit-aware desktop toasts (`overlay/toast-identity.mjs`, `overlay/toasts.mjs`):** Dynamically rasterizes Nene's current outfit and mood into the tray icon and toast thumbnail (`nene-toast-<hash>.png`), with tray quick toggles for outside dock, avatar size (`0.75x | 1x | 1.25x`), **Auto-Update**, and manual **Load Update**.

---

## Features

### Antigravity IDE & App Tracking + Window Transfer

- **Cross-platform window tracking:** `overlay/window-tracker.mjs` dispatches to OS-specific drivers (`overlay/window-tracker.ps1` on Windows, `overlay/platform/macos-window-helper.js` via JXA on macOS, `overlay/platform/linux-x11-tracker.py` on Linux X11, and `overlay/platform/linux-wayland-tracker.mjs` on Hyprland/Sway/generic Wayland). Each driver classifies `Antigravity IDE` (`ide`) and `Antigravity` (`app`) cleanly while ignoring unrelated helper processes and Nene's own windows. Simultaneous IDE and App conversations in separate workspaces are tracked as independent root sessions in `server/reducer.mjs` instead of colliding or being misclassified as subagents.
- **Accessibility pane scanning with calibration fallback:** `overlay/uia-tracker.mjs` routes to `overlay/uia-tracker.ps1` on Windows (`EnumChildWindows` + UI Automation), optional `overlay/platform/macos-ax-helper.swift` on macOS (`AXUIElement`), and optional `overlay/platform/linux-atspi-tracker.py` on Linux (AT-SPI2). `overlay/uia-classify.mjs` maps detected pane and approval-button roles for both IDE and App layouts, and manual box calibration (`settings` -> **calibrate**) works as an immediate fallback on every OS.
- **Two-phase window transfer:** When both Antigravity App and IDE (or multiple Antigravity windows) are open and focus switches between them, Nene leaps off the facing edge (~180ms depart) and lands on the target window's floor (~380ms arrive) with Muka and active Baby Mukas following in staggered hops—no Dock flicker. Honors `prefers-reduced-motion` cleanly.
- **Focus helpers:** `Ctrl+Alt+F` (`Cmd+Opt+F` on macOS) focuses the active Antigravity window; `onlyInAntigravity` controls whether Nene stays visible outside Antigravity; `server/open-file.mjs` opens clickable file targets in the matching `app` or `ide` binary.

### Zero-AI Content Awareness

- **Deterministic workspace fingerprinting (`server/project-context.mjs`):** Inspects bounded 4 KiB slices of manifests (`plugin.json`, `package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, `pubspec.yaml`, etc.), top-level directory structure, README/synopsis summaries, and `.git/HEAD` (including worktrees) to classify 14 workspace archetypes (`plugin`, `desktop-app`, `web-app`, `mobile-app`, `backend-api`, `cli-tool`, `library-sdk`, `game`, `ml-ai`, `research-data`, `novel-fiction`, `docs-notes`, `infra-devops`, `code`). Cached for 15s and validated by mtime (<0.01ms on warm hits, zero LLM calls).
- **Active file, intent & writing telemetry:** Classifies 11 file roles (`test`, `style`, `shader-3d`, `prose-chapter`, `docs`, `ui-view`, `server-api`, `data-schema`, `script-build`, `config`, `code`), 9 intents (`debugging`, `building`, `optimizing`, `refactoring`, `testing`, `polishing`, `writing`, `investigating`, `documenting`), and target symbol names directly from diff hunks and prompts. For prose and documentation files (`.md`, `.mdx`, `.txt`, `.fountain`, `.tex`, `.rst`), tracks `activeFileWords` (mtime-cached bounded read) plus `wordsWrittenToday` and `wordsNetToday` directly from edit/write diffs with zero full-repo scans.
- **Adaptive desk props & speech:** Feeds the Side Pane project context ribbon (including git branch and writing word counts), adapts speech/diary tone (e.g., novel chapters vs. shaders vs. tests), and swaps Nene's desk props (`coffee-code`, `notebook-pen`, `research-books`, `terminal`, `clipboard`).

### Autonomous `/swarm` & Subagent Baby Mukas

- **Live disk discovery (`server/swarm-watcher.mjs`):** Discovers both `/swarm` workers (from `.system_generated/swarm/members.json`, `board.jsonl`, and `plan.json`, plus incremental tail reads of each worker's `transcript.jsonl`) and standalone subagents (from `.system_generated/subagents/*.json` and parent transcript reports) across both Antigravity IDE and App brain roots.
- **Autonomous desk behavior:** Baby Mukas anchor to the window desk floor (`overlay/actor/babies.ts`) and run independent desk micro-behaviors (patrol, pause, inspect, scurry, nod) with live per-worker state and role pills. Dragging, flinging, or climbing Nene never pulls Baby Mukas along; they only step aside if grounded stationary Nene stands directly on top of them.
- **Auto-leave, inspect, dismiss & respawn:** Completed workers and subagents automatically transition to `returning`, hand off their scroll to Nene, and depart cleanly after a 9s grace window (re-hatching automatically if re-assigned to a new phase). Left-click any Baby Muka (sprite, pill, or Dock chip) to open the **Floating Subagent Inspector Window** (or click a Side Pane roster row for the inline drawer backed by MCP tool `app_get_agent_detail`). Right-click any copy to inspect or dismiss it, and recall dismissed or departed copies anytime from the `respawn` strip in Nene's `care` tab or Dock.
- **Accurate completion alerts:** Distinguishes intermediate coordinator pauses (`fullyIdle: false` / `TERMINAL_CUSTOM_HOOK`), individual worker completions (`"<label> finished · N still working"`), and waiting-on-team states (`"waiting on N copies"`) from true all-done completion so subagent stops never trigger premature celebration or false `"Nene finished"` toasts.

### Model Context Left & API Equivalent Value

- **Context window & burn-rate tracking (`server/usage-metrics.mjs`):** Reads exact `input_tokens`, `cache_read_tokens`, `output_tokens`, `model`, and compaction `CHECKPOINT` entries incrementally in `O(delta)` from `transcript.jsonl` (falling back to character-based estimation when token fields are absent). Computes deterministic context burn rate (`avgStepContextDelta`), estimated turns left before compaction (`turnsLeftEst`), and `cacheHitPct`, surfacing them across the Side Pane, Dock, right-click menu header, and Subagent Inspector.
- **Daily, 7-day weekly, all-time & per-project USD ledger:** Computes API-equivalent USD cost using published pricing tables for Gemini 4 (`Neon`, `Carbon`, `Argon`, `Hydrogen`, `Helium` at `1,048,576` context), Gemini 3.8 / 3 / 2.5, Claude (`Opus`, `Sonnet`, `Haiku`), and OpenAI (`GPT-5`, `GPT-4.1`, `GPT-4o`, `o3`, `o4-mini`). Aggregates parent and swarm worker transcripts without double-counting (deduplicated by `(convId, step_index)`) and persists 35-day rolling buckets plus per-model and per-project breakdowns (`byProject`) in `usage-metrics.json` (viewable in the Side Pane Diary tab alongside per-project activity and `peakHour`).

### 2D SVG & 3D Three.js Renderers + 36-Item Wardrobe

- **Live 2D/3D switching & avatar scaling:** Switch at runtime between the crisp 2D SVG puppet (`overlay/render/svg-renderer.ts`) and the cel-shaded Three.js 3D rig (`overlay/render/three-renderer.ts`, with 3-point studio cel lighting, dirty scissor-rect WebGL rendering, and automatic 2D fallback if WebGL is unavailable). Resize Nene & Muka cleanly via `avatarScale` (`0.75x | 1x | 1.25x`) across 2D, 3D, hit-testing, and physics bounds.
- **Expressive duo animation:** Speech-synced mouth lip-sync across 2D and 3D renderers, displacement-locked wave-propagated Muka leg gait, smooth cursor gaze falloff with curious near-hover head tilt, and idle duo behaviors (`play-muka`, `late-stretch`, `shoulder-peek`, and `mug-nudge`).
- **36-item catalog across 8 slots + paper themes (`overlay/wardrobe.mjs`):** 18 level/purchasable cosmetics (`scarf`, `hair-ribbon`, `cat-ears`, `blush-bandaid`, `hoodie-sage`, `glasses-round`, `beanie`, `hoodie-cream`, `glasses-half`, `muka-bowtie`, `hoodie-matcha`, `hoodie-berry`, `hoodie-midnight`, `star-pin`, `flannel-plaid`, `beret`, `winter-coat`, `cardigan-knit`) and 18 star-shop items across `desk` props (`desk-cushion`, `desk-lamp`, `desk-fern`, `desk-cat`, `desk-vinyl` spinning turntable, `desk-kettle`), `muka` accessories (`muka-beanie`, `muka-scarf`, `muka-crown`), `mukaSkin` palettes (`matcha jade`, `midnight indigo`, `espresso`, `sakura`, `golden amber`), and 4 unlockable paper themes (`ivory`, `matcha`, `midnight`, `sakura`, alongside the default dark/light host theme).
- **Dedicated `face` & `outerwear` layering + presets:** `glasses-round`, `glasses-half`, and `blush-bandaid` occupy a dedicated `face` slot so eyewear and cheek accents layer cleanly with all headwear (`beret`, `beanie`, `cat-ears`, `star-pin`, `hair-ribbon`); `winter-coat`, `cardigan-knit`, and `flannel-plaid` occupy a dedicated `outerwear` slot layering cleanly over `hoodie` and alongside `scarf` in all 4 renderers. Save and recall up to 3 full outfit + paper-theme presets (`look 1`, `look 2`, `look 3`).
- **Bidirectional cross-surface sync:** Outfit, paper theme, avatar scale, outside dock toggle, focus mode, and sprint changes sync immediately across the Overlay, Dock, Side Pane, Stream window, Subagent Inspector, System Tray icon, and desktop toast thumbnails.

### Right-Click Notebook Menu, Focus Mode & Pomodoro Sprints

- **356px 3-tab notebook menu (`care · closet · settings`):** Displays a compact telemetry header (context `%`, `$today`, active/respawnable swarm pill), vitals, 2x2 care actions, Pomodoro sprint controls, 3x2 snack cards, a copy `respawn` strip, a unified 5-category closet (`head · wear · muka · desk · paper`) with palette swatch grids and presets, and grouped settings with an inline volume slider, switch toggles, `captions [dev | cozy]` (popping an instant 2.5s sample preview bubble), `size [0.75x | 1x | 1.25x]`, and outside dock toggle.
- **Focus mode:** Available from the menu, Dock, or Side Pane. Mutes voice/foley audio, break nudges, desktop notifications, diff cards, and thought bubbles across all surfaces while keeping visual-only command approval alarms active.
- **Unified Pomodoro sprint controller (`overlay/sprint-controller.mjs`):** Shared 15m / 25m / 50m focus timer with pause/resume, optional 5m auto-break, daily completed sprint count, +40 star sprint rewards, and live countdown sync across Overlay, Dock, and Side Pane.
- **Toast focus-retention guard:** Platform window trackers and `overlay/presence.mjs` distinguish OS notification banners (Windows shell toasts, macOS Notification Center, Linux notification daemons) from real application switches so Nene's own toasts never cause the overlay to drop focus or jump to the Dock.

### Everyday Desk Details

- **Approval alarm:** When Antigravity waits for command approval (suppressed automatically in Agent-Driven auto-execution mode via `server/approval.mjs`), Nene steps to bottom center at 1.15x scale and taps the glass with a WebAudio double knock while the Dock pulses amber.
- **Local audio (`overlay/voice.ts`, `overlay/foley.ts`, `overlay/ambient.ts`):** WebAudio Animalese chirps, soft foley (footsteps, landing thump, knocks), and optional ambient audio—all volume-adjustable and muteable in settings.
- **Git reflog watcher:** Watches `.git/logs/HEAD` (including worktrees) and remote reflogs for short reactions to commits, amends, checkouts, merges, resets, and pushes.
- **Multi-runner test scoreboard (`server/test-summary.mjs`):** Parses test results from `node:test`, `jest`, `vitest`, `pytest`, `cargo test`, and `go test`; Muka holds up a `✓ P  ✗ F` scoreboard for 6s.
- **Night owl & break nudges:** Between `01:00` and `04:59` local time Nene wears a shoulder blanket; after 90 continuous active minutes she suggests a stretch break (`ok, stretching` for +15 stars or `later` to snooze 30m).
- **Turn timeline, work cards, session diary, micro-notes & stickers:** Double-click Nene to replay steps from the current turn (`server/turn.mjs`); copy diff, write, or command snippets directly from live work cards (`overlay/work-card.ts`); fold daily activity, per-project metrics, writing word counts, and peak hour into local markdown/JSON diary archives (`server/diary.mjs`); pin up to 3 micro-notes with +5 star check-off rewards (`server/notes.mjs`); unlock 12 milestone stickers (+25 stars each, `server/stickers.mjs`).
- **Zero-step autostart & optional auto-updater (`server/updater.mjs`, `overlay/relaunch.mjs`):** Launching Antigravity boots the MCP server (`dist/server.mjs`), which starts the overlay automatically (with a `SessionStart` / first-turn hook fallback). Dismissing Nene keeps her closed until Antigravity restarts; closing Antigravity exits the overlay cleanly after ~20s. When **auto-update** is on (default), Nene checks `origin` in the background (waiting until idle if a turn or focus sprint is active), fast-forwards clean checkouts, runs `npm install` only when dependencies change, rebuilds bundles, reinstalls the plugin, and restarts the overlay cleanly; toggle **auto-update** off anytime and use **load update** (in Settings, the Side Pane drawer, or the System Tray) to update on demand.

---

## Requirements & Installation

### Requirements

- **OS:** Windows 10/11, macOS 13+ (Apple Silicon or Intel), or Linux (X11 or Wayland).
- **Node.js:** v20+ (v22/v24 recommended; `npm test` runs cleanly on Node 20 via `scripts/run-tests.mjs` using the bundled Electron Node runtime for `.ts` imports). Zero native npm dependencies.
- **Antigravity:** Antigravity IDE and/or Antigravity App with local plugin support (`%USERPROFILE%\.gemini\config\plugins\` on Windows; `~/.gemini/config/plugins/` on macOS and Linux).

### Platform Support Matrix

| Capability | Windows 10/11 | macOS 13+ | Linux (X11) | Linux (Wayland: Hyprland / Sway) | Linux (Wayland: GNOME / KDE) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Window tracking & transfer | Native (`PowerShell`/Win32) | Native (`osascript` JXA) | Native (`python3` + `libX11`) | Native (`hyprctl` / `swaymsg`) | Pinned work-area / Dock fallback (`/proc`) |
| Focus shortcut (`Ctrl+Alt+F` / `Cmd+Opt+F`) | Yes | Yes | Yes (`_NET_ACTIVE_WINDOW`) | Yes (`hyprctl` / `swaymsg`) | Manual focus |
| Accessibility pane climbing & approval scan | Built-in (UIA) | Optional (`swiftc` + Accessibility) | Optional (`AT-SPI2`) | Optional (`AT-SPI2`) | Optional (`AT-SPI2`) |
| Manual box calibration fallback | Yes | Yes | Yes | Yes | Yes |
| Toast focus-retention guard | Shell toast filter | Notification Center | `dunst`/`mako`/`swaync`/`xfce4-notifyd` | Compositor managed | Compositor managed |
| Click-through + hover on bubbles/cards | Native (`forward: true`) | Native (`forward: true`) | Main-process hit-zone polling | Main-process hit-zone polling | Main-process hit-zone polling |
| Auto-updater & plugin installer | Yes | Yes | Yes | Yes | Yes |

### Install Plugin (All Platforms)

1. Clone the repository and install dependencies:
   ```bash
   git clone https://github.com/stargirl99/nene.git
   cd nene
   npm install
   ```

2. Build all five bundles (`dist/app.html`, `dist/overlay.html`, `dist/dock.html`, `dist/agent.html`, `dist/server.mjs`) and install the plugin:
   ```bash
   npm run build
   npm run install-plugin
   ```
   `npm run install-plugin` copies the runtime files, `overlay/platform/` helpers (marking POSIX scripts executable), and bundles into `%USERPROFILE%\.gemini\config\plugins\muka-pet\` (Windows) or `~/.gemini/config/plugins/muka-pet/` (macOS/Linux), and writes `launcher.json` pointing to this clone's local Electron binary (`Electron.app/Contents/MacOS/Electron` on macOS).

3. Restart Antigravity (or reload plugins / the `muka-pet_companion` MCP server).
   - The overlay starts automatically with Antigravity.
   - To open the Side Pane inside Antigravity, ask the agent to open Nene & Muka (`open_pet`) or open it from the sidebar.

> **Note:** If you move or rename the cloned folder, re-run `npm run install-plugin` so `launcher.json` updates its paths to `node_modules/electron` and the git repo root used by the auto-updater.

### macOS Integration & Setup

- **Out of the box:** Window tracking, Retina 1:1 DIP scaling, Spaces/full-screen overlay visibility, Notification Center focus retention, Menu Bar tray (`22pt`), hidden Dock icon, `Cmd+Opt+N/M/F` hotkeys, and `open` / Chromium floating window support work immediately via built-in `osascript` (JXA)—no Xcode tools or Screen Recording permission required.
- **Optional — Accessibility pane climbing & AX approval detection:**
  1. Ensure Xcode Command Line Tools are installed (`xcode-select --install`) so `swiftc` is available. (If absent, `xcode-select -p` fails silently without triggering a macOS install popup.)
  2. Grant **Accessibility** permission to **Electron** (and your terminal if launching via `npm run shimeji`) in **System Settings -> Privacy & Security -> Accessibility**.
  3. On next launch, `overlay/platform/macos-ax-runner.mjs` compiles `macos-ax-helper.swift` once and caches the binary under `~/.gemini/antigravity/plugin_data/muka-pet/bin/`.
  - Without Accessibility permission, window tracking stays active and `settings` -> **calibrate** gives you manual pane boxes immediately.
- **Editor binary discovery:** Clicking files checks `/Applications`, `~/Applications`, and `PATH` for `antigravity-ide`, `antigravity`, or `code`. Set `MUKA_EDITOR_BIN=/path/to/bin` if installed elsewhere.

### Linux Integration & Setup

- **Compositor & Tray:** Transparent overlays require a running compositor (enabled by default on GNOME, KDE, Hyprland, and Sway; on minimal X11 WMs such as i3/bspwm/openbox, run `picom` or similar). The system tray uses StatusNotifierItem / AppIndicator (`libayatana-appindicator3` or GNOME's AppIndicator extension; the overlay still runs cleanly if no tray daemon is present).
- **X11 (`XDG_SESSION_TYPE=x11`):**
  - Uses built-in `python3` + `ctypes` against `libX11.so.6` (zero `pip` packages needed) for EWMH window tracking, `_NET_ACTIVE_WINDOW` focus raising, and notification daemon detection (`dunst`, `mako`, `swaync`, `xfce4-notifyd`, `mate-notification-daemon`, `notification-daemon`).
  - Hovering thought bubbles, diff cards, sprint chips, and Baby Mukas works via main-process cursor hit-zone polling (compensating for Electron ignoring `{ forward: true }` on Linux).
  - Optional one-shot focus fallback tools: `wmctrl` or `xdotool`.
- **Wayland (`XDG_SESSION_TYPE=wayland`):**
  - **Hyprland** (`HYPRLAND_INSTANCE_SIGNATURE`): full window tracking, focus, and window-to-window transfer via `hyprctl`.
  - **Sway** (`SWAYSOCK`): full window tracking, focus, and window-to-window transfer via `swaymsg`.
  - **GNOME / KDE Wayland:** runs in pinned work-area / Outside Dock fallback mode (detects live Antigravity via `/proc` so the overlay stays running without global Wayland window coordinates). Use `settings` -> **calibrate** to mark pane edges.
- **Optional — AT-SPI2 pane climbing (X11 & Wayland):** Install Python GObject/AT-SPI bindings if not already present, and ensure desktop accessibility is enabled:
  ```bash
  # Debian / Ubuntu
  sudo apt install python3-gi gir1.2-atspi-2.0
  # Arch Linux
  sudo pacman -S python-gobject at-spi2-core
  # Fedora
  sudo dnf install python3-gobject at-spi2-core
  ```
  If AT-SPI2 is unavailable or disabled, the scanner exits cleanly with code `0` and falls back to manual **calibrate**.
- **Editor & Floating Window:** File opening checks `PATH`, `/opt/antigravity*`, `~/.local/bin/`, and `code` (override with `MUKA_EDITOR_BIN`). `npm run float` auto-detects Chrome, Chromium, Brave, or Edge and falls back to `xdg-open`.

### Manual Launch (Development)

```bash
npm run shimeji      # launch the Electron transparent overlay manually
npm run float        # launch the standalone side-pane view in a local HTTP app window
npm run float:mini   # compact standalone floating window
```

---

## Controls & Hotkeys

| Input | Action |
| :--- | :--- |
| `Ctrl+Alt+N` (`Cmd+Opt+N` on macOS) | Hide or show Nene & Muka (overlay + dock) |
| `Ctrl+Alt+M` (`Cmd+Opt+M` on macOS) | Summon Nene to the cursor (or show the dock if cursor is outside Antigravity) |
| `Ctrl+Alt+F` (`Cmd+Opt+F` on macOS) | Focus the active Antigravity IDE or App window |
| Click Nene / Muka | Pet Nene or tickle Muka |
| Drag & release Nene | Pick up and fling across the window (Baby Mukas remain independent on the floor) |
| Double-click Nene | Open the current turn timeline panel |
| Right-click Nene / Muka | Open the 3-tab notebook menu (`care · closet · settings`) |
| Left-click Baby Muka (sprite, pill, or Dock chip) | Open the Floating Subagent Inspector window (`Shift+click` on Dock chip expands inline roster) |
| Right-click Baby Muka (sprite, pill, or Dock chip) | Open the Baby Context Menu (`inspect activity`, `dismiss copy`, `dismiss all copies`) or dismiss from Dock |
| Click Side Pane swarm row | Expand or collapse the live inline worker activity drawer |
| Menu keyboard navigation | `←`/`→` switch tabs · `↑`/`↓`/`Home`/`End` move · `Enter`/`Space` activate · `Esc` close |

### Focus Mode

Toggle **focus mode** from the right-click menu (`settings`), the Dock moon button, or the Side Pane top bar. Focus mode mutes audio, break nudges, desktop toasts, diff cards, and thought bubbles while keeping visual-only command approval alarms active.

### Layout Calibration

If OS accessibility scanning (UI Automation, macOS AX, or AT-SPI2) cannot detect your Antigravity panes, open `settings` -> **calibrate** and drag boxes over the chat input, side pane, terminal, and editor tabs. Calibration rectangles are saved locally in `overlay-prefs.json` and used automatically as a fallback.

### OBS Stream Setup

1. Open `settings` in the right-click menu and switch **stream** from `off` to `clear`, `green`, or `dark`.
2. In OBS, add a **Window Capture** source targeting `Nene & Muka Stream`.
3. If using `green`, add a **Chroma Key** filter (Key Color Type: Green) on the source. Stream-safe scrubbing is always active in the stream window: babies display as generic `copy` badges, work cards show generic action labels only (`editing`, `writing`, `reading`, `running`), and filenames, diffs, commands, prompts, worker names, writing word counts, and per-project costs are never exposed.

---

## Local Data & Privacy

All session state stays strictly local—there is no telemetry or cloud sync (all UI fonts are embedded at build time; the only optional network call is checking/pulling updates from your configured git remote or GitHub when **auto-update** is enabled or you click **load update**). Secret-like patterns (`API_KEY`, `Bearer`, `Basic`, `sk-*`, `ghp_*`, `AKIA*`/`ASIA*`, Stripe/SendGrid tokens, Slack/Discord webhooks, private keys, HTTP and database connection URL credentials, etc.) and sensitive files (`.env*`, `.envrc`, `*.pem`, `*.key`, `service-account*.json`, `.htpasswd`, credentials) are masked or stripped by `server/redact.mjs` before hitting `events.jsonl`, diff cards, diary files, transcripts, or the Subagent Inspector.

Runtime data lives under `%USERPROFILE%\.gemini\antigravity\plugin_data\muka-pet\` on Windows or `~/.gemini/antigravity/plugin_data/muka-pet/` on macOS/Linux (or `PLUGIN_DATA` when set by the host):

```text
<dataDir>/
  events.jsonl            # append-only hook & care event bus (rotates to events.1.jsonl at 2 MiB)
  overlay-prefs.json      # renderer, focus mode, sprint, audio, outfit, presets, calibration, stream, auto-update prefs
  update-state.json       # cached updater check result, current commit, and restart handoff token
  pet-state.json          # incremental snapshot cache & byte cursor
  usage-metrics.json      # rolling 35-day daily, weekly, all-time, and per-model API value ledger
  nene-toast-<hash>.png   # rasterized outfit-aware toast & tray avatar cache
  bin/muka-mac-ax-*       # cached compiled Swift AX helper binary (macOS only, when swiftc is installed)
  session.json            # MCP server boot timestamp for per-session dismiss tracking
  overlay.pid             # active overlay process lock
  overlay.log             # overlay runtime log
  diary/today.json        # current local day counters
  diary/YYYY-MM-DD.json   # archived structured daily metrics
  diary/YYYY-MM-DD.md     # archived daily markdown diary notes
```

---

## Development & Tests

```bash
npm test                               # run the full test suite (reducer, swarm, context, usage, physics, 3D, UI lint)
npm run build                          # build dist/app.html, dist/overlay.html, dist/dock.html, dist/agent.html, dist/server.mjs
npm run install-plugin                 # copy plugin files and launcher.json into ~/.gemini/config/plugins/muka-pet/ (%USERPROFILE%\... on Windows)
node scripts/ui-screens.mjs            # render automated Electron QA screenshots of overlay, dock, side pane, and menus
npx electron scripts/render-poses.mjs  # render 2D SVG and 3D Three.js pose sheets for visual comparison
```

---

## Known Beta Limitations

- **GNOME & KDE Wayland:** Unprivileged Wayland clients cannot query arbitrary window geometry, so the overlay runs in pinned desktop/dock fallback mode instead of window-following (Hyprland and Sway support full tracking via compositor IPC).
- **macOS Accessibility permission:** Interior pane climbing and AX approval detection require an Accessibility grant (plus `swiftc` from Xcode Command Line Tools); without it, window tracking and manual **calibrate** still work.
- **Accessibility selector drift:** Antigravity UI updates can shift accessibility names or bounds; use **calibrate** as an immediate fallback.
- **Mixed-DPI monitors:** Unusual per-monitor scaling ratios during window drags or cross-monitor transfers may still show minor edge quirks.
- **MCP server restarts mid-session:** Restarting `muka-pet_companion` mid-session refreshes `session.json`, which clears a prior same-session Dismiss state.

---

## Credits & Fonts

UI typography is bundled offline under the SIL Open Font License 1.1 via `@fontsource/*`:
- **Instrument Serif**
- **IBM Plex Sans** & **IBM Plex Mono**
- **Departure Mono**
