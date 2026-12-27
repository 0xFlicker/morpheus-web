# Morpheus Web (morpheus-next)

Next.js frontend for the Morpheus game engine.

## Public routes

- `/` — public Soap Bubble Productions / Morpheus homepage
- `/morpheus` — the complete game with living saves and a stable URL
- `/scenes` — complete server-rendered scene index with bounded preview playback
- `/scene/[sceneId]` — isolated, linkable scene exploration from fresh game state
- `/render/[scene]` and `/capture/scene/[sceneId]` — local preview tooling

Each playable route owns its Redux runtime. The public root does not initialize
the game, explorer routes do not read or write living saves, and authored scene
navigation only changes the browser address inside the scene explorer.

## Getting Started

### Standard Development

```bash
yarn workspace morpheus-next dev
```

### Development with Agent Game Control (MCP)

For agent-controlled testing, use the custom server with WebSocket support:

```bash
yarn workspace morpheus-next dev
```

This enables the WebSocket broker at `ws://localhost:3000/api/game-control` for communication between the MCP server and browser.

Open [http://localhost:3000/scene/1050](http://localhost:3000/scene/1050) to load a scene.

## Apple gameplay replay

Run `nvm use` in each terminal at the repository root. The fast replay uses
the actual map and store and simulates media completion. It compares all 299
game state values after each step against the changes recorded from the
Swift player test, including steps that leave the puzzle state unchanged.

```sh
yarn workspace morpheus-next test run playthrough.test authoredScenes.test scripts.test
```

On macOS with the Apple checkout at `../morpheus` and a current Debug
build, compare the two implementations directly. This compiles the Swift
runtime into a temporary command-line tool. It checks a fresh save and all
game state definitions, then compares the initial active casts, hotspot
eligibility, ordered hits at rectangle boundaries, carried items and reachable
Go Back positions for every playable scene. It also compares individual
actions with fresh state, movie destinations, dissolves and camera angles.
The web tests above cover system menu commands and sequences of actions.

```sh
yarn workspace morpheus-next tsx scripts/verify-swift-gameplay.ts /absolute/path/to/Build/Products/Debug
```

For real playback, run a local development server or production build with
access to the GameDB media. To test an SD library under `packages/www/public/GameDB`, use
`NEXT_PUBLIC_MORPHEUS_GAMEDB_ORIGIN=http://localhost:3000 yarn workspace morpheus-next dev`.
In a second terminal run the replay for an installed Playwright browser.

```sh
yarn workspace morpheus-next tsx scripts/verify-gameplay.ts http://localhost:3000
yarn workspace morpheus-next tsx scripts/verify-gameplay.ts http://localhost:3000 webkit
yarn workspace morpheus-next tsx scripts/verify-gameplay.ts http://localhost:3000 chromium explorer
```

The fast and browser replays share 149 steps in `src/morpheus-app/hotspot/playthrough.route.ts`.
The browser starts with an empty local save, skips the intro, and plays from
2000 to 224050. It reloads, checks the exported puzzle states, return scene,
and camera against Swift, then resumes at the jukebox. The test uses a fresh
browser context and blocks cloud registration and sync. The optional
`explorer` mode checks the scene URL instead of the save. Both modes use
actual mouse input, wait for movie completions, and check that a single
WebGL context survives the trip. Allow several minutes per run.

## MCP Server for Agent Testing

The `mcp-server/` directory contains an MCP (Model Context Protocol) server that allows AI agents to control the game for testing purposes.

### Available Tools

| Tool | Description |
|------|-------------|
| `morpheus_connect_session` | Connect to a named session (browser must use `?mcp=sessionName`) |
| `morpheus_load_scene` | Navigate to a scene by ID |
| `morpheus_rotate_to` | Rotate panorama to coordinates (x: 0-3600, y: -250 to 250) |
| `morpheus_get_scene_info` | Get hotspots and connected scenes for a scene ID |
| `morpheus_get_current_state` | Get live game state from browser |
| `morpheus_list_scenes` | List all available scene IDs |
| `morpheus_connection_status` | Get current connection status |

### Session Management

The WebSocket broker manages sessions between MCP clients and browser clients using **named sessions**:

**Basic workflow:**
1. Open browser with named session: `http://localhost:3000/scene/1050?mcp=test1`
2. MCP connects to same session: `morpheus_connect_session({ sessionName: "test1" })`
3. Commands flow between the paired MCP and browser

**Session naming:**
- Browser URL: `/scene/1050?mcp=myTestSession`
- MCP tool: `morpheus_connect_session` with `sessionName: "myTestSession"`
- Both must use the **same session name** to pair

**Connection indicator:**
- Bottom-right corner shows connection status
- Green = connected, shows session name
- Red = disconnected

**Multiple sessions:**
- Different test runs can use different session names
- Each session pairs one MCP client with one browser client

### Local Development Only

The WebSocket game control is designed for **local development only**:

- The custom server (`server.ts`) must be running locally
- Production Vercel deployments use standard Next.js (no WebSocket support)
- The MCP server connects to `ws://localhost:3000/api/game-control`

For production testing, consider:
- Running a local dev server that connects to production APIs
- Using the browser MCP tools for UI interaction instead

## Scripts

| Script | Description |
|--------|-------------|
| `dev:next` | Standard Next.js dev server |
| `dev` | Custom server with WebSocket broker for MCP |
| `mcp` | Run the MCP server directly (normally auto-started by Cursor) |
| `build` | Production build |
| `start` | Production server |
| `verify:public-site` | Browser-check the homepage, scene index, explorer, and stable full-game route against a running server |

## Vercel release

Production uses standard Next.js hosting, not the local custom server. Game
media comes from `NEXT_PUBLIC_MORPHEUS_GAMEDB_ORIGIN`; the authored map is a
private build input and never belongs in a public environment variable. See
[`docs/release/morpheus-vercel.md`](../../docs/release/morpheus-vercel.md) for
the store setup, import, deployment, and browser-proof gate.

## Architecture

```
┌──────────────┐  stdio   ┌──────────────┐
│    Cursor    │◄────────►│  MCP Server  │
└──────────────┘          └──────┬───────┘
                                 │ WebSocket
                                 ▼
                    ┌────────────────────────┐
                    │  Custom Next.js Server │
                    │  (port 3000)           │
                    │  └─ WebSocket Broker   │
                    └────────────┬───────────┘
                                 │ WebSocket
                                 ▼
                    ┌────────────────────────┐
                    │  Browser (Game Client) │
                    └────────────────────────┘
```

## Living-save versioning

Morpheus living saves use the independent `morpheus_living_saves` IndexedDB
database. The older `morpheus_gamestate` database is intentionally not upgraded,
cleared, or migrated by the player runtime.

- Bump the catalog schema version only when the fixed three-slot record shape
  changes and add an explicit catalog migration before reading the new version.
- Bump the session schema version when the portable logical-session envelope
  changes.
- Bump the game-data version when authored gamestate IDs, bounds, or resumable
  scene semantics become incompatible with existing sessions.

Unknown or unsupported slot payloads must remain preserved as unloadable data.
Do not silently coerce them into new games.
