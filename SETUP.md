# Manor Analytics on Windows

Unofficial single-player beta for Steam build 26185246, UE4SS 4.0.0 and Node.js 24. Keep the game closed during file changes. This companion reads game data and keeps history locally. Make gameplay decisions in the game.

## Before changing files

1. In Steam, browse the installed files for Manor Lords. Locate `ManorLords\Binaries\Win64` and check the build ID in the same library's `steamapps\appmanifest_1363080.acf`. Stop on a different build pending compatibility review.
2. Exit the game and check Task Manager for `ManorLords-Win64-Shipping.exe`. Copy Win64 and both `SaveGames` and `Config` under `%LOCALAPPDATA%\ManorLords\Saved` to a new private folder. Compare relative file lists and SHA-256 hashes with Get-FileHash. Stop on any difference. Repeat before each change, including removal.
3. Inventory existing loaders, mod folders, enable markers and `ue4ss\Mods\mods.txt`. Stop if ownership or compatibility is unclear. Keep the original inventory and backups outside the game.

## Install and check

1. With an existing matching UE4SS installation, skip extraction. On clean Win64 use the official UE4SS v4.0.0 release archive only after verifying SHA-256 `251ad0d1381a241750e036f5918cbf2b5d7ec58ebc608cb2dd09d459d0c81e45`. Extract `dwmapi.dll` and `ue4ss` into Win64. For an isolated clean trial, preserve the stock mods.txt separately and replace its contents with `ManorAnalytics : 1`.
2. On a shared loader, add that single line before Keybinds or append if absent. Preserve every other entry and marker. Stop on a duplicate entry or folder. Copy the project's ManorAnalytics folder into ue4ss\Mods. Verify enabled.txt and compare Scripts\main.lua hashes.
3. From the project root run `npm.cmd ci --prefix dashboard --ignore-scripts`. Close any previous dashboard server. For a rehearsal set MANOR_ANALYTICS_HISTORY to a new absolute SQLite filename in a writable private folder outside the game. Run `.\Start-ManorAnalytics.cmd` from the same shell.
4. Start through Steam. Check the ManorAnalytics entry in ue4ss\UE4SS.log and open http://127.0.0.1:47641/. Expect Waiting for game at the menu. Load a control save, pause, press F5 in the browser and open Diagnostics. Verify the region and date, fresh Saved\manor-analytics.json timestamps, mine checks and the second mod's startup log if applicable.

If exports stop, compare timestamps and check the loader log before reinstalling. If diagnostics report partial compatibility, record affected IDs and avoid relying on those readings. Preview the diagnostic report before sharing. Keep raw exports, saves, paths, logs and history private.

### Isolated launcher check

To try the launcher without reading a real save, use a fresh PowerShell window in the project root. Choose a free port. An existing dashboard on that port will be reused with its original settings.

```powershell
$trial = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ([guid]::NewGuid().ToString()))
$env:MANOR_ANALYTICS_PORT = '48673'
$env:MANOR_ANALYTICS_HISTORY = Join-Path $trial.FullName 'trial.sqlite'
$env:MANOR_ANALYTICS_EXPORT = Join-Path $trial.FullName 'sample.json'
$env:MANOR_ANALYTICS_SAVES = (New-Item -ItemType Directory -Path (Join-Path $trial.FullName 'SaveGames')).FullName
.\Start-ManorAnalytics.cmd
```

Open Diagnostics at http://127.0.0.1:48673/. Expect Waiting for game. Reopening the launcher should reuse the same server. To finish, identify the listening process with `Get-NetTCPConnection -LocalPort 48673 -State Listen` and verify its PID and server.mjs command line in Task Manager before ending that test process. Close the test shell. Use a new shell for normal play.

## Disable and remove

Exit and repeat the backup check. Set the entry to 0 and move the mod's enabled.txt outside Win64. Relaunch and verify the export timestamp stops advancing. Exit and back up again. Move only ManorAnalytics out of Mods and remove only its line. Preserve unrelated edits. Remove loader files only for a verified clean installation where you added both and no other mod depends on them. Compare against the original inventory, launch again and check other mods. Keep history and saves. Never restore binaries over a newer game build.
