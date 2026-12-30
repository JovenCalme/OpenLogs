# Changelog

[Chinese edition releases](https://github.com/JovenCalme/OpenLogs/releases) · [Upstream history](https://github.com/Shaydera/OpenLogs/releases)

## 1.1.31 - 2026-12-31

- 首领战排行榜直接展开当前榜单的全部成员，随页面一起滚动。窗口较窄时，附加指标会自动换行。
- 伤害输出、治疗、承受伤害、死亡、打断和驱散榜均可点击「导出榜单图」，将所选首领的完整排名按当前排序保存为 PNG。
- 榜单图以职业色显示玩家姓名，保留职责图标和专精名称，优先显示专精图标，缺少专精图标时显示职业图标。

## 1.1.30 - 2026-12-27

- 在首页、战斗页工具栏或设置中切换繁體中文、简体中文和 English。应用会记住语言选择，切换时无需重新打开日志。
- 首领、副本、技能及消耗品优先显示所选语言的名称。缺少译名时保留日志原文，玩家名与统计数据保持不变。
- 各版本的输出与治疗复核同时考虑同专精和同职责的全程贡献，计入阵亡时间。日志概览、团本诊断和导出的团本总结统一显示待复核成员。
- 首领战排行榜和消耗品列表在职业或专精图标前显示职责。熊猫人怀旧服缺少专精记录时，可依据玩家本人施放的技能识别职责。

## 1.1.29 - 2026-12-27

- 正式服、泰坦重铸、熊猫人怀旧服和经典旧世的团本总览新增首领名单与六项排行榜，与无限服一致。各副本独立勾选，只统计成功击杀，杂兵战斗默认折叠。
- 修复五个版本中伤害输出和治疗榜的「队友中位数与差距」缺失。按每位团员实际参加的击杀匹配队友，同一日志里的两支队伍分开比较，替补缺席的场次不再计入死亡时间。
- 参照人数不足或跨职责统计时，榜单会注明同专精、同职责或全队参考。只供参考的数值不会触发待复核标记。
- 泰坦重铸和经典旧世可根据日志中的天赋点数、职业和开场形态识别职责。载具伤害超过玩家伤害时，榜单会说明暂停个人输出评估的原因。
- 随附 Easylog 1.1.5。

## 1.1.28 - 2026-12-27

- 无限服团本总览新增首领战排行榜。可切换伤害输出、治疗、承伤、死亡、打断和驱散，只统计成功击杀。默认选中全部已击杀首领，展开「首领名单」即可调整统计范围。
- 伤害和治疗榜沿用团本诊断的队友对比与待复核标记。可以按每秒数值排序，也可以让待复核的团员排在前面，保留原始名次。
- 浅色主题为进度槽和填充添加细描边，保留牧师的白色职业条。首领总榜和单场战斗的打断、驱散榜改用职责图标。
- 优化「战斗列表」和「团本诊断」按钮。团本内的非首领战斗归入「杂兵战斗」，默认折叠并显示场次。
- 无限服消耗品将黑暗符文计入法力药水列。死亡回顾会考虑它与治疗石的共享冷却。更新治疗药水和法力药水图标。
- 随附 Easylog 1.1.5，新增游戏插件列表图标。

## 1.1.27 - 2026-12-26

- 在「死亡」详情页，可以分别选择死亡前 1–15 秒的生命值曲线和伤害、治疗事件。默认显示最近 8 秒的生命值和 3 秒的事件，应用会记住上次选择。
- 战复后再次死亡时，回顾从本次复活开始，避免混入上一次死亡前的记录。顶部汇总和团灭诊断仍按死亡前 5 秒统计。

## 1.1.26 - 2026-12-25

- 修复无限服碾压荆棘、破碎之魂和丝质坟墓被误归为宠物，导致小怪伤害与转火记录缺失的问题。
- 团队诊断可按阶段、目标和单只小怪查看伤害与首次单体命中。卡斯里斯可逐轮查看灵魂束缚，尼苏斯的梦境阶段包含无梦苏醒。
- 补充海加尔峰、地窟及奥妮克希亚的阶段识别，修正荆棘议会的首领分类及碾压荆棘的波次统计。

## 1.1.25 - 2026-12-21

- 首页的「可用日志」列表可独立滚动。日志较多时，列表标题、更新按钮和右侧面板保持原位。
- 调整列表底部的右键菜单位置，避免菜单被遮挡。

## 1.1.24 - 2026-12-21

**Easylog 修正版**　Windows 桌面版改用原生目录选择和 ZIP 另存为对话框。游戏装在 `Program Files` 或 `Program Files (x86)` 时可选择对应客户端的 `Interface\AddOns`。若 Windows 请求管理员权限，确认后请再次选择同一目录。

已安装首发版 1.1.24 的用户请退出程序，下载本页修正版完整安装包覆盖安装。同版号不会自动提示升级。修正版源代码请使用 [v1.1.24-easylog](https://github.com/JovenCalme/OpenLogs/tree/v1.1.24-easylog)，原始 v1.1.24 标签保留首发版本。

### 黑科研专版

- **正式服天赋对比**　团队总览和个人页新增 40 个专精、200 套 Archon 参考方案。按日志匹配普通、英雄、史诗团本，或大秘境 +7 至 +24、高层（+25 起）。可查看英雄天赋、加点差异并复制导入代码。低于 +7 或层数未知时不套用其他层数的方案。
- **天赋自动更新**　打开对比页面时自动从 GitHub 检查更新，成功后缓存 24 小时。可手动刷新，断网保留可用数据。正式服与无限服独立更新，无限服沿用通用主流和备选方案。
- **Easylog 增量升级**　随程序提供的插件独立打包。首页点击「安装或更新 Easylog…」并选择 `Interface\AddOns`，只写入缺失或有变化的文件，保留较新版本与游戏设置。

### 如何升级

在「设置 → 更新 → 立即检查」中，**1.1.23 用户请选择增量更新包**，其他版本请下载完整安装包。下载后退出 OpenLogs 并运行安装程序。若校验失败，使用完整安装包修复。

Windows x64 安装包及补丁未签名。仅安装插件可下载 `Easylog-1.1.4.zip`。校验值见 `SHA256SUMS.txt`，普通用户无需下载资源清单。

[中文说明](https://github.com/JovenCalme/OpenLogs/blob/v1.1.24/README.md) · [English guide](https://github.com/JovenCalme/OpenLogs/blob/v1.1.24/README.en.md)

### English

This revised Windows build fixes Easylog directory selection and ZIP saving. If you have the initial 1.1.24, close OpenLogs and run the revised full installer. [Revised source](https://github.com/JovenCalme/OpenLogs/tree/v1.1.24-easylog).

Retail now matches Archon builds by specialization, raid difficulty and Mythic+ bracket. Retail and Forever snapshots refresh independently from GitHub. Easylog updates only missing or changed files. Close OpenLogs before applying the patch from 1.1.23. Use the full installer for older versions.

## 1.1.23 - 2026-12-21

### 黑科研专版

**1.1.22 用户**可打开 **设置 → 更新 → 立即检查 → 下载安装包**。下载完成后退出 OpenLogs，运行完整安装包。1.1.21 及更早版本请直接下载下方的 Windows 安装包。

- **团队天赋检查**　无限服单场战斗中，打开「总览 → 角色配置」，筛选「有差异」即可查看团员与最接近的 Archon 方案相差多少点。差异也可能来自战术换点。
- **个人参考天赋**　在玩家实际天赋下方查看主流方案、最多三套备选、使用率和逐点差异。支持 5 人、10 人及 20 人副本，40 人团沿用 20 人参考。
- **天赋数据独立更新**　桌面端打开相关页面时从 GitHub 检查快照，成功后缓存 24 小时，也可手动更新。断网时沿用本地数据。
- **减少后续升级下载量**　主程序与游戏数据、图标、地图和模型分开安装。1.1.23 是首个拆包版本，后续有匹配的增量包时只需下载主程序和变化的资源包。请保留安装目录中的 `packs` 文件夹。

Windows x64 完整安装包为 `OpenLogs-1.1.23-zh-CN-x64-setup.exe`（410.73 MiB，未签名），内含 Easylog 1.1.4。只需插件可下载 `Easylog-1.1.4.zip`。校验值见 `SHA256SUMS.txt`。资源清单 `OpenLogs-1.1.23-packs.json` 供后续生成补丁使用，普通用户无需单独下载。

[中文指南](https://github.com/JovenCalme/OpenLogs/blob/v1.1.23/README.md) · [English guide](https://github.com/JovenCalme/OpenLogs/blob/v1.1.23/README.en.md)

### English

On 1.1.22, check for updates in Settings, download the full installer and close OpenLogs before running it. Earlier versions need the direct download. This release adds raid and player talent comparisons with Archon builds, independently refreshed GitHub snapshots and separate resource packs for future incremental updates.

## 1.1.22 - 2026-12-19

### 黑科研专版

**首次从旧版升级，请手动安装 1.1.22。** 旧版检查的是原版仓库。新版从 [JovenCalme/OpenLogs](https://github.com/JovenCalme/OpenLogs) 获取更新。

- 打开 **设置 → 更新 → 立即检查** 即可查询。开启自动检查后，启动时及每隔 30 分钟查询一次，默认关闭。检查失败可重试或打开发行页。
- 稳定版跳过草稿和预发布版。有匹配的 Windows x64 安装包时提供下载按钮，下载后由用户安装。
- 相比原版 v0.4.1，本分支增加简体中文界面、中文装备与天赋提示、本地图标、无限服副本和团本诊断、分版本消耗品与主要冷却统计、二维地图校准和 WebGL 2 三维回放。

下载 `OpenLogs-1.1.22-zh-CN-x64-setup.exe` 安装 Windows 中文版。安装包未签名，附带 Easylog 1.1.4。仅更新游戏插件可下载 `Easylog-1.1.4.zip`。两份文件的校验值见 `SHA256SUMS.txt`。详见[中文说明](https://github.com/JovenCalme/OpenLogs/blob/v1.1.22/README.zh-CN.md)。

### English

**Install 1.1.22 manually once if you are upgrading an earlier Chinese build.** Earlier versions checked the upstream repository. This release checks the Chinese edition’s GitHub releases.

- Use **设置 → 更新 → 立即检查** to check on demand. Optional automatic checks run at launch and every 30 minutes. Failed checks offer a retry and a link to GitHub.
- Stable builds skip drafts and prereleases. A matching x64 installer opens in your browser for manual installation.
- Compared with upstream v0.4.1, this edition adds Simplified Chinese UI and tooltips, local icons, Forever dungeon and raid reviews, client-specific preparation and cooldown reports, calibrated 2D maps and WebGL 2 replay.

The unsigned Windows x64 installer includes Easylog 1.1.4. The standalone add-on ZIP and SHA-256 checksums are attached below. See the [English guide](https://github.com/JovenCalme/OpenLogs/blob/v1.1.22/README.md) and [license](https://github.com/JovenCalme/OpenLogs/blob/v1.1.22/LICENSE).

## 0.4.1 - 2026-12-14

0.4.0 was only out briefly, so this release lists its changes again.

### Highlights

- **Player overview.** See how a player was set up for a pull: their stats at pull start, their gear with item level, enchants and gems, and their full talent trees (Retail's class, hero and spec trees; WoW Forever's three trees). Small panels beside it show damage done, healing, damage taken, deaths, interrupts and dispels, each linking to the full view.
- **Setup table on the Overview tab.** Every player's spec, item level, talents and gear at a glance, grouped by role, with one click into a player's overview.
- **Focus a player across all tabs.** Click a name to focus that player. Overview, Damage Done and Healing then show their pages, the other tabs narrow to them, Deaths opens their first death and Replay selects them. Switch players from the player chip in the filter line, or clear the focus with ×.
- **Back, forward and quick pull switching.** The mouse back and forward buttons, Alt+Left/Right and the browser buttons step through the pages you visited in a log. The pull in the breadcrumb opens a menu of all pulls, and ‹ › step to the previous or next pull of the same boss or run. Your tab, view, death cutoff and focused player come along.

### Improvements

- The death cutoff number can be edited right in its chip, with step arrows. Changes apply as you type.
- The enemy list and the enemy page show amounts in k or M, whichever fits, like the player page.
- "Compare with…" shows each pull's start time.
- The player overview loads faster.

### Fixes

- WoW Forever items show their names again. In 0.4.0 many of them showed only their item ID, because part of the game data download had failed.

### Good to know

- Gear, stats and talents are shown for Retail and WoW Forever logs.
- Logs you opened with 0.3.1 or earlier are indexed again the first time you open them.

**Full Changelog**: https://github.com/Shaydera/OpenLogs/compare/v0.3.1...v0.4.1

## 0.4.0 - 2026-12-13

Listed under 0.4.1, which fixes WoW Forever item names and was released right after it.
