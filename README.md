<p align="right"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>

<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/openlogs-wordmark-on-dark.svg">
    <img src="brand/openlogs-wordmark-on-light.svg" alt="OpenLogs" width="290">
  </picture>
</h1>

<p align="center"><strong>黑科研专版 1.1.24　·　魔兽世界本地战斗日志分析与 3D 回放</strong></p>
<p align="center">
  <a href="https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.24/OpenLogs-1.1.24-zh-CN-x64-setup.exe"><strong>下载 Windows x64 中文版</strong></a>　·　
  <a href="https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.24/Easylog-1.1.4.zip">Easylog 1.1.4</a>　·　
  <a href="https://github.com/JovenCalme/OpenLogs/releases/latest">最新发行版</a>
</p>

**团灭前的几秒，大家都站在哪儿？** 把战斗日志拖进 OpenLogs，点开一条死亡记录，就能回到当时的战场。转动视角看站位，放慢速度看技能落点，再对照同一秒的伤害和治疗。无需账号，日志留在本机。

[![海加尔峰第 3 场的 3D 回放。首领居中，三个绿色范围圈覆盖部分队员的站位](.github/readme/zh-cn/replay-3d.png)](.github/readme/zh-cn/replay-3d.png)

*深渊者加拉里斯 · 第 3 场 · 0:24。右侧列出正在生效的「腐烂喷吐」，底栏可切换视角和播放速度。本文截图来自 1.1.22，玩家名已匿名化。*

## 两次团灭，一次击杀

同一支 20 人团队，第 2 场打了 **5 分 23 秒**，第 3 场却只用了 **4 分 21 秒** 就击杀。要复盘这两场，先从战斗列表点开第 2 场。

![同一首领的三次尝试，前两次团灭，第三次击杀](.github/readme/zh-cn/pulls.png)

### 0:54 · 第一个人怎么倒的？

总览里的红色菱形标记每次死亡。第一枚出现在开战后 54 秒。点开「归舟」的死亡回顾，能看到最后 5 秒受到 **3,753** 点伤害，收到 **254** 点治疗。「恶臭瘴气」在 4 秒内命中 5 次，最后一次致死。点「在回放中显示」，就能检查当时的站位。

![归舟的死亡回顾，含最后 8 秒生命曲线、致死技能和消耗品记录](.github/readme/zh-cn/deaths.png)

<details>
<summary><strong>展开完整总览，查看首领血量、团队 DPS 和前 5 次死亡</strong></summary>

![战斗总览和时间轴，前五次死亡按发生时间排列](.github/readme/zh-cn/overview.png)

</details>

### 5:20 · 为什么最后几秒连倒四人？

切到「团本诊断」，四条致死记录都指向 **沸水**。点击「集中减员」查看相关事件，再回放这一小段。需要发给队友时，点右上角的「导出团本总结 PNG」即可。

![团本诊断在 5 分 20 秒标出四次沸水致死，提供战前增益和团员表现入口](.github/readme/zh-cn/diagnosis.png)

### 下一把开打前，还要补什么？

在「总览 → 战前增益检查」筛选「中途失效」。同一个「归舟」，开场就有超级能量合剂和猫鼬药剂，药剂在 **0:54** 失效，恰好与首次死亡同一秒。无限服的合剂和药剂可以同时生效，程序会分开检查，也能看到食物和武器临时附魔。

![战前增益检查筛出 6 人，标出合剂、药剂、烹饪与武器临时附魔及失效时刻](.github/readme/zh-cn/prep.png)

「战前推定」表示根据之前的日志推断。「未检出」只表示开场记录里没找到匹配增益。记录不足不计为缺失。失效可能由死亡、移除或替换引起。

## 比原版增加了新的功能

