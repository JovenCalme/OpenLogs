# Easylog

界面随客户端语言切换。简体中文客户端显示简体，繁体中文客户端显示繁体，其他语言客户端显示英文。

将 ZIP 内的 `OpenLogsLogger` 文件夹放进游戏安装目录对应客户端的 `Interface\AddOns`。正式服使用 `_retail_`，无限服使用 `_forever_`，泰坦时光服使用 `_classic_titan_`。进入游戏后启用 Easylog。旧版可直接覆盖，以保留角色设置。插件生成的 `Logs\WoWCombatLog*.txt` 可以直接交给 OpenLogs 分析。

进入团本或地下城后，屏幕中央会显示「开始录制」或「录制中」。左键单击开始或停止，按住左键可拖动，位置按角色保存。离开副本后按钮自动隐藏。点击开始只影响当前副本，即使已关闭自动记录也能使用。点击停止后会暂停当前副本的自动录制，点击开始即可恢复。

默认进入团本和地下城时录制，包括正式服大秘境。开录前自动开启「高级战斗日志」。离开时，Easylog 只自动停止自己开启的录制。已有的手动录制或其他插件开启的录制，可以在副本内通过按钮显式停止。

| 游戏命令 | 用途 |
| --- | --- |
| `/easylog` | 查看当前状态及全部命令 |
| `/easylog status` 或 `/easylog help` | 只看状态或只看命令 |
| `/easylog on` 或 `/easylog off` | 开关自动记录 |
| `/easylog p` | 切换小队副本自动记录 |
| `/easylog r` | 切换团队副本自动记录 |
| `/easylog a` | 切换是否自动启用高级日志。关闭这项时沿用游戏设置 |

可在 `p`、`r`、`a` 后加 `on` 或 `off` 明确指定开关，例如 `/easylog p off`。旧写法 `party`、`dungeons`、`raid`、`raids`、`advanced` 和中文设置命令也可以使用。`/openlogs` 是 `/easylog` 的别名。

## English quick start

Extract the `OpenLogsLogger` folder to your client's `Interface\AddOns` directory. Overwriting an older version keeps your character settings. Easylog uses your client language and falls back to English.

Easylog starts advanced combat logging when you enter a raid or dungeon, including Retail Mythic+. The button appears at the center of the screen on first use. Click **Start Recording** or **Recording** to toggle logging, or hold the left mouse button to drag it. Its position is saved per character. Stopping manually pauses auto logging until you leave the instance or click **Start Recording** again.

Type `/easylog` for your current status and the command list. Use `/easylog on` or `/easylog off` for the main switch. Use `/easylog p` for dungeons, `/easylog r` for raids, and `/easylog a` for advanced logging. Each shortcut toggles its setting. Add `on` or `off` to set it explicitly. The game saves the log in its local `Logs` folder.

## STT AutoLogging 的实现

本机安装的 STT AutoLogging 261113.2 由 STT 主插件管理配置和生命周期。它监听进入世界、区域切换和大秘境开始，将短时间内的事件合并成一次 1.5 秒后的检查。检查时先判断 `raid` 或 `party`，再按正式服难度 ID 匹配配置。默认记录英雄团本、史诗团本和大秘境。开始前设置 `advancedCombatLogging`，通过 `LoggingCombat(true)` 开录，离开时用内存标记判断这次录制是否由它开启。

Easylog 保留进出副本驱动的流程，按副本类型覆盖正式服、无限服和泰坦时光服，设置按角色保存。插件读取 `C_ChatInfo.IsLoggingCombat()` 确认启停结果，自动切换失败时稍后重试一次。它通过日志状态事件识别手动停止，并在 `/reload` 时恢复上一界面会话的录制归属和暂停状态。

已按正式服 12.1.7.71401、无限服 1.60.1.71346 和国服泰坦时光服 3.80.2.71312 核对接口与 TOC。可在仓库根目录用 `lua addons/tests/OpenLogsLoggerTest.lua` 运行录制状态测试。
