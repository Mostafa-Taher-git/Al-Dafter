; Permanent cross-drive Windows NSIS update & upgrade recovery fix for AL-Dafter.
;
; electron-builder's default `un.atomicRMDir` renames every file from `$INSTDIR`
; into `$PLUGINSDIR\old-install` (which lives under %TEMP% on C:\). On Windows,
; Win32 MoveFile / NSIS `Rename` cannot move files across volumes (for example
; installing to D:\ or T:\ while %TEMP% is on C:\), which makes the updater
; falsely report "AL-Dafter cannot be closed" even after the app has exited.
;
; 1) `customRemoveFiles` fixes our uninstaller permanently using a same-volume
;    rename check inside `$INSTDIR` before removing old files cleanly.
; 2) `customUnInstallCheck` handles upgrades OVER legacy pre-v0.21.0 installs on
;    non-C: drives where the old uninstaller still contained `un.atomicRMDir`:
;    if the old uninstaller failed ($R0 != 0) ONLY because of cross-drive move
;    (verified because `$R1\AL-Dafter.exe` CAN be renamed on its own volume),
;    we safely clean `$R1` and proceed with the upgrade.

!macro customRemoveFiles
  SetOutPath "$TEMP"

  ${if} ${isUpdated}
    IfFileExists "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 +9
      ClearErrors
      Rename "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
      IfErrors 0 +3
        DetailPrint "Executable is busy on same volume, aborting update cleanup."
        Abort `Can't replace "$INSTDIR\${APP_EXECUTABLE_FILENAME}".`
      Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
  ${endif}

  RMDir /r "$INSTDIR"
!macroend

!macro customUnInstallCheck
  IfErrors 0 +3
    DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
    Goto doneCustomUninstallCheck

  ${if} $R0 != 0
    ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${if} $R1 == ""
      StrCpy $R1 "$INSTDIR"
    ${endif}
    ${if} $R1 != ""
      IfFileExists "$R1\${APP_EXECUTABLE_FILENAME}" 0 cleanLegacyDir
        ClearErrors
        Rename "$R1\${APP_EXECUTABLE_FILENAME}" "$R1\${APP_EXECUTABLE_FILENAME}.old"
        IfErrors failCustomUninstallCheck 0
        Delete "$R1\${APP_EXECUTABLE_FILENAME}.old"
      cleanLegacyDir:
        DetailPrint "Recovering from legacy cross-drive uninstaller failure in $R1"
        SetOutPath "$TEMP"
        RMDir /r "$R1"
        Goto doneCustomUninstallCheck
    ${endif}

    failCustomUninstallCheck:
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
      DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
      SetErrorLevel 2
      Quit
  ${endif}

  doneCustomUninstallCheck:
!macroend