[Shaydera/OpenLogs v0.4.1](https://github.com/Shaydera/OpenLogs/tree/v0.4.1) 提供本地解析、战斗列表、伤害与治疗明细、死亡回顾、时间筛选、多场对比和二维回放。这个分支在原有分析功能上增加了以下内容。

| 使用场景 | 黑科研专版新增与增强 |
| --- | --- |
| 团长复盘 | 团本和地下城诊断、集中减员、增益覆盖、战前准备检查与团本总结长图导出 |
| 看站位 | 校准深穴、海加尔峰等场景的二维地图，增加 WebGL 2 三维地形、单位模型和技能范围，可选自动或流畅模式并查看帧率 |
| 查角色 | 专精、装备、附魔、天赋和技能中文化，悬停查看详细提示，本地图标优先，缺图再尝试暴雪和 Wowhead |
| 切换客户端 | 按正式服、无限服、泰坦时光服、熊猫人之谜版本匹配消耗品和主要冷却。无限服普通地下城支持首领、小怪和整趟汇总 |
| 无限服天赋 | 团队总览可筛选天赋有差异的玩家，个人页对照主流及最多三套备选方案，查看每个天赋多点或少点了几级 |
| 正式服天赋 | 覆盖 40 个专精，按大秘境层数区间或普通、英雄、史诗团本难度匹配参考树，支持复制游戏导入代码 |
| 天赋数据更新 | 正式服和无限服分别从 GitHub 更新，支持手动刷新和离线查看。日志与玩家姓名不会随请求上传 |
| Easylog 插件 | 支持自动记录、增量安装和单独保存 ZIP。Windows 桌面版可选择安装在 `Program Files` 或 `Program Files (x86)` 下的游戏目录 |
| 客户端升级 | 支持旧日志重新解析、手动及定时检查更新。自 1.1.23 起，有匹配的增量包时可复用未变化的地图、模型和游戏数据 |

### 无限服天赋对比（1.1.23）

在单场战斗的「总览 → 角色配置」筛选「有差异」，展开玩家查看最接近的方案。个人页在实际天赋下方显示参考树。按副本规模选择满级地下城、深穴或海加尔峰，40 人团沿用 20 人方案。使用率来自 Archon 的方案表。相差 1 点表示移动或补上 1 点即可匹配，战术换点请结合实战判断。

桌面端打开天赋对比时自动检查 [GitHub 天赋快照](https://github.com/JovenCalme/OpenLogs/blob/archon-data/foreverBuilds.json)，成功后 24 小时内复用缓存。可点「立即更新」。更新失败会保留上次可用的数据，首次离线使用内置快照。快照日期表示数据采集日期。

### 正式服天赋对比

团队总览和个人页按日志中的专精和副本类型选择 Archon 参考。大秘境同时显示实际层数与统计区间，+7 至 +24 使用常规档，+25 起使用高层档，低于 +7 或缺少层数时不推算。团本区分普通、英雄和史诗。桌面端打开对比时自动从 [GitHub 正式服快照](https://github.com/JovenCalme/OpenLogs/blob/archon-data/retailBuilds.json) 更新，成功后缓存 24 小时。可点「立即更新」，断网时保留上次可用数据，首次离线使用内置快照，可查看采集日期、逐点差异、英雄天赋和导入代码。网站上的最新推荐可能已有变化。

### 装备和天赋，放在一起看

在「总览」选中一名玩家，悬停装备、技能或天赋即可查看中文提示。支持的条目优先查询 Wowhead，连接失败时使用本地 DB2 数据。下图的「冬夜法袍」就来自本地数据，面板还列出了这件装备的附魔。

![术士的装备与 35/11/5 天赋树，冬夜法袍悬停显示中文属性、附魔和本地 DB2 来源](.github/readme/zh-cn/gear.png)

## 开始记录第一场战斗

在 Windows 桌面版首页点击「安装或更新 Easylog…」，选择对应客户端的 `Interface\AddOns`，例如 `C:\Program Files (x86)\World of Warcraft\_retail_\Interface\AddOns`。若 Windows 请求管理员权限，确认后在安装助手中再次选择同一目录。安装助手只写入缺失或有变化的插件文件，保留较新版本、其他文件和游戏设置。更新桌面端不会自动写入游戏目录。

如需手动安装，点击「保存 ZIP…」，在系统对话框中选择保存位置，解压后把 `OpenLogsLogger` 文件夹放入 `Interface\AddOns`。

1. **安装**　下载 [Windows x64 中文版](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.24/OpenLogs-1.1.24-zh-CN-x64-setup.exe)（未签名）。可用 [SHA-256 校验值](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.24/SHA256SUMS.txt) 核对文件。
2. **记录**　在游戏中开启「高级战斗日志」。开打前输入 `/combatlog`，结束后再输入一次停止。也可按 [Easylog 说明](addons/README.md) 把 `OpenLogsLogger` 文件夹放入对应客户端的 `Interface\AddOns`，输入 `/easylog` 配置自动记录。
3. **打开**　将 `WoWCombatLog*.txt` 拖入首页。无限服日志在 `World of Warcraft\_forever_\Logs`，正式服和泰坦时光服分别查看 `_retail_`、`_classic_titan_` 下的 `Logs`。

<details>
<summary><strong>更新旧版、检查新版和重新解析日志</strong></summary>

打开 **设置 → 更新 → 立即检查**。1.1.23 用户可下载增量更新包，1.1.22 用户请选择完整安装包。下载完成后退出 OpenLogs，运行更新包升级到 1.1.24。更早的版本仍查询原作者的仓库，请从本页直接下载安装。

**已安装首发版 1.1.24 的用户**，若遇到 Easylog 目录选择或 ZIP 下载问题，请退出 OpenLogs，下载本页的 1.1.24 修正版完整安装包并覆盖安装。同版号不会触发更新提示，1.1.23 增量包不适用于已安装的 1.1.24。

![更新设置，自动检查关闭时也可以点击立即检查](.github/readme/zh-cn/updates.png)

「检查更新」默认关闭。开启后，程序在启动时及每隔 30 分钟检查一次本仓库的发行版。稳定版会跳过草稿和预发布版。检查失败可重试或前往[发行页](https://github.com/JovenCalme/OpenLogs/releases)。旧记录显示异常时，在最近日志中选择「重新解析」。

</details>

<details>
<summary><strong>回放缺少位置，或伤害统计与 WCL 不同？</strong></summary>

回放需要日志记录坐标。三维场景按地形估算高度，部分单位使用替代模型，各客户端覆盖范围不同。显卡或驱动不支持 WebGL 2 时可切换到二维回放。场景来源见[深穴](ui/public/replay3d-forever-raids/barrow-deeps-provenance.json)和[海加尔峰](ui/public/replay3d-forever-raids/hyjal-summit-provenance.json)。

对照 WCL 时，先统一场次、时间段、目标和宠物归属。「全部战斗」会合并多次尝试，WCL 的 `fight=last` 只选最后一场。

</details>

<details>
<summary><strong>从源码构建 Windows 中文版</strong></summary>


Windows x64 需要 MSVC C++ 构建工具、WebView2、Rust MSVC 工具链及 Node.js 22.18 或更高版本。以下命令在仓库根目录运行。仓库随附本版本的游戏数据，日常构建无需重新导出。

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.129 --locked
npm ci
npm --prefix ui ci
npm run tauri dev
```

仅调试前端可用 `npm --prefix ui run dev`。运行 `npm --prefix ui test`、`npm --prefix ui run lint` 和 `cargo test --workspace --exclude openlogs --locked` 进行检查。运行 `npm run package:windows` 验证数据并在 `dist` 生成中文安装包。默认构建关闭 WCL 在线报告功能。

从 1.1.23 起，Windows 安装目录中的 `openlogs.exe` 和 `packs` 必须放在一起。1.1.22 用户需先完整安装一次。后续在设置中检查更新，有匹配的增量包时可下载，退出程序后运行。若版本不符或资源校验失败，请用完整安装包修复。

发布时保留同版本的 `OpenLogs-版本号-packs.json`。构建下一版时可运行 `npm run package:windows -- dist/OpenLogs-1.1.23-packs.json` 同时生成完整安装包和相对该版本的增量包。Windows 补丁测试命令为 `node ui/scripts/verify-incremental.mjs`。

</details>

## 项目与许可

解析和分析引擎在 [crates](crates)，桌面容器在 [src-tauri](src-tauri)，界面在 [ui](ui)。游戏数据来自客户端导出和 [wago.tools](https://wago.tools)。缺失图标、中文提示、天赋快照和版本检查可能发起网络请求，详见[隐私说明](PRIVACY.md)。

Copyright 2026 Shaydera。OpenLogs 按 [AGPL-3.0-or-later](LICENSE) 分发，不提供担保。通过网络向他人提供修改版本时，须按许可提供对应源码。第三方组件保留各自许可。《魔兽世界》及相关游戏数据和图像归暴雪娱乐所有。本项目独立维护，与暴雪娱乐、Warcraft Logs 无隶属关系。
