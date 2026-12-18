# Phone Deck

Your Android phone as a Stream Deck for this PC, over home Wi‑Fi. The buttons change to match the app in front (Chrome, VS Code, …).

## Start
- First time: `npm install`
- Start with Windows (hidden): `powershell -File install-startup.ps1` (undo: `-Remove`)
- Or by hand: `npm start`

## Connect the phone
1. On the PC open **http://localhost:8777/pc**. It shows a QR code and a PIN.
2. Scan the QR with the phone (same Wi‑Fi), type the PIN. The phone remembers it.
3. Chrome menu ⋮ → **Add to Home screen** to get an app icon.

To unpair every phone, delete `tokens.json` and restart.

## Using it
- **Tap** a button to send it. **Long-press** any button to edit it right away.
- **Swipe left/right** on the buttons to change page; tap **Auto** to follow the app in front again.
- **Folders** hold more buttons (and other folders). Tap to open, **Back** or the path at the top to leave. A folder can go back by itself after a button inside is pressed.
- **Edit** mode: tap a button to change it, drag to reorder, **＋** to add a button or folder, tap a page name to rename it or change its apps, **＋ Page** for a new page. Deleting shows **Undo**.
- **Record keys**: in the button editor, tap *Record keys from the PC keyboard* and press the combo on the PC.
- **Sliders** (full width): PC volume or laptop screen brightness, showing the real level. Tap the icon to mute.
- **Dials** (full width): drag left/right and each notch sends a key (or tap a side for one step). Good for zoom, seeking, undo/redo, an app's own volume keys.
- **Screens**: every page is split into screens of the grid you choose (⚙ → Grid, 2–6 across × 2–8 down). Swipe to the next screen, then to the next page; dots show where you are.
- **Groups and sizes**: in Edit mode, drop a button on the middle of another to group them (or into a folder); drop near an edge to reorder. Buttons and groups can be 1×1, wide, tall or big (2×2): the corner handle cycles sizes, or pick one in the editor.
- **Top bar**: hidden by default; pull down on the buttons to show it, push up (or wait 6 s) to hide.
- **Toggles**: buttons that remember on/off and light up when on; they can send different keys for on and off.
- **Quiet mode**: after 5 s without a touch, the header, tabs and dots fade to 10% (the first tap on them only wakes them).
- **⚙ Settings**: grid size, show or hide labels, keep the screen on, vibration, unpair.

## Buttons
Edit on the phone, or edit `config.json`. A slider is `{ "kind": "slider", "target": "volume" | "brightness" }`, a dial is `{ "kind": "dial", "left": "ctrl+-", "right": "ctrl+=" }`. (The helper can also do per-app volume, `"target": "app:Spotify"`, but on this PC Windows refuses it for every app, so the editor doesn't offer it.) A folder is `{ "label", "icon", "color", "folder": true, "autoBack": true, "buttons": [...] }`.
A page is chosen when its `apps` list holds the process name of the app in front (`chrome`, `Code`); the page with no apps is the fallback. The PC page shows the current process name, so you can add pages for other apps.

What a button does:
| Write | Does |
|---|---|
| `ctrl+shift+t` | a key combo |
| `ctrl+k s` | combos one after another (chords) |
| `type:hello` | types text |
| `open:https://…` / `open:notepad` | opens a link, file or app |
| `wait:200` | pauses 200 ms |
| `ctrl+l ; type:github.com ; enter` | several steps, joined by ` ; ` |

Key names: letters, digits, `f1`–`f24`, `enter esc tab space backspace delete home end pgup pgdn left right up down`, `ctrl shift alt win`, `playpause next prev mute volup voldown`, and `= - ` / \ [ ] ; ' , .` (write `plus` for +).

## Notes
- Icons are [Lucide](https://lucide.dev) (ISC licence), served from node_modules/lucide-static. In a button, `"icon"` is a Lucide name (`heart`) or an emoji.
- Only phones on your home network (private IP addresses) are answered, and each needs the PIN once. Five wrong PINs and the PIN changes.
- Keys can't reach apps running as administrator unless Phone Deck runs as administrator too.
- Port: 8777 (set `PORT` to change).

## Tray icon

Phone Deck lives in the system tray (a 2×2 keypad: coloured when running, grey when stopped).
Double-click it to open the pairing page. Right-click for **Pair a phone**, **Stop/Start**,
**Restart**, **Start with Windows**, **Open log**, **Open folder** and **Quit** (stops the server too).
If the icon is hidden, it's in the ^ overflow area: drag it onto the taskbar to keep it visible.
To start it by hand, run `start-hidden.vbs`.

## Installer (to share it)

`installer\build.ps1` builds `dist\PhoneDeckSetup.exe` (about 41 MB) with IExpress, which comes with Windows.
It bundles Node, so the other PC needs nothing else. The installer:
- installs for the current user in `%LOCALAPPDATA%\Programs\Phone Deck` (no admin)
- adds Start menu and Start with Windows shortcuts and an Apps & features entry (uninstall asks whether to keep your buttons)
- keeps layout, pairings and logs in `%APPDATA%\Phone Deck`, starting from `config.default.json`
- starts the tray icon and opens the pairing page

It is not code-signed: SmartScreen shows "Windows protected your PC". Choose **More info → Run anyway**.
Windows may also ask once to allow Node on private networks: choose **Allow**.

## Mac version

The same server and phone page run on macOS: `helper-mac.js` replaces `helper.ps1` and uses tools that come with macOS
(System Events for keys and typing, `lsappinfo` for the app in front, AppleScript for volume).
New installs on a Mac start from `config.default.mac.json` (⌘ shortcuts; Chrome is matched as "Google Chrome").

**Build** (on a Mac with Xcode Command Line Tools): `bash mac/build-mac.sh` → `dist-mac/PhoneDeck.dmg`.
It bundles a universal Node, a small menu bar app (`mac/PhoneDeck.swift`: Pair, Stop/Start, Restart, Start at login,
log, data folder, Privacy settings, Quit) and keeps your data in `~/Library/Application Support/Phone Deck`.

**First run:** it's ad-hoc signed, not notarized, so right-click the app → **Open** the first time.
Allow it in **System Settings → Privacy & Security → Accessibility** (and Automation for System Events) so it can send keys,
and allow incoming network connections.

**Not on Mac yet:** brightness and per-app volume sliders (they show "not available"), and recording a shortcut by pressing it
(type it instead, e.g. `cmd+shift+t`). The Mac version has not been run on a real Mac yet.
