local addonName, addon = ...
local text = addon.Text
local advancedCVar = "advancedCombatLogging"
local zoneDelay = 0.75
local retryDelay = 10.5
local shortOptions = { p = "dungeons", r = "raids", a = "advanced" }
local optionKeys = {
    party = "dungeons", dungeons = "dungeons", ["小队"] = "dungeons", ["小隊"] = "dungeons",
    raid = "raids", raids = "raids", ["团队"] = "raids", ["團隊"] = "raids",
    advanced = "advanced",
}
local optionValues = { on = true, off = false, ["开"] = true, ["关"] = false, ["開"] = true, ["關"] = false }

local frame = CreateFrame("Frame")
local settings
local recordingButton
local timer
local ownsRecording = false
local lastRecording
local pausedInstance
local manualInstance
local changingRecording = false

local function Message(text)
    print("|cffffa641Easylog|r " .. text)
end

local function CurrentInstance()
    local inInstance, kind = IsInInstance()
    if not inInstance or (kind ~= "raid" and kind ~= "party") then
        return nil
    end

    local name, _, difficulty, _, _, _, _, mapID = GetInstanceInfo()
    return kind .. ":" .. tostring(mapID or name) .. ":" .. tostring(difficulty), kind
end

local function ObserveRecording(instance)
    local recording, advanced = C_ChatInfo.IsLoggingCombat()
    if not changingRecording then
        if lastRecording and not recording then
            ownsRecording = false
            manualInstance = nil
            pausedInstance = instance
        end
        lastRecording = recording
    end
    return recording, advanced
end

local function RefreshButton()
    local instance = CurrentInstance()
    local recording = C_ChatInfo.IsLoggingCombat()
    recordingButton:UpdateRecording(instance ~= nil, recording)
end

local function SetRecording(enabled)
    if enabled and settings.advanced ~= false and not C_CVar.GetCVarBool(advancedCVar) then
        pcall(C_CVar.SetCVar, advancedCVar, "1")
    end

    changingRecording = true
    -- This legacy global is also the setter used by Blizzard's /combatlog command.
    pcall(_G.LoggingCombat, enabled)
    changingRecording = false

    local active, advanced = C_ChatInfo.IsLoggingCombat()
    lastRecording = active
    if active ~= enabled then
        return false
    end

    ownsRecording = enabled
    if enabled then
        Message(advanced and text.advancedStarted or text.started)
        if settings.advanced ~= false and not advanced then
            Message(text.advancedUnavailable)
        end
    else
        Message(text.stopped)
    end
    return true
end

local function CancelTimer()
    if timer then
        timer:Cancel()
        timer = nil
    end
end

local function ToggleRecording()
    local instance = CurrentInstance()
    if not instance then
        RefreshButton()
        return
    end

    local recording = ObserveRecording(instance)
    if SetRecording(not recording) then
        CancelTimer()
        manualInstance = not recording and instance or nil
        pausedInstance = recording and instance or nil
    else
        Message(text.toggleFailed)
    end
    RefreshButton()
end

local Reconcile
local function Schedule(delay, canRetry)
    CancelTimer()
    timer = C_Timer.NewTimer(delay, function()
        timer = nil
        Reconcile(canRetry)
        RefreshButton()
    end)
end

Reconcile = function(canRetry)
    local instance, kind = CurrentInstance()
    local recording = ObserveRecording(instance)
    if instance ~= pausedInstance then
        pausedInstance = nil
    end
    if instance ~= manualInstance then
        manualInstance = nil
    end

    local autoRecord = settings.enabled ~= false and (
        kind == "raid" and settings.raids ~= false or kind == "party" and settings.dungeons ~= false)
    local shouldRecord = manualInstance ~= nil or autoRecord
    local starting = shouldRecord and not recording and not pausedInstance
    local stopping = not shouldRecord and recording and ownsRecording
    if not starting and not stopping then
        return
    end

    if SetRecording(starting) then
        return
    elseif canRetry then
        Schedule(retryDelay, false)
    else
        Message(starting and text.startFailed or text.stopFailed)
    end
