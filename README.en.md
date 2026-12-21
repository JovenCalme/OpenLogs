<p align="right"><a href="README.md">简体中文</a> · <strong>English</strong></p>

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/openlogs-wordmark-on-dark.svg">
    <img src="brand/openlogs-wordmark-on-light.svg" alt="OpenLogs" width="290">
  </picture>
</h1>

<p align="center"><strong>黑科研专版 1.1.24　·　Local WoW combat analysis and 3D replay</strong></p>
<p align="center">
  <a href="https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.24/OpenLogs-1.1.24-zh-CN-x64-setup.exe"><strong>Windows x64 · 中文版下载</strong></a> ·
  <a href="https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.24/Easylog-1.1.4.zip">Easylog 1.1.4</a> ·
  <a href="https://github.com/JovenCalme/OpenLogs/releases/latest">Latest release</a>
</p>

**Where was everyone standing when the raid went down?** Drop a World of Warcraft combat log into OpenLogs and jump from a death to the same moment in 3D. Rotate the camera, slow down the replay, then check the damage and healing that landed in that second. Your logs stay on your computer. No account required.

[![Three green ability areas around Gharalis and the raid on the circular platform in Hyjal](.github/readme/zh-cn/replay-3d.png)](.github/readme/zh-cn/replay-3d.png)

*Gharalis the Abyssal · pull 3 · 0:24. The active effects are listed on the right. The controls below change playback speed and camera angle. Screenshots show the Simplified Chinese 1.1.22 build with player names replaced.*

## Two wipes, then a kill

On pull two, this 20-player group wiped after **5:23**. On pull three, they killed the boss in **4:21**. Start with the second row to see where the longer attempt went wrong.

![The pull list shows wipes at 1:08 and 5:23, followed by a kill at 4:21](.github/readme/zh-cn/pulls.png)

### 0:54 · What killed the first player?

Each red diamond on the overview marks a death. Open the first one. In the last five seconds, the paladin **归舟** took **3,753 damage** and received **254 healing**. One effect hit five times in four seconds. The fifth hit was lethal. Select **在回放中显示** to inspect the player’s position at that moment.

![Death recap with the last eight seconds of health, the killing blow and unused consumables](.github/readme/zh-cn/deaths.png)

<details>
<summary><strong>See the full overview with boss health, raid DPS and the first five deaths</strong></summary>

![The overview timeline and the damage breakdown for each of the first five deaths](.github/readme/zh-cn/overview.png)

</details>

### 5:20 · Why did four players die together?

Open **团本诊断**. All four killing blows came from the same ability, **沸水**. Select **集中减员** to inspect those events and replay the final seconds. Use **导出团本总结 PNG** to share the raid summary with your team.

![Raid diagnostics showing four deaths to the same ability at 5:20 and links to preparation and player performance](.github/readme/zh-cn/diagnosis.png)

### Before the next pull · Which buffs expired?

Under **总览 → 战前增益检查**, filter by **中途失效**. The same paladin started with both a flask and an elixir. The elixir ended at **0:54**, the second the paladin died. Forever allows both effects at once. The report tracks them separately alongside food and temporary weapon enchants.

![Six players with expiring buffs, showing the times, remaining coverage and separate flask and elixir columns](.github/readme/zh-cn/prep.png)

**战前推定** marks buffs inferred from earlier log entries. **未检出** means the opening records contained no matching buff. Insufficient records do not count as a missing buff. Death, removal and replacement can all end an effect.

## What this edition adds

