<p align="center"><img src="brand/app-icon-1024.png" width="128" alt="Phone Deck logo"></p>

<h1 align="center">Phone Deck</h1>

<p align="center"><b>Turn your phone into a free Stream Deck.</b><br>
Big, colourful shortcut buttons on your phone that press keys on your PC, over your home Wi‑Fi.<br>
The buttons change to match the app you are using (Chrome, VS Code, Spotify, …).</p>

<p align="center"><a href="https://github.com/maximaker/phone-deck/releases/latest"><b>Download for Windows</b></a> · <a href="https://github.com/maximaker/phone-deck/releases/tag/mac-beta">Mac beta</a> · <a href="https://maximaker.github.io/phone-deck/">Website and demo</a></p>

- **No app to install on the phone:** open a web page, scan a QR code, done (Android; iPhone browsers work too).
- **Macros:** chain key combos, typed text, links, pauses, window switching, commands, web calls (Home Assistant, smart lights) and OBS scene/record/stream, built step by step on the phone.
- **Live buttons:** a clock, a countdown timer, a Pomodoro, how busy the PC is, what's playing, and whether your mic is muted.
- **Meeting mode:** when a Zoom, Teams, Meet or Discord call starts, the deck shows one big mic key (red while you can be heard) and the call's own keys.
- **Keep awake:** one tap stops the PC sleeping, for an hour or until you say so.
- **Ready-made pages** for Zoom, Teams, Google Meet, Discord, Photoshop, Figma, Premiere Pro, DaVinci Resolve, Word, Excel, PowerPoint and OBS.
- **Buttons, toggles, folders, sliders and dials:** volume, zoom, tab switching, seeking, undo/redo.
- **Your layout, your grid:** pick 2–6 × 2–10 buttons per screen (up to 12 × 10 on a tablet), drag to reorder, drop one on another to make a group.
- **Finds your PC again:** if the PC is off or its address changes, a status card says what to check, and **Find my PC** reconnects by name or by searching your Wi‑Fi, with no re-pairing.
- **Several PCs** from one phone: switch between them from the top bar.
- **Private:** works only on your home network, each phone pairs once with a PIN, and you can see and remove paired phones on the PC. Two things go to the internet: a check for new versions on GitHub and, if you add the weather, the position of the town you picked (to [Open-Meteo](https://open-meteo.com)).
- **Free and open source.** Windows today; there is also a [Mac beta](https://github.com/maximaker/phone-deck/releases/tag/mac-beta).

## Install (Windows)
1. Download **PhoneDeckSetup.exe** from the [latest release](https://github.com/maximaker/phone-deck/releases/latest) and run it.
   It is not code-signed, so Windows may say "Windows protected your PC": choose **More info → Run anyway**.
2. Click **Install**. When the QR code shows, scan it with your phone (same Wi‑Fi) and type the PIN.
3. If Windows asks to allow it on your network, choose **Allow** (private networks).

Phone Deck then lives in the tray by the clock: right-click it to pair another phone, stop, restart or quit.

## Run from source
- First time: `npm install`
- Start with Windows (hidden): `powershell -File install-startup.ps1` (undo: `-Remove`)
- Or by hand: `npm start`

## Connect the phone
1. On the PC open **http://localhost:8777/pc**. It shows a QR code and a PIN.
2. Scan the QR with the phone (same Wi‑Fi), type the PIN. The phone remembers it.
3. Chrome menu ⋮ → **Add to Home screen** to get an app icon.

The pairing page also shows a **name link** (`http://<your-pc>.local:8777/`). It keeps working when the router gives the PC a new address. If the phone can use it, the deck offers once to switch to it; add the page to the home screen again afterwards.

To unpair every phone, delete `tokens.json` and restart.

## When the PC can't be reached
- The buttons dim and a card at the bottom shows **Reconnecting to your PC…** with when it last connected. Short blips stay a quiet line.
- After 6 s it becomes **Can't reach your PC** with three things to check (PC awake, same Wi‑Fi, Phone Deck in the tray), **Try again** and **Find my PC**. If the phone itself is offline, it says so.
- **Find my PC** tries the PC's name, then every address on the Wi‑Fi, and moves the deck to the PC that answers (each PC has its own id), keeping the pairing and settings.
- Taps made while offline are dropped, not sent later. When the PC is back, the deck reconnects by itself and says so.
- A phone browser can't open the page at all while the PC is unreachable, so a home-screen shortcut then shows the browser's error. The name link, or a fixed address for the PC (DHCP reservation in the router), avoids that.

## Using it
- **Tap** a button to send it. **Hold** any button to arrange it: keep dragging to move it, or pull the dot to resize it (it sits at the corner that has room, so a button at the edge grows inwards); the others make room. Drag to the side of the phone for the next screen. **Edit** is in the bar under it. It works inside folders too, including Home's own **PC** and **Phone ⇄ PC** (there, **Reset** brings back the original order). (Sliders and dials always take a full row, so they only move; hold a slider by its icon.)
- **Swipe left/right** on the buttons to change page; tap **Auto** to follow the app in front again.
- **Folders** hold more buttons (and other folders). Tap to open, **Back** or the path at the top to leave. A folder can go back by itself after a button inside is pressed.
- **Macros**: in the button editor, add steps (**Keys**, **Text**, **Open**, **Pause**, **Switch to**, **Command**, **Web call**, **OBS**), reorder or delete them, or switch to *As text* to type them. **Ready-made macros** has 30 to start from (Focus, Meeting ready, Step away, Search the selection, …). **This PC** steps: `quiet on`, `dark off`, `mute on`, `mic off`, `volume 30`, `awake 60`, `sound` (the next output) or `sound headphones`, `screen off`. In typed text, `{date}` and `{time}` become today's.
- **Live buttons**: pick *Live* in the button editor: time and date, a countdown (tap to start or stop; the phone vibrates at zero), what's playing (tap: play/pause), the microphone (tap: mute; red while live in a call, grey when muted), or one of these:
  - **PC stats**: processor, memory, network and battery, together or one per button. Tap to open Task Manager (it asks first). They are read only while a phone shows them.
  - **Temperatures** (Windows): processor, graphics and SSD, together with their trend or one per button. White is normal, amber is warm (processor from 75°, graphics 65°, SSD 50°), red is too hot (90°, 85°, 65°). Tap for the highest lately. The real sensors need administrator rights, so Phone Deck reads them from a file another program keeps fresh: `%ProgramFiles%\FanMonitor\data\sensors.json`, or the one in `PHONE_DECK_SENSORS`, as `{ "cpu_temp": 61, "gpu_temp": 54, "ssd_temp": 33 }`. Without it, the PC's overall temperature is shown, if Windows has one.
  - **Keep awake** (tap: on/off): the PC doesn't sleep and its screen stays on, until you turn it off or for 30 minutes to 8 hours. Restarting Phone Deck turns it off.
  - **Pomodoro**: four rounds of focus and a break (25 and 5 minutes unless you change them; the last break is three times as long). Tap to start or pause; *Reset* shows after a pause. The phone buzzes when a round ends, if its screen is on.
  - **Weather**: now, today's high and low, and the next 12 hours when the button is big enough. Pick a town in the editor; tap for the wind, the rain and tomorrow.
  - **Sound output**, **Do not disturb**, **Dark mode** (Windows): each shows how it is now; tap to switch.
  - **Batteries** (Windows): Bluetooth headphones, mice and keyboards that tell Windows their battery. Grey ones aren't connected: that is their last known level.
  - **Sound and mic levels**: the mic side moves only while an app on the PC is using it. Phone Deck never opens the mic itself.
  - **Photos**: a frame with your own pictures, a new one every 20 seconds, also behind the quiet clock if you like. They are kept on your PC.
  - A clock can show **another city's** time.
  PC stats, Keep awake and the three switches are also in the **PC** folder on Home, with **Black screen**: it covers the PC's screens and dims the laptop's light while everything keeps running. Tap it again, or touch the mouse or keyboard, to come back.
- **Meeting mode** (Windows): when Zoom, Teams, Google Meet, Discord, Slack, Webex or WhatsApp starts using the microphone, the deck opens a call page and goes back when the call ends. The big key mutes the PC's own microphone, so it is right in every app, but the app itself won't show you as muted; **Mute in Zoom** (or Teams…) presses the app's own mute. The other keys bring the call's window forward first, and send nothing if they can't. Your own page for the app is used if you have one. In a browser, the call is noticed once its tab is the one in front. Phone Deck asks Windows which apps are recording from a microphone; it never listens. Turn it off in ⚙ → *Show the call page when a call starts*.
- **Ready-made pages**: **＋ Page** → *Start from* lists pages for common apps. They use each app's standard shortcuts; change any button after.
- **Several PCs**: ⚙ → *Your PCs* lists the PCs this phone has paired with. *Find other PCs* looks for Phone Deck on this Wi‑Fi; *Connect* asks for that PC's PIN once. With two or more, a switch button appears in the top bar.
- **Edit** mode: tap a button to change it, drag to reorder, **＋** to add a button or folder, tap a page name to rename it or change its apps, **＋ Page** for a new page. Deleting shows **Undo**.
- **Record keys**: in the button editor, tap *Record keys from the PC keyboard* and press the combo on the PC.
- **Sliders** (full width): PC volume, microphone, laptop screen brightness, one app's volume, or your **place in the song**, showing the real level. Tap the icon to mute (or to play and pause the song). On the Spotify page, drag the bar under the song.
- **Your own icons**: *Use your own picture* in the button editor.
- **Dials** (full width): drag the ruler left/right and each notch sends a key (or tap a side for one step). Good for zoom, seeking, undo/redo, an app's own volume keys.
- **Screens**: every page is split into screens of the grid you choose (⚙ → Grid, 2–6 across × 2–10 down; up to 12 across on a tablet). Swipe to the next screen, then to the next page; dots show where you are.
- **Groups and sizes**: in Edit mode, drop a button on the middle of another to group them (or into a folder); drop near an edge to reorder. Buttons and groups can be any size, up to the full width and four rows: hold one, or tap its corner in Edit mode, and drag. Outside Edit mode, a gap at the end of a row goes to the button before it, and rows a page doesn't use make the others taller.
- **Top bar**: hidden by default; pull down on the buttons to show it, push up (or wait 6 s) to hide.
- **Toggles**: buttons that remember on/off and light up when on; they can send different keys for on and off.
- **Look**: ⚙ → a style and a shade. **Classic** is charcoal keys when dark, and a silver case with pale keys when light. **Paper** is thin lines pressed into one warm sheet, round keys with their names underneath and a single rust orange, on off-white or on charcoal. **Glow** is dark glass over a soft coloured light, every key tinted in its own colour, or the same tints on white. *Auto* follows the phone. Each phone keeps its own.
- **Quiet mode**: after 5 s without a touch, the header, tabs and dots fade to 10% (the first tap on them only wakes them).
- **Home**: your most-used apps with their real icons (tap to open or bring forward, long-press to hide one), the **Trackpad**, the **PC** folder (lock, sleep, restart…) and **Phone ⇄ PC**.
- **Console.** A dial-and-wheel view of your pages, inside the app: tap **Console** on Home or in the page tabs, **Buttons** to go back. Tablets get the full console (and start on it): six dials, a touch screen, a wheel and two layers of keys. Button 1 follows the app in front, 2 to 8 are your pages, and the last screen shows the PC itself. Phones get a pocket version: twelve tiles, two dials whose labels swipe through every control, and four round buttons (hold one for 5 to 8). A demo mode works on a small built-in film instead.
- **Trackpad**: one finger moves the pointer (slowly for precision, quickly to cross the screen; ⚙ → *Trackpad* has the speed and the scroll direction), tap clicks, two fingers scroll or tap to right-click, tap twice and hold to drag. A quick two-finger swipe keeps gliding; touch to stop it. **Select** makes the next drag mark text; **Copy** and **Paste** then work on the PC's own clipboard. With the **screen view** on it works like a touch screen: drag the picture to look around, tap to click right there, tap twice to double-click, hold to right-click, tap twice and hold to drag (select text, move a window). Spread or pinch two fingers to zoom. **Type** opens the phone's keyboard and types on the PC (corrections and Enter included); it lights up by itself when you click into a text field on the PC.
- **Phone ⇄ PC**: *Talk to type* (speak or type, and it's typed where the cursor is on the PC), *Send clipboard* and *Get PC clipboard*, and *Send files* (photos or anything else, up to 1 GB, saved in the Downloads folder; *Show* opens it on the PC; a photo is also put on the PC clipboard, ready to paste into a chat).
- **Now playing**: on the Spotify page, a card with the cover, the track, a progress bar and play, previous and next.
- **Quiet clock**: after a minute without a touch (with quiet mode on), the deck turns into a desk clock with what's playing. One tap wakes it.
- **Share a page**: Edit → tap a page name → **Share** makes a link that carries the page. To add one: **＋ Page** → *Start from* → *A page someone shared*. Command steps (`run:`) are left out of shared pages for safety.
- **Suggestions**: when you use an app a lot and a ready-made page exists for it, the deck offers it once.
- **Notes from the PC**: anything on the PC can put a banner on the phone, with a buzz:
  `curl -X POST localhost:8777/api/notify -H "content-type: application/json" -d "{\"title\":\"Build\",\"text\":\"Done\"}"`
  Only from the PC itself, and only as a JSON POST (so a web page can't send one).
- **Claude**: if you use Claude Code on the computer, Home gets a Claude button. It shows how many sessions are working and lights up when one waits for you; tap it for the whole list. While the page is open, the phone also buzzes (Settings → *Claude needs you*, *Claude finished*). Nothing to set up: it reads the small status files Claude Code keeps in `~/.claude/sessions`.
  To **answer permission requests from the phone**, switch it on in the PC's own page (`/pc` → *Claude Code*; off by default). The card shows the full command with Allow and Deny. Claude asks on the computer at the same time and the first answer wins; with no answer, nothing is allowed. Very long requests, questions and plans can only be answered on the computer. The switch adds one `PermissionRequest` hook to `~/.claude/settings.json`, keeps a copy of the old file, and takes the hook out again when you turn it off. Any paired phone can then approve commands, also through the relay if you use it.
- **⚙ Settings**: grid size, show or hide labels, keep the screen on, vibration, your PCs, unpair.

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
| `focus:chrome` | brings a window forward, by app name or part of its title |
| `run:shutdown /h` | runs a command on the PC, hidden |
| `web:https://…` / `web:POST https://… {"on":true}` | calls a web address from the PC (8 s limit) |
| `obs:scene Gameplay` | OBS: `scene <name>`, `record`, `stream`, `pause`, `replay`, `mute <source>` |
| `ctrl+l ; type:github.com ; enter` | several steps, joined by ` ; ` |

A live button is `{ "kind": "status", "source": "clock" | "timer" | "pomodoro" | "nowplaying" | "mic" | "stats" | "temp" | "awake", "minutes": 5 }`. A pomodoro also takes `"rest": 5`, stats `"show": "cpu" | "mem" | "net" | "batt"`, temp `"show": "cpu" | "gpu" | "ssd"`.
A slider can also control the microphone: `"target": "mic"`.

**OBS:** in OBS, *Tools → WebSocket Server Settings*, turn it on and copy the password into the OBS box on the PC page.
Works with OBS 28 or newer.

Key names: letters, digits, `f1`–`f24`, `enter esc tab space backspace delete home end pgup pgdn left right up down`, `ctrl shift alt win`, `playpause next prev mute volup voldown`, and `= - ` / \ [ ] ; ' , .` (write `plus` for +).

## Notes
- Icons are [Lucide](https://lucide.dev) (ISC licence), served from node_modules/lucide-static. In a button, `"icon"` is a Lucide name (`heart`) or an emoji. The typeface is [Geist](https://github.com/vercel/geist-font) (SIL Open Font License, in `public/fonts`).
- Only phones on your home network (private IP addresses) are answered, unless you turn on *Use away from home*. Each phone needs the PIN once. Five wrong PINs and the PIN changes.
- Requests that another website makes through a browser are refused, and the PC page only answers to `localhost`.
- Windows ignores Phone Deck's keys, clicks and pointer while a window running as administrator (Task Manager, for one) is in front, unless Phone Deck runs as administrator too. The phone says so and offers **Go to my last window**.
- Port: 8777 (set `PORT` to change).
- `/api/hello` answers without pairing (home network only) with the PC's id, name and address, so a phone can find it again.
- **Command** steps run whatever you write, with your user's rights. Only paired phones can save buttons, but treat the PIN like a password.

## The PC page

Open it from the tray (double-click). It has the QR code and PIN for pairing, the **paired phones**
(name, last used, connected now; **Remove** one and it needs the PIN again), the **OBS** connection,
and **Backup**: download your pages and buttons as a file, or restore one (for a new PC, or to undo a big change).
When a new version is out, a button there and in the tray menu offers it.

## Use away from home

Off by default. On the PC page, turn on **Use away from home**: the PC opens a connection out to the
relay at `relay.heymax.im` (no router setup, no open ports). The next time your phone is on your Wi‑Fi it
learns the internet address by itself; after that, **Settings → Connect over the internet** (or the
button on the "can't reach your PC" card) opens the deck from anywhere, and **Back to home Wi‑Fi** returns.

- Pairing still happens only at home. Over the relay, the PIN, the PC page and the phone list are refused,
  and every request needs the phone's pairing token.
- The relay stores no traffic and no tokens; it passes requests to the PC and the answers back over HTTPS.
  It does carry the app's page to the phone, so you trust it the way you'd trust any remote-desktop service.
  Turn the switch off and phones can reach the PC only on your Wi‑Fi again.
- **Several PCs** work away from home too: turn it on for each PC and open each once on your Wi‑Fi, then switch
  from the top bar as usual.
- Over the relay the address is HTTPS, so the browser can **install Phone Deck as an app** (menu → Install app).
- **Want no relay in the middle?** Use [Tailscale](https://tailscale.com) (free for personal use) instead:
  install it on the PC and the phone, sign in to the same account on both, and open
  `http://<your PC's Tailscale name or 100.x address>:8777` on the phone. The link is encrypted end to end
  between your own devices, and *Use away from home* can stay off. Phone Deck answers Tailscale
  addresses (100.64.0.0/10) like the home network, so pair once there or at home.
- Run your own relay: it's in [`relay/`](relay) (Node + `ws`, Dockerfile included). Point the PC at it with
  the `PHONE_DECK_RELAY` environment variable. `ALLOW_PCS` limits it to listed PC ids.

## Tray icon

Phone Deck lives in the system tray (a 2×2 keypad: coloured when running, grey when stopped).
Double-click it to open the PC page. Right-click for **Update** (when there is one), **Pair a phone, settings, backup**, **Stop/Start**,
**Restart**, **Start with Windows**, **Open log**, **Open folder** and **Quit** (stops the server too).
If the icon is hidden, it's in the ^ overflow area: drag it onto the taskbar to keep it visible.
To start it by hand, run `start-hidden.vbs`.

## Installer (to share it)

`installer\build.ps1` builds `dist\PhoneDeckSetup.exe` (about 40 MB): one small window ([`Setup.cs`](installer/Setup.cs)), compiled with the C# compiler that comes with Windows.
It bundles Node, so the other PC needs nothing else. The installer:
- installs for the current user in `%LOCALAPPDATA%\Programs\Phone Deck` (no admin)
- adds Start menu and Start with Windows shortcuts and an Apps & features entry (uninstall asks whether to keep your buttons)
- keeps layout, pairings and logs in `%APPDATA%\Phone Deck`, starting from `config.default.json`
- starts the tray icon and shows the QR code and PIN to pair a phone, right in the installer
- unpacks the new version before it stops the old one, so a failed update leaves what you had
- `PhoneDeckSetup.exe /quiet` installs without a window

It is not code-signed: SmartScreen shows "Windows protected your PC". Choose **More info → Run anyway**.
[SIGNING.md](SIGNING.md) lists the ways to sign it, including a free one for open-source projects.
Windows may also ask once to allow Node on private networks: choose **Allow**.

## Mac version

The same server and phone page run on macOS 12 or newer (Apple silicon and Intel). `mac/pdinput.swift` sends the keys, typing,
pointer and scrolling and takes the screen view; `helper-mac.js` does the volume. New installs start from
`config.default.mac.json` (⌘ shortcuts; Chrome is matched as "Google Chrome").

**Build:** GitHub Actions builds and checks it on a real Mac at each change (**Actions → Mac app → PhoneDeck-macos-15**).
On your own Mac with Node and the Xcode Command Line Tools: `bash mac/build-mac.sh` → `dist-mac/PhoneDeck.dmg`.

**Install or update:** paste this in **Terminal** on the Mac:

```bash
curl -fsSL https://maximaker.github.io/phone-deck/mac.sh | bash
```

[The script](docs/mac.sh) downloads the [Mac beta](https://github.com/maximaker/phone-deck/releases/tag/mac-beta), checks that it's signed with Phone Deck's own certificate, puts it in Applications
and opens it. Your buttons and paired phones are kept. Apple has not checked (notarized) the app, and an app installed this way skips Apple's warning about that.

By hand instead: open `PhoneDeck.dmg` from the same page and drag Phone Deck to Applications. macOS blocks the disk image and then the app the first time: each time go to
**System Settings → Privacy & Security**, scroll down and choose **Open Anyway** (on macOS 14 or older, right-click → **Open**).

On the first start the Phone Deck page opens with a short checklist: permissions, pairing, a first button.

**Permissions** (System Settings → Privacy & Security): **Accessibility** so it can press keys and move the pointer, and
**Screen Recording** for the trackpad's screen view. Every build is signed with the same certificate, so macOS should keep them after an update.
Only the step from the first beta (or from a build of your own) asks again.

Your data is in `~/Library/Application Support/Phone Deck`. The menu bar icon has Set up and pair, Stop/Start, Restart, Start at login, log and Quit.

**Not on Mac yet:** meeting mode, brightness, microphone and per-app volume sliders (they show "not available"), the Now playing card, and recording a
shortcut by pressing it (type it instead, e.g. `cmd+shift+t`).