end

local function ToggleText(value)
    return value and text.on or text.off
end

local function PrintStatus()
    local instance = CurrentInstance()
    local active, advanced = ObserveRecording(instance)
    Message(string.format(text.statusSettings,
        ToggleText(settings.enabled ~= false), ToggleText(settings.raids ~= false),
        ToggleText(settings.dungeons ~= false), ToggleText(settings.advanced ~= false)
    ))
    if active then
        Message(string.format(text.statusRecording,
            advanced and text.advancedActive or text.basicActive,
            ownsRecording and text.ownedRecording or text.externalRecording))
    elseif instance and instance == pausedInstance then
        Message(text.paused)
    else
        Message(text.inactive)
    end
end

local function PrintHelp()
    for _, line in ipairs(text.help) do
        Message(line)
    end
end

local function OnCommand(input)
    local command, value = string.match(string.lower(input), "^%s*(%S*)%s*(%S*)%s*$")
    local shortKey = shortOptions[command]
    local optionKey = shortKey or optionKeys[command]
    local optionValue = optionValues[value]
    if shortKey and value == "" then
        optionValue = settings[shortKey] == false
    end

    if command == "" then
        PrintStatus()
        PrintHelp()
    elseif command == "status" and value == "" then
        PrintStatus()
    elseif (command == "on" or command == "off") and value == "" then
        settings.enabled = command == "on"
        if settings.enabled then
            ObserveRecording(CurrentInstance())
            pausedInstance = nil
        else
            manualInstance = nil
        end
        Schedule(0, true)
        Message(settings.enabled and text.autoEnabled or text.autoDisabled)
    elseif optionKey and optionValue ~= nil then
        settings[optionKey] = optionValue
        Schedule(0, true)
        PrintStatus()
    elseif optionKey and value == "" then
        PrintStatus()
    else
        PrintHelp()
    end
end

frame:RegisterEvent("ADDON_LOADED")
frame:SetScript("OnEvent", function(self, event, ...)
    if event == "ADDON_LOADED" then
        if ... ~= addonName then
            return
        end
        OpenLogsLoggerDB = type(OpenLogsLoggerDB) == "table" and OpenLogsLoggerDB or {}
        settings = OpenLogsLoggerDB
        self:UnregisterEvent(event)
        self:RegisterEvent("PLAYER_ENTERING_WORLD")
        self:RegisterEvent("ZONE_CHANGED_NEW_AREA")
        self:RegisterEvent("CHAT_LOGGING_CHANGED")
        self:RegisterEvent("PLAYER_LOGOUT")
        recordingButton = addon.CreateRecordingButton(ToggleRecording, settings)
        SLASH_EASYLOG1 = "/easylog"
        SLASH_EASYLOG2 = "/openlogs"
        SlashCmdList.EASYLOG = OnCommand
    elseif event == "PLAYER_ENTERING_WORLD" then
        local _, reloading = ...
        if reloading then
            lastRecording = C_ChatInfo.IsLoggingCombat()
            ownsRecording = lastRecording and settings.reloadOwner == true
            pausedInstance = settings.reloadPause
            manualInstance = ownsRecording and settings.reloadManual or nil
        end
        settings.reloadOwner = nil
        settings.reloadPause = nil
        settings.reloadManual = nil
        ObserveRecording(CurrentInstance())
        RefreshButton()
        Schedule(zoneDelay, true)
    elseif event == "PLAYER_LOGOUT" then
        settings.reloadOwner = ownsRecording and C_ChatInfo.IsLoggingCombat() or nil
        settings.reloadPause = pausedInstance
        settings.reloadManual = manualInstance
    elseif event == "CHAT_LOGGING_CHANGED" then
        ObserveRecording(CurrentInstance())
        RefreshButton()
    else
        Schedule(zoneDelay, true)
    end
end)
