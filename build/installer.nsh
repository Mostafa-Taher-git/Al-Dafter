; Permanent cross-drive Windows NSIS update fix for AL-Dafter.
;
; electron-builder's default `un.atomicRMDir` renames every file from `$INSTDIR`
; into `$PLUGINSDIR\old-install` (which lives under %TEMP% on C:\). On Windows,
; Win32 MoveFile / NSIS `Rename` cannot move files across volumes (for example
; installing to D:\ or T:\ while %TEMP% is on C:\), which makes the updater
; falsely report "AL-Dafter cannot be closed" even after the app has exited.
;
; This macro validates file availability with a same-volume rename check inside
; `$INSTDIR` before removing the previous installation files cleanly.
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
