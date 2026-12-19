# OpenLogs · 黑科研专版

**English** · [简体中文](README.zh-CN.md) · [Changelog](CHANGELOG.md) · [Privacy](PRIVACY.md)

Open a World of Warcraft combat log on Windows to review a pull, trace a death or compare attempts across a raid night. Analysis runs on your computer without an account or a log upload. This repository distributes the Simplified Chinese desktop edition.

**[Windows x64 installer 1.1.22](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.22/OpenLogs-1.1.22-zh-CN-x64-setup.exe)** · [Easylog 1.1.4](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.22/Easylog-1.1.4.zip) · [SHA-256 checksums](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.22/SHA256SUMS.txt) · [Latest release](https://github.com/JovenCalme/OpenLogs/releases/latest)

The installer is unsigned. If you use an older Chinese build, install 1.1.22 manually once to switch to this repository’s update channel.

## What this edition adds

This fork builds on [Shaydera/OpenLogs v0.4.1](https://github.com/Shaydera/OpenLogs/tree/v0.4.1). The original provides local Rust and WebAssembly analysis, indexed pulls, damage and healing breakdowns, death recaps, time selections, grouped attempts, comparisons and 2D position replay.

| Area | Additions in this fork |
| --- | --- |
| Chinese interface and data | Chinese labels for specializations, abilities, gear, enchants, talents and consumables. Supported item, ability and talent tooltips try Chinese Wowhead data first, then local DB2 tables. Icons load locally first, with Blizzard and Wowhead as fallbacks. |
| WoW Forever | Dungeon runs, trash groups and boss attempts for the Chinese 1.60.1 client. Known bosses distinguish Upper and Lower Blackrock Spire on their shared map. Open a pull directly from the dungeon review. |
| Raid diagnostics | Review wipe progress, first deaths, killing blows, boss abilities and raid preparation. Follow a death back to the incoming damage, healing and active buffs. |
| Consumables and cooldowns | Rules vary by client, including Retail, Forever, Titan Time and Mists of Pandaria. The overview checks flasks, elixirs, food and temporary weapon enchants. Forever tracks flasks and elixirs independently, with evidence for persistent flasks carried across pulls. |
| Replay | Calibrated 2D maps for supported encounters, including Barrow Deeps and Hyjal. WebGL 2 adds 3D terrain, models, ability areas, camera controls, automatic and performance presets and an FPS readout. |
| Logging and distribution | Bundled Easylog, a way to rebuild a recent log’s index and an update checker for this release channel. |

Coverage varies by client and encounter. A missing buff in the available log does not prove a player skipped it. Inferred buffs are labeled separately, and insufficient records do not count as missing. Replay requires recorded positions. Terrain provides estimated height and some units use substitute models. See the scene notes for [Barrow Deeps](ui/public/replay3d-forever-raids/barrow-deeps-provenance.json) and [Hyjal](ui/public/replay3d-forever-raids/hyjal-summit-provenance.json).

## Review a raid

1. Enable Advanced Combat Logging in WoW. Type `/combatlog` before the pull and again to stop. For automatic recording, extract the `OpenLogsLogger` folder from [Easylog](addons/README.md) to the client’s `Interface\AddOns` folder and configure it with `/easylog`.
2. Click **打开日志** or drag a file onto the home screen. Forever writes to `World of Warcraft\_forever_\Logs\WoWCombatLog*.txt`. For Retail or Titan Time, check the `Logs` folder under `_retail_` or `_classic_titan_`.
3. Choose a pull. Check preparation and major cooldowns under **总览**, then open **战斗回放**. Choose 2D if your graphics driver lacks WebGL 2 support.
4. When comparing with Warcraft Logs, match the pull, time range, targets and pet attribution. **全部战斗** groups attempts together, while `fight=last` selects the last pull. Use **重新解析** on a recent log to rebuild an outdated index.

## Updates

Open **设置 → 更新 → 立即检查** for a manual check, even when automatic checks are off. A newer release offers a link to its notes and, when available, a **下载安装包** button for the matching Windows x64 installer. The browser handles the download. Run the installer yourself.

Automatic checks are off by default. Enabling **检查更新** checks [this fork’s releases](https://github.com/JovenCalme/OpenLogs/releases) at startup and every 30 minutes. Stable builds skip drafts and prereleases. If the request fails, retry or open the releases page.

## Build locally

Use Windows x64 with the MSVC C++ build tools, WebView2, Rust MSVC and Node.js 22.18 or newer. The repository includes a game data snapshot. Run these commands from the repository root.

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.129 --locked
npm ci
npm --prefix ui ci
npm run tauri dev
```

| Task | Command |
| --- | --- |
| Frontend dev server | `npm --prefix ui run dev` |
| Type check and test | `npm --prefix ui run lint` and `npm --prefix ui test` |
| Rust tests | `cargo test --workspace --exclude openlogs --locked` |
| Validate data and generate the Chinese installer in `dist` | `npm run package:windows` |

The optional online Warcraft Logs report UI is disabled in the default build. The engine lives in [crates](crates), the desktop shell in [src-tauri](src-tauri) and the React interface in [ui](ui). Game data comes from client exports and [wago.tools](https://wago.tools). Missing images, tooltips and release checks can use the network. See [Privacy](PRIVACY.md) for details.

## Credits and license

Copyright 2026 Shaydera. OpenLogs is free software distributed under the [GNU Affero General Public License, version 3 or later](LICENSE), without warranty. If you make a modified version available to users over a network, offer them its corresponding source in accordance with the license. See the [original project](https://github.com/Shaydera/OpenLogs/tree/v0.4.1) for upstream credits and AI disclosure.

Third-party components retain their own licenses. World of Warcraft and its game data and images belong to Blizzard Entertainment. This independently maintained fork is unaffiliated with Blizzard Entertainment or Warcraft Logs.
