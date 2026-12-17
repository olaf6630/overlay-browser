; Included by electron-builder in the NSIS installer and uninstaller.

; Start at login (see loginItem in platform/win32.js): the uninstaller
; removes the app's value from the user's Run key, and the one Windows keeps
; for it in StartupApproved (on or off in Task Manager). Not when the
; uninstaller runs for an update: the new version keeps starting at login.
; The name is LOGIN_ITEM_NAME of platform/login-item.js.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "it.fdg.overlay-browser"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "it.fdg.overlay-browser"
  ${endIf}
!macroend
