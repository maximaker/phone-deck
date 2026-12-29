#!/bin/bash
# Checks the built app on a Mac: signature, helper (pointer, typing, screen), then the whole app from the disk image.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; OUT="$ROOT/dist-mac"; T="$OUT/test"; mkdir -p "$T"; bad=0
ok() { echo "ok    $1"; }; no() { echo "FAIL  $1"; bad=1; }
sw_vers
CERT=$(sed -n 's/.*cert="\([0-9a-f]*\)".*/\1/p' "$ROOT/docs/mac.sh")
PHONE_DECK_DMG="file://$OUT/PhoneDeck.dmg" bash "$ROOT/docs/mac.sh" && ok "one-line install" || no "one-line install"
sleep 8; curl -fsS -o /dev/null http://127.0.0.1:8777/ && ok "runs after installing" || no "runs after installing"
PHONE_DECK_DMG="file://$OUT/PhoneDeck.dmg" bash "$ROOT/docs/mac.sh" && sleep 6 && curl -fsS -o /dev/null http://127.0.0.1:8777/ && ok "updates over a running version" || no "update"
killall "Phone Deck"; sleep 3
A="/Applications/Phone Deck.app"; R="$A/Contents/Resources"
codesign --verify --deep --strict "$A" && ok "signature" || no "signature"
codesign -d -r- "$A" 2>&1 | tee /dev/stderr | grep -qi "certificate.*$CERT" && ok "same app after an update (our certificate)" || no "signed without our certificate"
"$A/Contents/Resources/app/pdinput" --check
for f in "$A/Contents/MacOS/Phone Deck" "$R/node/node" "$R/app/pdinput"; do echo "$(basename "$f"): $(lipo -archs "$f")"; done

echo "--- helper"
ask() { (printf "$1"; sleep "${2:-2}") | "$R/app/pdinput"; }
ask 'ax\n' 1
P=$(ask 'ma 300 300\nm 40 25\npos\n' 1); echo "$P"; [ "$P" = "pos 340 325" ] && ok "helper answers a move" || no "move"
sleep 0.5; P=$(ask 'pos\n' 1); [ "$P" = "pos 340 325" ] && ok "the real pointer moved" || no "real pointer: $P"
ask 'f\n' 1
ask 'sc 800\n' 4 > "$T/sc.txt"; cut -c1-80 "$T/sc.txt"; awk '{print $NF}' "$T/sc.txt" | base64 -D > "$T/screen.jpg"; sips -g pixelWidth "$T/screen.jpg" | grep -q 800 && ok "screen picture" || no "screen picture"
ask "x $(printf Finder | base64)\n" 2 | cut -c1-60

echo "--- typing"
open -a TextEdit; sleep 4
W=$(printf 'Bună, țară! 123' | base64)
ask "k 91,78\n" 2; ask "t $W\n" 2; P=$(ask 'fx\n' 2); [ "$P" = "fx 1" ] && ok "sees the text field" || no "text field: $P"; screencapture -x "$T/typing.png"
ask 'k 91,65\nk 91,67\n' 1; C=$(LC_ALL=en_US.UTF-8 pbpaste); echo "clipboard: $C"; [ "$C" = "Bună, țară! 123" ] && ok "typed, selected and copied" || no "typing"
killall TextEdit

