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

## Buttons
Edit on the phone (**Edit** → tap a button, or **＋**), or edit `config.json`.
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
- Only phones on your home network (private IP addresses) are answered, and each needs the PIN once. Five wrong PINs and the PIN changes.
- Keys can't reach apps running as administrator unless Phone Deck runs as administrator too.
- Port: 8777 (set `PORT` to change).
