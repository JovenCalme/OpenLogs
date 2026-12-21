# Privacy · OpenLogs 黑科研专版

The Windows release from [JovenCalme/OpenLogs](https://github.com/JovenCalme/OpenLogs) analyses local combat logs on your computer without a login or an upload. It does not collect usage analytics. The optional Warcraft Logs report interface is disabled in this release. The [upstream website](https://openlogs.gg/privacy.html) has a separate privacy notice.

## Desktop app

**Your combat logs.** The app reads a log directly from your disk and analyses it on your device. The log is never sent anywhere. Logs contain the character names of everyone in your group; they stay on your device as well.

**What is stored on your device.** The app keeps the same data as the web app, in its own browser storage:

| What | Kept until |
|---|---|
| Settings: theme, UI size, report and replay options, saved time ranges, the update check and the version of the last update notice you closed | You change or delete them |
| The index of each opened log, so it opens again without being read twice; it contains the character names from that log | The 20 most recently used are kept, older ones are removed |
| The recent list: file name, size, zone, start time, number of pulls and when you opened it, and a handle that lets the app reopen the file | The 12 most recent are kept |

None of it leaves your device. Removing a log from the recent list deletes its entry and its index. A log whose file the app no longer finds leaves the recent list, and its index is removed once it is no longer among the 20 most recently used. The same goes for the old index of a log that changed on disk and got a new one when you opened it again. To delete everything, delete the folder `%LOCALAPPDATA%\gg.openlogs.desktop` and, if it exists, `%APPDATA%\gg.openlogs.desktop`, which earlier versions used.

**Game images.** The desktop app uses bundled equipment, talent and spell icons first. When an icon is unavailable, it can request the image from Blizzard (`render.worldofwarcraft.com`), then from Wowhead (`wow.zamimg.com`). Some boss portraits and maps also load from Wowhead. Image requests include the image path, IP address and browser details. See the [Blizzard privacy policy](https://www.blizzard.com/legal/privacy-policy) and [Wowhead privacy policy](https://www.wowhead.com/privacy). Offline, icons without a local image fall back to initials.

**Chinese tooltips.** Hovering over supported items, talents or spells can request a Chinese tooltip from Wowhead (`nether.wowhead.com`). Requests can include client type, language, spell or item ID, item level, bonuses, enchantments and gems. They do not include log files or player names. If the request fails, the app uses available local data. The [Wowhead privacy policy](https://www.wowhead.com/privacy) applies to those requests.

**Retail and Forever talent references.** When you open a Retail or Forever talent comparison, the desktop app downloads a single public data file from `raw.githubusercontent.com`, with `api.github.com` as a fallback. A successful check is cached locally for 24 hours. You can also refresh manually. Each edition has a separate file shared by all players, specializations and encounters. GitHub receives your IP address and ordinary request metadata. OpenLogs sends no log data or player names and does not connect to Archon automatically. Choosing a Retail source link opens Archon in your browser. The last verified snapshot stays in local storage until replaced or cleared.

**Update checks.** A manual check requests this fork’s public release list from `api.github.com`. Automatic checks are off by default. If enabled, they run at startup and every 30 minutes. GitHub receives your IP address and ordinary request metadata. The app compares versions locally. Opening a release or downloading its installer uses your browser. See [GitHub’s privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

**External links and runtime.** Following a link opens the destination in your browser, where that service’s privacy policy applies. Microsoft WebView2 can also make its own requests for features such as SmartScreen and runtime updates. See the [Microsoft privacy statement](https://privacy.microsoft.com/privacystatement).

## Your own builds

A build that enables online reports, changes image providers or hosts the web interface can have different network behavior. Review the configuration and publish a privacy notice for your deployment. The website build takes its privacy link from `VITE_PRIVACY_URL`.

Last updated 19 December 2026
