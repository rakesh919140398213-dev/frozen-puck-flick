<div align="center">

<!-- Hero Header -->
<h1>🏒❄️ FROZEN PUCK FLICK 3D ❄️🏒</h1>

<p><strong>8K-Grade 3D Ice Hockey Flick Arena · 55-Stage Campaign · Frozen Cup Tournament · Portal Trickshots · Community Level Editor · Built for YouTube Playables &amp; the Open Web</strong></p>

<p>
  <a href="https://rakesh919140398213-dev.github.io/frozen-puck-flick/">
    <img src="https://img.shields.io/badge/PLAY%20LIVE-GitHub%20Pages-0ea5e9?style=for-the-badge&logo=githubpages&logoColor=white" alt="Play Live on GitHub Pages" />
  </a>
  <a href="https://github.com/rakesh919140398213-dev/frozen-puck-flick">
    <img src="https://img.shields.io/badge/YouTube%20Playables-SDK%20v1-ff0033?style=for-the-badge&logo=youtube&logoColor=white" alt="YouTube Playables SDK v1" />
  </a>
  <img src="https://img.shields.io/badge/Three.js-0.186.1-049ef4?style=for-the-badge&logo=threedotjs&logoColor=white" alt="Three.js" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178c6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/CSP-Playables%20Ready-10b981?style=for-the-badge" alt="CSP Ready" />
  <img src="https://img.shields.io/badge/ZIP-1.04%20MiB-f59e0b?style=for-the-badge" alt="1.04 MiB Playables Zip" />
  <img src="https://img.shields.io/badge/Load%20Time-3.7s-22c55e?style=for-the-badge" alt="3.7s Load Time" />
</p>

<p>
  <a href="https://rakesh919140398213-dev.github.io/frozen-puck-flick/">
    <img src="assets/backgrounds/arena_surround.png" alt="Frozen Puck Flick 3D Arena" width="88%" />
  </a>
</p>

<p>
  <em>Drag back anywhere on the ice to aim, bank off steel mirrors and boards, warp through glowing ice portals, outsmart Boss Goalies, hoist the Frozen Cup under stadium fireworks, design shareable trickshot puzzles, and customize every glow in the live 3D Puck Lab.</em>
</p>

<p>
  <a href="#-highlights">Highlights</a> ·
  <a href="#-game-modes">Game Modes</a> ·
  <a href="#-55-level-campaign">Campaign</a> ·
  <a href="#-frozen-cup-tournament">Frozen Cup</a> ·
  <a href="#-puck-lab-customizer">Puck Lab</a> ·
  <a href="#-controls">Controls</a> ·
  <a href="#-youtube-playables-sdk-v1">Playables SDK</a> ·
  <a href="#-architecture">Architecture</a> ·
  <a href="#-local-development">Local Setup</a>
</p>

</div>

---

## ✨ Highlights

- **Ultra-Crisp 3D Broadcast Arena** — Built on **Three.js 0.186.1** with `ACESFilmicToneMapping`, HiDPI scaling, selective `EffectComposer` + `UnrealBloomPass` HDR neon glow (`ULTRA` / `HIGH` toggle), reflective equirectangular arena environment lighting, cloth-rippling goal nets, ice spray, shockwaves, confetti cannons, and stadium fireworks.
- **Tactile Slingshot Physics &amp; Slow-Mo Instant Replay** — Real-time raycast aim preview shows your bank trajectories before release. Winning bank shots, boss finishers, trickshots, and hat-tricks trigger multi-angle **0.35× Slow-Mo Instant Replays** with a quick skip button.
- **Dynamic Arena Audio Engine** — Layered Web Audio mixing buses with a dynamics compressor, speed-modulated ice-blade scraping, subtle crowd murmur, close-shot crowd gasps, escalating goal horns, hat-trick roars, firework bursts, and looping rink BGM — all synced to YouTube Playables mute and pause/resume events.
- **Community 3D Level Editor &amp; Share Codes** — Place pucks, goals, bumpers, steel/blocker walls, teleporter portal pairs, patrol movers, and slick ice patches straight onto the 3D rink. Save up to 24 custom puzzles locally/cloud and export/import `FPF1-` share codes.
- **Zero-CDN &amp; Strictly CSP-Clean** — Fonts (`ChakraPetch`, `VarelaRound`), `.glb` models, PBR textures, sprites, and `bgm_rink.mp3` are all served locally alongside a minified `esbuild` bundle (`dist/bundle.js`). The only external script tag is the official YouTube Playables SDK (`https://www.youtube.com/game_api/v1`).

