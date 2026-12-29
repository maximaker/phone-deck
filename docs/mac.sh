#!/bin/bash
# Installs or updates Phone Deck on a Mac:
#   curl -fsSL https://maximaker.github.io/phone-deck/mac.sh | bash
# Downloads the current Mac beta from GitHub, checks it is signed with Phone Deck's own certificate, puts it in
# Applications and opens it. Apple has not checked (notarized) this app. Your buttons and paired phones are kept.
set -euo pipefail
main() {
  local url="${PHONE_DECK_DMG:-https://github.com/maximaker/phone-deck/releases/download/mac-beta/PhoneDeck.dmg}"
  local cert="1b57f232a4b6aba56c6c3c8ee481c2e004362541" app="/Applications/Phone Deck.app" t old=""
  [ "$(uname)" = Darwin ] || { echo "This is for Macs. On Windows, download PhoneDeckSetup.exe from GitHub."; exit 1; }
  [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 12 ] || { echo "Phone Deck needs macOS 12 or newer."; exit 1; }
  t=$(mktemp -d); trap 'hdiutil detach "'"$t"'/m" -quiet 2>/dev/null || true; rm -rf "'"$t"'"' EXIT
  echo "Downloading Phone Deck (about 60 MB)..."
  curl -fL --progress-bar -o "$t/p.dmg" "$url"
  hdiutil attach "$t/p.dmg" -mountpoint "$t/m" -nobrowse -readonly -quiet
  codesign --verify --deep --strict -R="identifier \"app.phonedeck.mac\" and certificate leaf = H\"$cert\"" "$t/m/Phone Deck.app" \
    || { echo "The download is damaged or not from Phone Deck. Nothing was installed."; exit 1; }
  [ -w /Applications ] || { echo "Your account can't write to Applications. Ask an administrator of this Mac to run this."; exit 1; }
  if [ -d "$app" ]; then old=$(codesign -d -r- "$app" 2>/dev/null || true); fi
  # -a: also when the app itself started this script (its Update button)
  if pgrep -axq "Phone Deck"; then echo "Closing the running version..."; killall "Phone Deck" || true; sleep 3; fi
  ditto "$t/m/Phone Deck.app" "$t/new.app"
  # the old version steps aside and comes back if the new one can't take its place
  if [ -d "$app" ]; then
    mv "$app" "$t/old.app" || { open "$app"; echo "macOS didn't let Phone Deck be replaced. Allow it in System Settings > Privacy & Security > App Management, then try again."; exit 1; }
  fi
  mv "$t/new.app" "$app" || { rm -rf "$app"; if [ -d "$t/old.app" ]; then mv "$t/old.app" "$app"; open "$app"; fi; echo "The new version could not be put in Applications. You still have the one you had."; exit 1; }
  # from a version signed another way, macOS keeps an old permission that no longer matches: clear it, so it asks again
  if [ -n "$old" ] && ! grep -q "$cert" <<<"$old"; then tccutil reset Accessibility app.phonedeck.mac >/dev/null 2>&1 || true; tccutil reset ScreenCapture app.phonedeck.mac >/dev/null 2>&1 || true; fi
  open "$app"
  echo "Installed. Phone Deck is in the menu bar, at the top right: the four squares."
}
main
