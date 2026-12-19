# OpenLogs 黑科研专版

[English](README.md) · **简体中文** · [版本记录](CHANGELOG.md) · [隐私说明](PRIVACY.md)

在 Windows 上直接分析《魔兽世界》战斗日志。打开一次团本的日志，可以逐场查看伤害、治疗、死亡原因和走位，也可以比较同一首领的多次尝试。基础分析在本机完成，无需登录或上传日志。

**[下载 Windows x64 中文安装包 1.1.22](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.22/OpenLogs-1.1.22-zh-CN-x64-setup.exe)** · [Easylog 1.1.4](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.22/Easylog-1.1.4.zip) · [SHA-256 校验值](https://github.com/JovenCalme/OpenLogs/releases/download/v1.1.22/SHA256SUMS.txt) · [最新发行版](https://github.com/JovenCalme/OpenLogs/releases/latest)

安装包未签名。使用旧版黑科研专版的用户，请先手动安装一次 1.1.22，以切换到本仓库的更新渠道。

## 与原版相比，增加了什么

本项目基于 [Shaydera/OpenLogs v0.4.1](https://github.com/Shaydera/OpenLogs/tree/v0.4.1)。原版提供 Rust 与 WebAssembly 本地解析、战斗列表、伤害和治疗明细、死亡回顾、时间轴筛选、多场汇总、战斗对比与二维回放。以下是黑科研专版在此基础上的主要扩展。

| 功能 | 中文版的变化 |
| --- | --- |
| 中文数据与提示 | 界面、专精、技能、装备、附魔、天赋和消耗品增加简体中文显示。支持的装备、技能和天赋悬停时优先请求 Wowhead 中文提示，失败后用本地 DB2 数据补充。图标优先从本机读取，缺图时依次尝试暴雪和 Wowhead。 |
| 无限服副本 | 支持无限服 1.60.1 的普通地下城场次、首领与小怪分组。黑石塔上下层共用地图时，按已识别的首领区分楼层。可从副本诊断进入具体战斗。 |
| 团本诊断 | 汇总团灭进度、首次减员、致死技能、首领技能与战前准备。可从诊断跳回单场，查看死亡前的伤害、治疗与当时的增益。 |
| 消耗品和主要冷却 | 按正式服、无限服、泰坦时光服和熊猫人之谜版本匹配规则。总览检查合剂、药剂、烹饪和武器临时附魔。无限服允许合剂与药剂并存，分列检查，保留有依据的跨战斗合剂记录。 |
| 战斗回放 | 为深穴、海加尔峰等场景补充二维底图和坐标校准，新增 WebGL 2 三维场景、模型与技能范围。可调整视角、切换「自动」和「流畅」并查看帧率。 |
| 记录和更新 | 随附 Easylog 自动记录插件。桌面端可重新解析旧索引，并从本仓库检查和下载新版。 |

不同客户端的覆盖范围有差异。「未检出」表示可用记录中没有匹配的增益，不能据此断定玩家没吃。战前推定会单独标记，记录不足不计为缺失。回放依赖日志中的坐标，三维高度由地形估算，部分单位使用替代模型。场景来源可查阅[深穴](ui/public/replay3d-forever-raids/barrow-deeps-provenance.json)和[海加尔峰](ui/public/replay3d-forever-raids/hyjal-summit-provenance.json)。

## 从录制到复盘

1. 在游戏设置中开启「高级战斗日志」。开打前输入 `/combatlog` 开始记录，结束后再输入一次停止。也可以按 [Easylog 说明](addons/README.md)将压缩包内的 `OpenLogsLogger` 文件夹放到对应客户端的 `Interface\AddOns`，用 `/easylog` 配置自动记录。
2. 点击「打开日志」或把文件拖入首页。无限服日志通常位于 `World of Warcraft\_forever_\Logs\WoWCombatLog*.txt`。正式服、泰坦时光服分别查看 `_retail_`、`_classic_titan_` 下的 `Logs`。
3. 选中首领的一场战斗，进入「总览」查看战前增益和主要冷却，或打开「战斗回放」。若显卡或驱动不支持 WebGL 2，可使用二维回放。
4. 对照 WCL 时，先确认双方选中相同场次、时段、目标与宠物归属。「全部战斗」合并多次尝试，WCL 的 `fight=last` 只选最后一场。更新后若旧记录异常，在最近日志中选择「重新解析」。

## 检查更新

打开 **设置 → 更新 → 立即检查**。即使关闭自动检查，也能手动查询。发现新版时可查看发行说明，有匹配的 Windows x64 安装包时可点击「下载安装包」。浏览器负责下载，安装由用户确认。

自动检查默认关闭。勾选「检查更新」后，程序会在启动时及运行期间每 30 分钟查询一次 [JovenCalme/OpenLogs Releases](https://github.com/JovenCalme/OpenLogs/releases)。稳定版跳过草稿和预发布版。检查失败时可重试或直接打开发行页。

## 本地构建

Windows x64 需要 MSVC C++ 构建工具、WebView2、Rust MSVC 工具链及 Node.js 22.18 或更高版本。以下命令在仓库根目录运行。仓库随附本版本的游戏数据，日常构建无需重新导出。

```powershell
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.129 --locked
npm ci
npm --prefix ui ci
npm run tauri dev
```

仅调试前端可用 `npm --prefix ui run dev`。运行 `npm --prefix ui test`、`npm --prefix ui run lint` 和 `cargo test --workspace --exclude openlogs --locked` 进行检查。运行 `npm run package:windows` 验证数据并在 `dist` 生成中文安装包。默认构建关闭 WCL 在线报告功能。

## 项目与许可

解析和分析引擎在 [crates](crates)，桌面容器在 [src-tauri](src-tauri)，界面在 [ui](ui)。游戏数据来自客户端导出和 [wago.tools](https://wago.tools)。缺失图标、中文提示和版本检查可能发起网络请求，详见[隐私说明](PRIVACY.md)。

Copyright 2026 Shaydera。OpenLogs 按 [AGPL-3.0-or-later](LICENSE) 分发，不提供担保。通过网络向他人提供修改版本时，须按许可提供对应源码。第三方组件保留各自许可。《魔兽世界》及相关游戏数据和图像归暴雪娱乐所有。本项目独立维护，与暴雪娱乐、Warcraft Logs 无隶属关系。