---

## 🎮 Game Modes

| Mode | Focus | What Awaits |
| :--- | :--- | :--- |
| **🤖 VS AI** | Head-to-Head Match | Turn-based showdown against `Easy`, `Medium`, or `Hard` AI with shot planning and live aim telegraphs |
| **🏆 Frozen Cup** | 4-Round Tournament | Battle 4 escalating AI rivals to hoist the trophy amid confetti cannons &amp; stadium fireworks |
| **🌀 Trickshots** | Portal Puzzles | 9 handcrafted trickshot trials featuring wormhole portal pairs &amp; multi-bounce bank rules |
| **👥 2P Showdown** | Local Multiplayer | Pass-and-play Blue vs Red rink duel with hat-trick streaks &amp; goalie power-ups |
| **🧩 Campaign (1–55)** | Progressive Mastery | 55 stages across 5 tiers (165 collectible ★) featuring **Boss Goalies** on Levels 13 &amp; 55 |
| **⏱️ 60s Arcade** | High-Score Rush | Bank-shots-only time attack with **Splitter Puck** &amp; **2× Explosive Boost** power-ups (feeds YouTube `sendScore`) |
| **📅 Daily Challenge** | 24h Seeded Rink | Deterministic daily mutators (*Bank-Shot Only*, *Double Slick Ice*, *2x Bumper Bounce*, *One-Shot Par*, *Tiny Goal*) |
| **♾️ Endless Survival** | Escalating Waves | Clear waves with 3 lives and pick 1 of 3 upgrade cards each wave (*Slippery Ice*, *Giant Bumpers*, *Twin Pucks*, *Wide Net*, *Narrow Net*, *Turbo Flick*, *+1 Shot*) plus **Giant Pads** &amp; **Magnet Pull** |
| **🛠️ Level Editor** | Create &amp; Share | Interactive 3D rink builder with test play, local/cloud save slots &amp; `FPF1-` share codes |

---

## 🗺️ 55-Level Campaign

Progress through **5 competitive tiers** with `165` stars up for grabs and two multi-HP Boss Goalie encounters (`Level 13` &amp; `Level 55`):

| Levels | Tier | Name | Signature Challenge |
| :---: | :---: | :--- | :--- |
| `1–13` | `TIER I` | **Rookie Rink** | Fundamentals, Banks, Slicks &amp; Iron Curtain Boss (`Lvl 13`) |
| `14–25` | `TIER II` | **Pro Circuit** | Tighter Corridors, Steel Mirrors &amp; Multi-Bounce |
| `26–38` | `TIER III` | **Glacier Express** | Boost + Slick Chains, Narrow Creases &amp; Fast Patrols |
| `39–50` | `TIER IV` | **Master Gauntlet** | Ricochet Mazes, Overlapping Lanes &amp; Heavy Defense |
| `51–55` | `TIER V` | **Grandmaster Finale** | Precision Trials &amp; Championship Final Boss (`Lvl 55`) |

---

## 🏆 Frozen Cup Tournament

| Round | Stage | Rival | Rink Modifier |
| :---: | :--- | :--- | :--- |
| `ROUND 1` | **Quarterfinal** | Frostbite Rookies | Twin Center Bumpers |
| `ROUND 2` | **Semifinal** | Glacier Vipers | Slick Ice Wings + Steel Mirrors |
| `ROUND 3` | **Conference Final** | Arctic Phantoms | Center Patrol Blocker + Boost Strips |
| `ROUND 4` | **Frozen Cup Championship** | Apex Sovereign | Championship Gauntlet · Tight Creases |

---

## 🎨 Puck Lab Customizer

Preview every combination live on an interactive rotating 3D puck turntable with **Spin Pulse**:

| Category | Options |
| :--- | :--- |
| **3D Puck Skins** | *Classic Black* · *Glacial Frost* · *Solar Flare* · *Neon Cyber* · *Golden Trophy* · *Void Prism* · *Custom Neon* |
| **Custom Neon Presets** | *Cyber Cyan* · *Hyper Pink* · *Acid Lime* · *Plasma Gold* · *Laser Red* · *Ultraviolet* · *Arctic White* · *Stealth Mint* + live body/glow pickers &amp; glow intensity slider |
| **3D Trail Effects** | *Neon Ribbon* · *Ice Sparks* · *Plasma Rings* · *Frost Dust* |
| **Neon Trail Colours** | *Ice Cyan* · *Ember Orange* · *Electric Violet* · *Emerald Neon* · *Solar Gold* · *Crimson Blaze* |
| **Holographic Decals** | *Clean Top* · *Starburst* · *Cyber Grid* · *Lightning Bolt* · *Target Crosshair* · *Vortex* |