[Shaydera/OpenLogs v0.4.1](https://github.com/Shaydera/OpenLogs/tree/v0.4.1) provides local parsing, indexed pulls, damage and healing breakdowns, death recaps, time selections, comparisons and 2D position replay. This fork adds the following tools.

| For | Additions in this fork |
| --- | --- |
| Raid leaders | Raid and dungeon diagnostics, clusters of deaths, buff coverage, preparation checks and a PNG summary for the group |
| Position reviews | Calibrated 2D maps for supported areas including Barrow Deeps and Hyjal. WebGL 2 adds 3D terrain, models, ability areas, camera controls, an FPS counter and automatic or performance presets |
| Character reviews | Simplified Chinese specializations, gear, enchants, talents and spells with detailed tooltips. Icons load locally first, then from Blizzard and Wowhead if needed |
| Different clients | Consumable and cooldown rules for Retail, Forever, Titan Time and Mists of Pandaria. Forever dungeon reports group trash, bosses and full runs |
| Everyday use | Bundled Easylog, a way to rebuild a recent log’s index, manual update checks and an optional automatic check |
| Talent review | Compare Forever builds and alternatives or match all 40 Retail specializations to raid difficulty and Mythic+ brackets. Each edition updates its own GitHub snapshot. |
| Smaller downloads | Reuse unchanged game resources with a matching Windows patch. Update only changed Easylog files or save the ZIP separately. |

### Forever talent comparisons (1.1.23)

In a pull overview, filter the setup table by talent differences or open a player to compare their talents with the recommended Archon build and up to three alternatives. Forty-player raids share Hyjal's 20-player reference. A difference can reflect a deliberate tactical choice. The desktop app checks the [GitHub snapshot](https://github.com/JovenCalme/OpenLogs/blob/archon-data/foreverBuilds.json) when this view opens and reuses verified data for 24 hours. Select **立即更新** to refresh sooner.

### Retail talent comparisons

The team and player views match the logged specialization to an Archon snapshot. Raid references cover Normal, Heroic and Mythic separately. Mythic+ shows the actual key level and its reference bracket (+7 to +24 or high keys from +25). Missing levels and keys below +7 have no matching bracket. The desktop app refreshes the [Retail snapshot](https://github.com/JovenCalme/OpenLogs/blob/archon-data/retailBuilds.json) on opening the comparison, with a 24-hour cache and a manual refresh button. Offline, it uses the last validated snapshot or the bundled data.

To update Easylog, select **安装或更新 Easylog…** on the home screen and choose the target client's `Interface\AddOns` directory. If Windows asks for administrator permission, select the same directory again after approval. Only changed or missing files are written. Existing newer versions and unrelated files are preserved. Choose **保存 ZIP…** to save the standalone archive.

If you installed the first 1.1.24 build, close OpenLogs and run the revised full installer to get the Easylog fixes. The version number is unchanged, so the update checker will not prompt you.

### Inspect gear and talents side by side

Select a player under **总览** and hover over an item, ability or talent. Supported entries request a Chinese tooltip from Wowhead and fall back to local DB2 tables if the request fails. The robe below shows the local tooltip with the enchant from this character’s gear.

![A warlock’s 35/11/5 talent trees and an offline Chinese item tooltip showing the robe’s stats and enchant](.github/readme/zh-cn/gear.png)

## Record your first pull

1. **Install** the [Simplified Chinese Windows x64 build](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.24/OpenLogs-1.1.24-zh-CN-x64-setup.exe) (unsigned). Check the download against [SHA256SUMS.txt](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.24/SHA256SUMS.txt).
2. **Record** with Advanced Combat Logging enabled in WoW. Type `/combatlog` to start and again to stop. For automatic recording, extract the `OpenLogsLogger` folder from [Easylog](addons/README.md) into the client’s `Interface\AddOns` folder and configure it with `/easylog`.
3. **Open** a `WoWCombatLog*.txt` file by dropping it onto the home screen. Forever writes to `World of Warcraft\_forever_\Logs`. Retail and Titan Time use the `Logs` folder under `_retail_` and `_classic_titan_` respectively.

<details>
<summary><strong>Upgrade an older build, check for updates or rebuild an index</strong></summary>

In **设置 → 更新 → 立即检查**, choose the incremental update on 1.1.23 or the full installer on 1.1.22. Earlier builds check the upstream repository, so use the download link above. A newer version offers a link to its release notes and, when available, a **下载安装包** button for the matching x64 installer. The browser handles the download. Run the installer yourself.

![The 1.1.22 manual update check works even with automatic checks disabled](.github/readme/zh-cn/updates.png)

Automatic checks are off by default. Enable **检查更新** to check this fork’s releases at startup and every 30 minutes. Stable builds skip drafts and prereleases. If the request fails, retry or [open the releases page](https://github.com/JovenCalme/OpenLogs/releases). Choose **重新解析** on a recent log to rebuild a stale index.

</details>

<details>
<summary><strong>Missing positions or different damage totals on Warcraft Logs?</strong></summary>

Replay requires recorded positions. Terrain provides estimated height, and some units use substitute models. Coverage varies by client. Choose 2D if your graphics driver lacks WebGL 2 support. See the scene notes for [Barrow Deeps](ui/public/replay3d-forever-raids/barrow-deeps-provenance.json) and [Hyjal](ui/public/replay3d-forever-raids/hyjal-summit-provenance.json).

When comparing with Warcraft Logs, match the pull, time range, targets and pet attribution. **全部战斗** groups attempts together, while `fight=last` selects the last pull.

</details>

<details>
<summary><strong>Build the Windows edition from source</strong></summary>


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

Windows 1.1.23 introduces a separate `packs` folder beside `openlogs.exe`. Upgrade from 1.1.22 with the full installer once. For subsequent releases, Settings offers a matching patch when available. Close OpenLogs before running the patch. Use the full installer if verification fails.

Keep the released pack manifest. To build a later version with a patch from 1.1.23, run `npm run package:windows -- dist/OpenLogs-1.1.23-packs.json`. Run `node ui/scripts/verify-incremental.mjs` on Windows to test patch installation and rollback.

The optional online Warcraft Logs report UI is disabled in the default build. The engine lives in [crates](crates), the desktop shell in [src-tauri](src-tauri) and the React interface in [ui](ui). Game data comes from client exports and [wago.tools](https://wago.tools). Missing images, tooltips and release checks can use the network. See [Privacy](PRIVACY.md) for details.

</details>

## Credits and license

Copyright 2026 Shaydera. OpenLogs is free software distributed under the [GNU Affero General Public License, version 3 or later](LICENSE), without warranty. If you make a modified version available to users over a network, offer them its corresponding source in accordance with the license. See the [original project](https://github.com/Shaydera/OpenLogs/tree/v0.4.1) for upstream credits and AI disclosure.

Third-party components retain their own licenses. World of Warcraft and its game data and images belong to Blizzard Entertainment. This independently maintained fork is unaffiliated with Blizzard Entertainment or Warcraft Logs.
