local function Client(options)
    options = options or {}
    local env = setmetatable({ SlashCmdList = {}, OpenLogsLoggerDB = options.settings }, { __index = _G })
    env._G = env
    env.UIParent = { GetCenter = function() return 800, 450 end }
    local client = {
        env = env,
        attempts = {},
        messages = {},
        timers = {},
        kind = options.kind,
        map = options.map or 2981,
        difficulty = options.difficulty or 9,
        recording = options.recording or false,
        advanced = options.advanced or false,
    }

    local frame = { events = {} }
    function frame:RegisterEvent(event) self.events[event] = true end
    function frame:UnregisterEvent(event) self.events[event] = nil end
    function frame:SetScript(_, handler) self.handler = handler end

    local function Region()
        local region = {}
        function region:SetPoint(...) self.points = self.points or {}; table.insert(self.points, { ... }) end
        function region:ClearAllPoints() self.points = {} end
        function region:SetAllPoints(target) self.fill = target or true end
        function region:SetTexture(texture) self.texture = texture end
        function region:SetTexCoord(...) self.uv = { ... } end
        function region:SetVertexColor(...) self.color = { ... } end
        function region:SetSize(width, height) self.width, self.height = width, height end
        function region:SetWidth(width) self.width = width end
        function region:SetText(text) self.text = text end
        function region:GetStringWidth()
            local characters = self.text:gsub("[\128-\191]", "")
            return #characters * (options.characterWidth or 11)
        end
        function region:SetTextColor(...) self.color = { ... } end
        return region
    end

    local tooltip = {}
    function tooltip:SetOwner(owner, anchor) self.owner, self.anchor = owner, anchor end
    function tooltip:IsOwned(owner) return self.owner == owner end
    function tooltip:SetText(text) self.text = text end
    function tooltip:AddLine(text) self.hint = text end
    function tooltip:Show() self.visible = true end
    function tooltip:Hide() self.visible, self.owner = false, nil end
    env.GameTooltip = tooltip

    local button = Region()
    button.handlers, button.textures = {}, {}
    function button:RegisterForClicks(click) self.click = click end
    function button:RegisterForDrag(mouseButton) self.dragButton = mouseButton end
    function button:SetMovable(movable) self.movable = movable end
    function button:SetClampedToScreen(clamped) self.clamped = clamped end
    function button:StartMoving() self.isMoving = true end
    function button:StopMovingOrSizing() self.isMoving = false end
    function button:GetCenter() return self.centerX, self.centerY end
    function button:SetScript(event, handler) self.handlers[event] = handler end
    function button:CreateTexture()
        local texture = Region()
        table.insert(self.textures, texture)
        return texture
    end
    function button:CreateFontString()
        self.label = Region()
        return self.label
    end
    function button:Show() self.visible = true end
    function button:Hide() self.visible = false end
    client.button = button

    function client:Event(event, ...)
        assert(frame.events[event], "Unregistered event: " .. event)
        frame.handler(frame, event, ...)
    end

    function client:FlushTimers()
        local queued = self.timers
        self.timers = {}
        for _, timer in ipairs(queued) do
            if not timer.cancelled then
                timer.callback()
            end
        end
    end

    function client:Zone(kind, map)
        self.kind = kind
        self.map = map or self.map
        self:Event("ZONE_CHANGED_NEW_AREA")
        self:FlushTimers()
    end

    function client:ExternalRecording(value)
        self.recording = value
        self:Event("CHAT_LOGGING_CHANGED", 0, value)
    end

    function client:Command(command)
        env.SlashCmdList.EASYLOG(command)
        self:FlushTimers()
    end

    function client:Click()
        assert(button.visible, "The player cannot click a hidden button")
        button.handlers.OnMouseDown(button, "LeftButton")
        button.handlers.OnClick(button)
    end

    env.CreateFrame = function(kind) return kind == "Button" and button or frame end
    env.GetLocale = function() return options.locale or "zhCN" end
    env.print = function(message) table.insert(client.messages, message) end
    env.IsInInstance = function() return client.kind ~= nil, client.kind or "none" end
    env.GetInstanceInfo = function()
        return "Test instance", client.kind, client.difficulty, "Test difficulty", 5, 0, false, client.map
    end
    env.C_Timer = { NewTimer = function(delay, callback)
        local timer = { delay = delay, callback = callback }
        function timer:Cancel() self.cancelled = true end
        table.insert(client.timers, timer)
        return timer
    end }
    env.C_CVar = {
        GetCVarBool = function() return client.advanced end,
        SetCVar = function(name, value)
            assert(name == "advancedCombatLogging" and value == "1")
            if not options.rejectAdvanced then
                client.advanced = true
            end
        end,
    }
    env.C_ChatInfo = { IsLoggingCombat = function() return client.recording, client.advanced end }
    env.LoggingCombat = function(value)
        table.insert(client.attempts, { enabled = value, advanced = client.advanced })
        if not client.rejectWrite then
            client:ExternalRecording(value)
        end
        return client.recording
    end

    local localeModule = assert(loadfile("addons/OpenLogsLogger/Locale.lua"))
    local addon = assert(loadfile("addons/OpenLogsLogger/OpenLogsLogger.lua"))
    local buttonModule = assert(loadfile("addons/OpenLogsLogger/RecordingButton.lua"))
    local namespace = {}
    setfenv(localeModule, env)("OpenLogsLogger", namespace)
    setfenv(buttonModule, env)("OpenLogsLogger", namespace)
    setfenv(addon, env)("OpenLogsLogger", namespace)
    client:Event("ADDON_LOADED", "AnotherAddon")
    client:Event("ADDON_LOADED", "OpenLogsLogger")
    client:Event("PLAYER_ENTERING_WORLD", not options.reloading, options.reloading or false)
    return client
