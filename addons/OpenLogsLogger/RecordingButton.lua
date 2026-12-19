local addonName, addon = ...
local text = addon.Text
local shapes = "Interface\\AddOns\\" .. addonName .. "\\RecordingShapes.tga"
local minWidth = 76
local indicatorSize = 11
local indicatorGap = 6
local horizontalPadding = 10

local function SetPill(texture)
    texture:SetTexture(shapes)
    texture:SetTexCoord(4 / 256, 156 / 256, 4 / 128, 52 / 128)
end

function addon.CreateRecordingButton(onClick, settings)
    local button = CreateFrame("Button", nil, UIParent)
    button:SetSize(minWidth, 24)
    local saved = settings.buttonPosition
    local hasPosition = type(saved) == "table" and type(saved.x) == "number" and type(saved.y) == "number"
    button:SetPoint("CENTER", UIParent, "CENTER", hasPosition and saved.x or 0, hasPosition and saved.y or 0)
    button:SetMovable(true)
    button:SetClampedToScreen(true)
    button:RegisterForClicks("LeftButtonUp")
    button:RegisterForDrag("LeftButton")

    local border = button:CreateTexture(nil, "BACKGROUND", nil, -1)
    border:SetAllPoints()
    SetPill(border)

    local surface = button:CreateTexture(nil, "BACKGROUND")
    surface:SetPoint("TOPLEFT", 1, -1)
    surface:SetPoint("BOTTOMRIGHT", -1, 1)
    SetPill(surface)

    local hover = button:CreateTexture(nil, "HIGHLIGHT")
    hover:SetAllPoints(surface)
    SetPill(hover)
    hover:SetVertexColor(1, 1, 1, 0.10)

    local indicator = button:CreateTexture(nil, "ARTWORK")
    indicator:SetSize(indicatorSize, indicatorSize)
    indicator:SetTexture(shapes)

    local label = button:CreateFontString(nil, "ARTWORK", "GameFontHighlightSmall")
    label:SetPoint("LEFT", indicator, "RIGHT", indicatorGap, 0)

    local recording
    local dragging
    local didDrag
    local function ShowTooltip()
        if dragging then
            return
        end
        GameTooltip:SetOwner(button, "ANCHOR_BOTTOMRIGHT")
        GameTooltip:SetText(recording and text.stopTooltip or text.startTooltip, 1, 1, 1)
        GameTooltip:AddLine(text.dragTooltip, 0.70, 0.74, 0.80)
        GameTooltip:Show()
    end

    local function HideTooltip()
        if GameTooltip:IsOwned(button) then
            GameTooltip:Hide()
        end
    end

    local function StopDragging(self)
        if not dragging then
            return
        end
        dragging = false
        self:StopMovingOrSizing()
        local x, y = self:GetCenter()
        local parentX, parentY = UIParent:GetCenter()
        x, y = x - parentX, y - parentY
        settings.buttonPosition = { x = x, y = y }
        self:ClearAllPoints()
        self:SetPoint("CENTER", UIParent, "CENTER", x, y)
    end

    button:SetScript("OnEnter", ShowTooltip)
    button:SetScript("OnLeave", HideTooltip)
    button:SetScript("OnMouseDown", function(_, mouseButton)
        if mouseButton == "LeftButton" then
            didDrag = false
        end
    end)
    button:SetScript("OnDragStart", function(self)
        dragging, didDrag = true, true
        HideTooltip()
        self:StartMoving()
    end)
    button:SetScript("OnDragStop", StopDragging)
    button:SetScript("OnClick", function()
        if not didDrag then
            onClick()
        end
    end)
    button:Hide()

    function button:UpdateRecording(visible, active)
        recording = active
        if not visible then
            StopDragging(self)
            self:Hide()
            HideTooltip()
            return
        end

        label:SetText(text.startRecording)
        local idleWidth = label:GetStringWidth()
        if recording then
            label:SetText(text.recording)
        end
        local contentWidth = label:GetStringWidth() + indicatorSize + indicatorGap
        local idleContentWidth = idleWidth + indicatorSize + indicatorGap
        local width = math.max(minWidth, math.ceil(math.max(idleContentWidth, contentWidth)) + 2 * horizontalPadding)
        self:SetWidth(width)
        indicator:ClearAllPoints()
        indicator:SetPoint("LEFT", math.floor((width - contentWidth) / 2), 0)
        if recording then
            border:SetVertexColor(0.57, 0.27, 0.28, 1)
            surface:SetVertexColor(0.18, 0.09, 0.11, 1)
            indicator:SetTexCoord(32 / 256, 48 / 256, 66 / 128, 82 / 128)
            indicator:SetVertexColor(1, 0.50, 0.48)
            label:SetTextColor(1, 0.88, 0.88)
        else
            border:SetVertexColor(0.68, 0.51, 0.31, 1)
            surface:SetVertexColor(0.23, 0.17, 0.11, 1)
            indicator:SetTexCoord(4 / 256, 20 / 256, 66 / 128, 82 / 128)
            indicator:SetVertexColor(1, 0.76, 0.40)
            label:SetTextColor(1, 0.91, 0.77)
        end
        self:Show()
        if GameTooltip:IsOwned(self) then
            ShowTooltip()
        end
    end

    return button
end
