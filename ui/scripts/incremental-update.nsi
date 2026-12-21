Unicode true
!include LogicLib.nsh
Name "OpenLogs incremental update"
OutFile "update.exe"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SilentInstall normal
InstallDir ""
Page instfiles
VIProductVersion "${NEW_VERSION}.0"
VIAddVersionKey "ProductName" "OpenLogs incremental update"
VIAddVersionKey "FileDescription" "OpenLogs incremental update"
VIAddVersionKey "ProductVersion" "${NEW_VERSION}"
VIAddVersionKey "FileVersion" "${NEW_VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright 2026 Shaydera"

Var TestMode

Function .onInit
  SetRegView 64
  StrCpy $TestMode "0"
  ${IfThen} $INSTDIR != "" ${|} StrCpy $TestMode "1" ${|}
  ${If} $TestMode == "0"
    ReadRegStr $INSTDIR HKCU "Software\openlogs\OpenLogs" ""
  ${EndIf}
  ${If} $INSTDIR == ""
    MessageBox MB_ICONSTOP "未找到 OpenLogs。请先运行完整安装包。" /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
FunctionEnd

Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "apply.ps1"
  File /r "payload"
  DetailPrint "Checking installed OpenLogs ${OLD_VERSION}"
  ClearErrors
  ExecWait '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\apply.ps1" -InstallDir "$INSTDIR" -PreviousVersion "${OLD_VERSION}" -NewVersion "${NEW_VERSION}"' $0
  ${If} ${Errors}
    StrCpy $0 1
  ${EndIf}
  ${If} $0 != 0
    FileOpen $1 "$PLUGINSDIR\error.txt" r
    FileReadUTF16LE $1 $2
    FileClose $1
    MessageBox MB_ICONSTOP "无法更新 OpenLogs。请关闭应用，核对当前版本和资源，或使用完整安装包。$\r$\n$2" /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
  ${If} $TestMode == "0"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OpenLogs" "DisplayVersion" "${NEW_VERSION}"
  ${EndIf}
  MessageBox MB_ICONINFORMATION "OpenLogs 已更新到 ${NEW_VERSION}。" /SD IDOK
SectionEnd