---

## 🕹️ Controls

| Action | Desktop | Mobile / Touch | Gamepad |
| :--- | :--- | :--- | :--- |
| **Aim** | Drag back on ice / Arrow Keys / `WASD` | Drag back anywhere on ice | Left Stick / D-Pad |
| **Flick Puck** | Release drag / `Space` / `Enter` | Release drag | Primary Button |
| **Retry Stage** | `R` or HUD `RETRY` | HUD `RETRY` | Retry Button |
| **Toggle Mute** | `M` or HUD `SFX` button | HUD `SFX` button | — |
| **Skip Replay** | `Space` / `Enter` / `Esc` / Button | `SKIP REPLAY` button | — |
| **Editor Delete** | `Delete` / `Backspace` or tool dock | `DELETE` tool button | — |

---

## 📺 YouTube Playables SDK (v1)

**Frozen Puck Flick 3D** loads the official SDK (`https://www.youtube.com/game_api/v1`) in [index.html](index.html) strictly **before** any game code, with complete CSP compliance and graceful local/GitHub Pages fallbacks (no-op outside YouTube Playables).

| SDK API | Requirement | Implementation |
| :--- | :---: | :--- |
| `ytgame.IN_PLAYABLES_ENV` | ✅ Required | Forks cloud save vs localStorage and gates Playables-only rewarded ad prompts |
| `ytgame.SDK_VERSION` | ✅ Exposed | Typed &amp; safely accessible via `ytPlayables.getSdkVersion()` (never logged in production, never overrides `window.ytgame`) |
| `ytgame.game.firstFrameReady()` | ✅ Required | Called after WebGL2 shader warm-up &amp; initial frame render (strictly before `gameReady`) |
| `ytgame.game.gameReady()` | ✅ Required | Called on the next painted frame after `#loading-gate` is hidden and the title screen is interactive |
| `ytgame.system.isAudioEnabled()` | ✅ Required | Layered with user mute preference; never persisted into cloud save |
| `ytgame.system.onAudioEnabledChange()` | ✅ Required | Immediately suspends/resumes `AudioContext`, pauses/resumes `bgm_rink.mp3`, silences scrape/ambiance |
| `ytgame.system.onPause()` / `onResume()` | ✅ Required | Freezes simulation, sim-ticked transitions, input, audio &amp; `puckPreview3d`; flushes dirty cloud save immediately on pause |
| `ytgame.game.loadData()` / `saveData()` | ✅ Required | Validates UTF-16 `isWellFormed()`/`toWellFormed()` + 3 MiB cap, debounced coalesced writes &amp; queued `flushSaveData()` |
| `ytgame.system.getLanguage()` | ✅ Recommended | Updates `<html lang>` &amp; formats numbers via `ytPlayables.formatNumber()` (never `navigator.language`, never saved to cloud) |
| `ytgame.engagement.sendScore()` | ✅ Recommended | Sends single-dimension integer `arcadeBestScore` (`0..MAX_SAFE_INTEGER`), matching `Best:` on Title &amp; Arcade UI |
| `ytgame.engagement.openYTContent()` | ✅ Recommended | Typed wrapper for `VIDEO` &amp; `PLAYABLE` (`YT_FEATURED_CONTENT` stays hidden until a real YouTube ID is configured) |
| `ytgame.health.logError()` / `logWarning()` | ✅ Recommended | Rate-limited hooks on `error`, `unhandledrejection`, bootstrap errors, asset load failures, `webglcontextlost` &amp; SDK errors |
| `ytgame.ads.requestInterstitialAd()` | ✅ Recommended | Natural breakpoints (next stage/trickshot, between Frozen Cup rounds, post-game-over retry/rematch) with paused audio/loop &amp; fallback |
| `ytgame.ads.requestRewardedAd(id)` | ✅ Recommended | 3 unique static IDs: `frozen-puck-extra-shots-v1` (`+2 SHOTS`), `frozen-puck-endless-revive-v1` (`+1 LIFE`), `frozen-puck-arcade-time-v1` (`+15s`) |

### Official Test Suite Snapshot (`SDK 1.20261214.0100`)