echo "--- app"
open "$A"; sleep 8
screencapture -x "$T/app.png"
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8777/ && ok "server answers" || no "server"
pgrep -fl pdinput && ok "native helper runs inside the app" || no "native helper"
curl -fsS http://127.0.0.1:8777/icons/house.svg | grep -q '<svg' && ok "icons" || no "icons"
LOG=~/Library/Application\ Support/Phone\ Deck/phone-deck.log; PIN=$(sed -n 's/.*PIN: *\([0-9]*\).*/\1/p' "$LOG" | head -1)
TOK=$(curl -s -XPOST http://127.0.0.1:8777/api/pair -H 'content-type: application/json' -d "{\"pin\":\"$PIN\",\"name\":\"test\"}" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')
curl -s http://127.0.0.1:8777/api/hello; echo; curl -s http://127.0.0.1:8777/api/hello | grep -q '"os":"mac"' && ok "says it is a Mac" || no "os"
curl -s http://127.0.0.1:8777/api/pcinfo | sed 's/"qr":"[^"]*"//;s/"pin":"[^"]*"//' | tee "$T/pcinfo.json" | grep -Eq '"setup":\{"keys":(true|false),"screen":(true|false),"phone":true,"pressed":false\}' && ok "setup checklist" || { no "setup checklist"; cat "$T/pcinfo.json"; }
curl -s http://127.0.0.1:8777/api/apps -H "x-token: $TOK" > "$T/apps.json"; cut -c1-90 "$T/apps.json"
grep -q '"app":"Finder".*"icon":"data:' "$T/apps.json" && ok "Home starts with the open apps" || no "Home is empty"
curl -s http://127.0.0.1:8777/api/config -H "x-token: $TOK" | grep -q '"Everywhere"' && ok "pages after pairing" || no "pages"
curl -s http://127.0.0.1:8777/api/stats -H "x-token: $TOK" | tee "$T/stats.json"; echo; grep -Eq '"cpu":[0-9]+,"mem":[1-9]' "$T/stats.json" && ok "PC stats" || no "PC stats"
curl -s -XPOST http://127.0.0.1:8777/api/awake -H "x-token: $TOK" -H 'content-type: application/json' -d '{"on":true}' >/dev/null; pgrep -x caffeinate >/dev/null && ok "keeps awake" || no "keep awake"
# a file from the phone, in two pieces
ID="t$(date +%s)abcdef"; NAME="Poză $ID.txt"; Q="name=Poz%C4%83%20$ID.txt&id=$ID&of=2"
piece() { printf "$2" | curl -s -m 25 -XPOST "http://127.0.0.1:8777/api/drop?$Q&part=$1" -H "x-token: $TOK" -H 'content-type: application/octet-stream' --data-binary @-; echo; }
piece 0 'one '; piece 1 'two'; [ "$(cat ~/Downloads/*"$ID"*.txt 2>/dev/null)" = "one two" ] && ok "a file from the phone lands in Downloads" || no "file from the phone"; screencapture -x "$T/drop.png"
curl -s -m 10 -XPOST http://127.0.0.1:8777/api/drop/show -H "x-token: $TOK" -H 'content-type: application/json' -d '{}' | grep -q '"ok":true' && ok "shows it in Finder" || no "show in Finder"
# the menu's Update, started without the menu: the app swaps itself for the one in the disk image
osascript -e 'quit app "Phone Deck"'; sleep 3; I=$(stat -f %i "$A")
open "$A" --args -updateNow YES -updateFrom "file://$OUT/PhoneDeck.dmg"; sleep 4; P1=$(pgrep -x "Phone Deck")
for i in $(seq 1 40); do sleep 1; P2=$(pgrep -x "Phone Deck"); [ -n "$P2" ] && [ "$P2" != "$P1" ] && break; done; sleep 6
cat ~/Library/Application\ Support/Phone\ Deck/update.log
[ -n "$P1" ] && [ -n "$P2" ] && [ "$P1" != "$P2" ] && [ "$(stat -f %i "$A")" != "$I" ] && curl -fsS -o /dev/null http://127.0.0.1:8777/ && ok "updates itself" || no "updates itself"
codesign --verify --deep --strict "$A" && ok "signature after updating itself" || no "signature after updating itself"
curl -s http://127.0.0.1:8777/api/config -H "x-token: $TOK" | grep -q '"Everywhere"' && ok "still paired after updating itself" || no "pairing lost"
# a broken download must leave the app as it was
osascript -e 'quit app "Phone Deck"'; sleep 3; I=$(stat -f %i "$A"); echo broken > "$T/bad.dmg"
open "$A" --args -updateNow YES -updateFrom "file://$T/bad.dmg"; sleep 16; screencapture -x "$T/update-failed.png"
[ "$(stat -f %i "$A")" = "$I" ] && curl -fsS -o /dev/null http://127.0.0.1:8777/ && ok "a broken update changes nothing" || no "a broken update"
killall -9 "Phone Deck"; sleep 3
pgrep -fl "Phone Deck.app" && no "leftover processes after a crash" || ok "nothing left after a crash"
open "$A"; sleep 6; screencapture -x "$T/permission.png"
curl -fsS -o /dev/null http://127.0.0.1:8777/ && ok "starts again" || no "starts again"
osascript -e 'quit app "Phone Deck"'; sleep 3
pgrep -fl "Phone Deck.app" && no "leftover processes after quit" || ok "quits cleanly"
exit $bad