end

do
    local client = Client()
    client:FlushTimers()
    assert(#client.attempts == 0, "The open world should not be logged")
    client:Zone("raid")
    assert(client.recording and client.attempts[1].advanced, "Advanced logging must be set before starting")
    client.difficulty = 8
    client:Zone("party", 2923)
    assert(#client.attempts == 1, "Changing between eligible instances should preserve the log")
    client:Zone(nil)
    assert(#client.attempts == 2 and not client.recording, "The addon should stop its own log on exit")
end

do
    local client = Client({ kind = "raid", recording = true })
    client:FlushTimers()
    client:Zone(nil)
    client:Command("off")
    assert(#client.attempts == 0 and client.recording, "Manual or other addon recording must remain active")
end

do
    local client = Client({ kind = "party" })
    client:FlushTimers()
    client:ExternalRecording(false)
    client:Zone("party")
    assert(not client.recording and #client.attempts == 1, "Manual stop must persist in this instance")
    client:Command("on")
    assert(client.recording and #client.attempts == 2, "An explicit on command should clear the pause")
    client:ExternalRecording(false)
    client:ExternalRecording(true)
    client:Zone(nil)
    assert(client.recording and #client.attempts == 2, "Manual restart should release ownership")
end

do
    local client = Client({ kind = "party" })
    client:FlushTimers()
    client:ExternalRecording(false)
    client:Event("PLAYER_LOGOUT")
    local reloaded = Client({ kind = "party", reloading = true, settings = client.env.OpenLogsLoggerDB })
    reloaded:FlushTimers()
    assert(#reloaded.attempts == 0, "Reloading should preserve the manual pause")
    reloaded:Zone(nil)
    reloaded:Zone("party")
    assert(reloaded.recording, "The pause should clear on the next visit")
    reloaded:Event("PLAYER_LOGOUT")
    local active = Client({ kind = "party", recording = true, reloading = true, settings = reloaded.env.OpenLogsLoggerDB })
    active:FlushTimers()
    active:Zone(nil)
    assert(#active.attempts == 1 and not active.recording, "Reloading should preserve owned recording")
end

do
    local client = Client({ kind = "raid" })
    client:Event("ZONE_CHANGED_NEW_AREA")
    client.rejectWrite = true
    client:FlushTimers()
    assert(#client.attempts == 1 and not client.recording and #client.messages == 0)
    assert(client.timers[1].delay > 10, "Rate-limited writes should retry with a delay")
    client.rejectWrite = false
    client:FlushTimers()
    assert(#client.attempts == 2 and client.recording, "The retry should verify actual recording")
    client.rejectWrite = true
    client:Zone(nil)
    client.rejectWrite = false
    client:FlushTimers()
    assert(#client.attempts == 4 and not client.recording, "Stop failures should retain ownership for the retry")
end

do
    local client = Client({ kind = "arena" })
    client:FlushTimers()
    client:Command("dungeons off")
    client:Zone("party")
    assert(#client.attempts == 0, "Dungeons should obey their own switch")
    client:Command("advanced off")
    client:Zone("raid")
    assert(client.recording and not client.attempts[1].advanced, "The advanced flag should obey its own switch")
    client:Command("raids off")
    assert(not client.recording, "Turning off the current category should stop owned recording")
end

do
    local client = Client({ kind = "raid", rejectAdvanced = true })
    client:FlushTimers()
    assert(client.recording and not client.attempts[1].advanced and #client.messages == 2,
        "A rejected advanced mode should be reported while keeping the basic log")
end

do
    local client = Client()
    client:FlushTimers()
    assert(client.env.SLASH_EASYLOG1 == "/easylog" and client.env.SLASH_EASYLOG2 == "/openlogs")
    assert(not client.button.visible, "The recording button should be hidden in the open world")
    client:Zone("raid")
    assert(client.button.visible and client.button.label.text == "录制中")
    client.button.handlers.OnEnter()
    assert(client.env.GameTooltip.text == "点击停止录制")
    client:Click()
    assert(not client.recording and client.button.label.text == "开始录制")
    assert(client.env.GameTooltip.text == "点击开始录制", "The tooltip should refresh after clicking")
    client:Zone("raid")
    assert(#client.attempts == 2, "A click to stop should pause automatic recording in this instance")
    client:Zone(nil)
    assert(not client.button.visible and not client.env.GameTooltip.visible)
    client:Zone("party")
    assert(client.recording and client.button.label.text == "录制中")
end

do
    local client = Client({ kind = "party", settings = { enabled = false } })
    client:FlushTimers()
    assert(client.button.visible and client.button.label.text == "开始录制")
    client:Click()
    assert(client.attempts[1].advanced and client.recording)
    client:Zone("party")
    assert(client.recording and #client.attempts == 1, "A manually started run should ignore the auto setting")
    client:Event("PLAYER_LOGOUT")
    local reloaded = Client({ kind = "party", reloading = true, recording = true, settings = client.env.OpenLogsLoggerDB })
    reloaded:FlushTimers()
    assert(reloaded.recording and #reloaded.attempts == 0)
    reloaded:Zone(nil)
    assert(not reloaded.recording and not reloaded.button.visible)
end

do
    local client = Client({ kind = "raid", recording = true })
    client:FlushTimers()
    client.rejectWrite = true
    client:Click()
    assert(client.button.label.text == "录制中", "A failed stop must keep the confirmed recording state")
    client.rejectWrite = false
    client:ExternalRecording(false)
    assert(client.button.label.text == "开始录制", "External stops should update the button immediately")
    client:ExternalRecording(true)
    assert(client.button.label.text == "录制中", "External starts should update the button immediately")
    client:Click()
    assert(not client.recording, "An explicit click can stop a recording started elsewhere")
end

do
    local client = Client({ kind = "party", characterWidth = 15 })
    client:FlushTimers()
    local button = client.button
    local point = button.points[1]
    assert(point[1] == "CENTER" and point[2] == client.env.UIParent and point[3] == "CENTER")
    assert(point[4] == 0 and point[5] == 0, "A new character's button should start at screen center")
    assert(button.movable and button.clamped and button.dragButton == "LeftButton")
    assert(button.width == 97, "The button must make room for the full label and larger idle indicator")
    assert(button.textures[4].width == 11 and button.textures[4].height == 11,
        "The recording stop symbol should match the idle indicator size")

    button.handlers.OnMouseDown(button, "LeftButton")
    button.handlers.OnDragStart(button)
    assert(button.isMoving)
    button.centerX, button.centerY = 960, 515
    button.handlers.OnDragStop(button)
    button.handlers.OnClick(button)
    assert(not button.isMoving and client.recording and #client.attempts == 1,
        "Dragging should never toggle recording")
    local position = client.env.OpenLogsLoggerDB.buttonPosition
    assert(position.x == 160 and position.y == 65)

    client:Event("PLAYER_LOGOUT")
    local reloaded = Client({ kind = "party", recording = true, reloading = true, settings = client.env.OpenLogsLoggerDB })
    reloaded:FlushTimers()
    local restored = reloaded.button.points[1]
    assert(restored[4] == 160 and restored[5] == 65, "Reload should restore the dragged position")
    reloaded:Click()
    assert(not reloaded.recording, "An ordinary click should still toggle recording")
    assert(reloaded.button.textures[4].width == 11, "The idle state should use the larger indicator")
end

do
    for _, locale in ipairs({ "enUS", "frFR" }) do
        local client = Client({ locale = locale, kind = "party", settings = { enabled = false } })
        client:FlushTimers()
        local button, tooltip = client.button, client.env.GameTooltip
        assert(button.label.text == "Start Recording")
        local width = button.width
        assert(width >= button.label:GetStringWidth() + 37, "The button should fit the English label")
        button.handlers.OnEnter()
        assert(tooltip.text == "Click to start recording" and tooltip.hint == "Hold the left mouse button to drag")
        client:Click()
        assert(client.recording and button.label.text == "Recording" and button.width == width)
        assert(tooltip.text == "Click to stop recording")
        client:Command("status")
        assert(client.messages[#client.messages]:find("Recording an advanced combat log (started by Easylog).", 1, true))
        local messageCount = #client.messages
        client:Command("invalid")
        assert(client.messages[messageCount + 1]:find("Usage: /easylog", 1, true))
        client:Click()
        client:Command("status")
        assert(client.messages[#client.messages]:find("Auto logging is paused in this instance.", 1, true))
    end
end

do
    local client = Client({ locale = "zhTW", kind = "raid" })
    client:FlushTimers()
    assert(client.button.label.text == "錄製中")
    assert(client.messages[1]:find("進階戰鬥記錄已開啟。", 1, true))
    client:Click()
    assert(client.button.label.text == "開始錄製")
end

do
    local client = Client()
    client:FlushTimers()
    client:Command("party off")
    client:Zone("party")
    assert(not client.recording and #client.attempts == 0)
    client:Zone("raid")
    assert(client.recording, "Turning dungeons off must leave raid logging enabled")
    client:Command("团队 关")
    assert(not client.recording and client.env.OpenLogsLoggerDB.raids == false)
    client:Command("小队 开")
    assert(not client.recording, "Turning dungeons on must leave raid logging disabled")
    client:Zone("party")
    assert(client.recording and client.env.OpenLogsLoggerDB.dungeons == true)
    client:Command("raid")
    local status = client.messages[#client.messages - 1]
    assert(status:find("团队副本 关 · 小队副本 开", 1, true))
    client:Command("raid on")
    client:Command("小隊 關")
    assert(not client.recording and client.env.OpenLogsLoggerDB.raids == true)
end

do
    local client = Client()
    client:FlushTimers()
    client:Command("")
    local output = table.concat(client.messages, "\n")
    for _, command in ipairs({ "status", "help", "on", "off", "p", "r", "a" }) do
        assert(output:find("/easylog " .. command .. "%f[%W]"), "Missing command in help: " .. command)
    end
    assert(output:find("当前未记录战斗日志。", 1, true))
    assert(#client.attempts == 0)

    local db = client.env.OpenLogsLoggerDB
    client:Command("P")
    assert(db.dungeons == false and db.raids == nil)
    client:Command("p")
    assert(db.dungeons == true)
    client:Command("p off")
    client:Command("p off")
    assert(db.dungeons == false)
    client:Command("r")
    assert(db.raids == false)
    client:Command("a")
    assert(db.advanced == false)
    client:Command("a on")
    assert(db.advanced == true)
    assert(#client.attempts == 0, "Settings commands should not start logging outside instances")
end

print("Easylog: 15 scenarios passed")