| Metric / Check | Status | Measured Value |
| :--- | :---: | :--- |
| `SDK loaded before any game code` | ✅ Pass | Verified in Test Suite |
| `Initial bundle < 30 MiB` | ✅ Pass | `1.04 MiB` zip / `2.16 MiB` uncompressed (`0` non-JS files `> 512 KiB`) |
| `firstFrameReady called before gameReady` | ✅ Pass | Verified in Test Suite |
| `gameReady called` | ✅ Pass | Verified in Test Suite |
| `gameReady called within 5 seconds` | ✅ Pass | **`3.709s`** (optimized from `21.758s`) |
| `JS heap size < 512 MiB` | ✅ Pass | **`25.32 MiB`** |
| `Cloud save data < 3 MiB` | 🧪 Ready | Worst-case payload: `56.4 KiB` (verified offline; triggers on first save inside iframe) |
| `sendScore called with an integer` | 🧪 Ready | Fires on `60s Arcade` new best score (integer clamped `0..MAX_SAFE_INTEGER`) |

---

## 🏗️ Architecture

```text
Frozen_Puck_Flick/
├── index.html               # YouTube Playables SDK loader, UI markup & styles (zero CDN deps)
├── package.json             # Three.js 0.186.1, TypeScript 5.8, esbuild 0.28
├── tsconfig.json            # Strict ES2022 TypeScript configuration
├── LICENSES.txt             # Third-party & asset licenses
├── dist/
│   └── bundle.js            # Minified ESM production bundle (1.02 MiB raw / 267 KiB zipped)
├── assets/
│   ├── audio/               # bgm_rink.mp3 (481 KiB)
│   ├── backgrounds/         # README banner & source art (omitted from Playables zip)
│   ├── fonts/               # ChakraPetch-Bold.ttf, VarelaRound-Regular.ttf, OFL.txt
│   ├── models/              # puck.glb, bumper.glb, goalie.glb, boss_goalie.glb
│   ├── sprites/             # Source sprites (omitted from Playables zip)
│   └── textures/            # arena_env.jpg (96 KiB runtime env map) + arena_env.png source
├── scripts/
│   └── build_models.py      # Blender model generation script
└── src/
    ├── main.ts              # Health hook install & game bootstrap
    ├── ytgame.d.ts          # YouTube Playables SDK v1 TypeScript definitions
    ├── ytPlayables.ts       # Safe ytgame bridge, UTF-16 validation, score, ads & health
    ├── platform.ts          # Cloud save (ytgame) / localStorage fork & autosave queue
    ├── audio.ts             # Web Audio buses, crowd/scrape synthesis & YT mute/pause control
    ├── game3d.ts            # Main loop, 9 game modes, AI/boss turns, replays & SDK lifecycle
    ├── arena3d.ts           # Three.js rink, nets, GLB loaders, particles, confetti & fireworks
    ├── physics.ts           # Deterministic puck, board, wall, portal & boss goalie physics
    ├── levels.ts            # 55-level campaign across 5 tiers + VS AI & 2P arenas
    ├── tournament.ts        # 4-round Frozen Cup ladder & rival configs
    ├── trickshots.ts        # 9 portal & multi-bounce trickshot trials
    ├── daily.ts             # Seeded daily rink generator & modifiers
    ├── endless.ts           # Procedural waves & upgrade card modifiers
    ├── editor.ts            # 3D level editor tools & FPF1 share code codec
    ├── customization.ts     # Skins, custom neon presets, trails & holographic decals
    ├── puckPreview3d.ts     # Interactive 3D Puck Lab turntable preview
    ├── replay.ts            # Slow-mo instant replay recorder & playback state
    ├── shaderWarmup.ts      # Offscreen WebGL2 shader compilation behind loading gate
    ├── ui.ts                # HUD, modals, Puck Lab UI, editor dock & rewarded buttons
    └── types.ts             # Shared TypeScript interfaces & GameHandle
```

---

## 💻 Local Development

```bash
# Install dependencies
npm install

# Type-check with TypeScript
npm run typecheck

# Build minified production bundle (dist/bundle.js)
npm run build

# Build unminified dev bundle
npm run build:dev

# Serve locally (ES modules require HTTP)
npx serve .
```

To test CSP headers locally, apply the YouTube Playables `Content-Security-Policy` header override documented in the [Playables Test Suite Guide](https://developers.google.com/youtube/gaming/playables/reference/test_suite_guide).

---

<div align="center">

**Built with Three.js &amp; TypeScript · Ready for YouTube Playables &amp; GitHub Pages**

<a href="https://rakesh919140398213-dev.github.io/frozen-puck-flick/">
  <img src="https://img.shields.io/badge/LAUNCH%20ARENA-NOW-38bdf8?style=for-the-badge" alt="Launch Frozen Puck Flick 3D" />
</a>

</div>
