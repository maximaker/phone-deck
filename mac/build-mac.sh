#!/bin/bash
# Builds "Phone Deck.app" and PhoneDeck.dmg. Run this ON A MAC (needs Xcode Command Line Tools: xcode-select --install).
# Downloads the official Node.js for macOS (arm64 + x64) and joins them into one universal binary.
set -euo pipefail
NODE_VERSION="${NODE_VERSION:-22.12.0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/dist-mac"; APP="$OUT/Phone Deck.app"; C="$APP/Contents"; R="$C/Resources"
rm -rf "$OUT"; mkdir -p "$C/MacOS" "$R/node" "$R/app" "$OUT/tmp"

echo "Node $NODE_VERSION (arm64 + x64)..."
for a in arm64 x64; do
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-darwin-$a.tar.gz" | tar -xz -C "$OUT/tmp"
done
lipo -create "$OUT/tmp/node-v$NODE_VERSION-darwin-arm64/bin/node" "$OUT/tmp/node-v$NODE_VERSION-darwin-x64/bin/node" -output "$R/node/node"
cp "$OUT/tmp/node-v$NODE_VERSION-darwin-arm64/LICENSE" "$R/node/LICENSE"

echo "Menu bar app..."
for a in arm64 x86_64; do swiftc -O -target "$a-apple-macos12" "$ROOT/mac/PhoneDeck.swift" -o "$OUT/tmp/pd-$a"; done
lipo -create "$OUT/tmp/pd-arm64" "$OUT/tmp/pd-x86_64" -output "$C/MacOS/Phone Deck"

for a in arm64 x86_64; do swiftc -O -target "$a-apple-macos12" "$ROOT/mac/pdinput.swift" -o "$OUT/tmp/in-$a"; done
lipo -create "$OUT/tmp/in-arm64" "$OUT/tmp/in-x86_64" -output "$R/app/pdinput"

echo "App files..."
cp "$ROOT"/{server.js,remote.js,calls.js,claude.js,devices.js,helper-mac.js,package.json,package-lock.json,config.default.json,config.default.mac.json,library.json,README.md} "$R/app/"
cp -R "$ROOT/public" "$R/app/"
tr -d '\r' < "$ROOT/docs/mac.sh" > "$R/update.sh"   # the menu's Update runs the same script as the one-line install
(cd "$R/app" && npm install --omit=dev --no-audit --no-fund --silent)
(cd "$R/app/node_modules/lucide-static" && find . -mindepth 1 -maxdepth 1 ! -name icons ! -name LICENSE ! -name package.json -exec rm -rf {} +)   # only the icons are used

echo "Icons..."
cp "$ROOT/brand/menubar.png" "$R/menubar.png"; cp "$ROOT/brand/menubar@2x.png" "$R/menubar@2x.png"
mkdir -p "$OUT/tmp/AppIcon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$ROOT/brand/app-icon-1024.png" --out "$OUT/tmp/AppIcon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$ROOT/brand/app-icon-1024.png" --out "$OUT/tmp/AppIcon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$OUT/tmp/AppIcon.iconset" -o "$R/AppIcon.icns"

VERSION=$(node -p "require('$ROOT/package.json').version")
cat > "$C/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Phone Deck</string>
  <key>CFBundleDisplayName</key><string>Phone Deck</string>
  <key>CFBundleIdentifier</key><string>app.phonedeck.mac</string>
  <key>CFBundleExecutable</key><string>Phone Deck</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSUIElement</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
  <key>NSLocalNetworkUsageDescription</key><string>Phone Deck talks to your phone over your home Wi-Fi.</string>
  <key>NSAppleEventsUsageDescription</key><string>Phone Deck sends the keys you tap on your phone to the app in front.</string>
</dict></plist>
PLIST

# Signed with our own certificate (free, not Apple's): every version then counts as the same app, so macOS keeps the
# permissions after an update. Without the certificate (a build on your own Mac) the signature is ad hoc.
SIGN=-
if [ -n "${MAC_CERT_P12:-}" ]; then
  KC="$OUT/tmp/sign.keychain-db"; KP=$(openssl rand -hex 16)
  echo "$MAC_CERT_P12" | base64 -D > "$OUT/tmp/c.p12"
  security create-keychain -p "$KP" "$KC"; security unlock-keychain -p "$KP" "$KC"
  security import "$OUT/tmp/c.p12" -k "$KC" -P "$MAC_CERT_PASSWORD" -T /usr/bin/codesign >/dev/null
  security set-key-partition-list -S apple-tool:,apple: -s -k "$KP" "$KC" >/dev/null
  security list-keychains -d user -s "$KC" login.keychain-db
  security find-certificate -p "$KC" > "$OUT/tmp/c.pem"
  sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain "$OUT/tmp/c.pem"
  SIGN=$(openssl x509 -in "$OUT/tmp/c.pem" -noout -fingerprint -sha1 | cut -d= -f2 | tr -d :)
fi
echo "Signing ($([ "$SIGN" = - ] && echo "ad hoc" || echo "certificate $SIGN")) and making the disk image..."
codesign --force --sign "$SIGN" --identifier app.phonedeck.input "$R/app/pdinput"
codesign --force --deep --sign "$SIGN" "$APP"
[ "$SIGN" = - ] || security delete-keychain "$KC"
mkdir -p "$OUT/dmg"; cp -R "$APP" "$OUT/dmg/"; ln -s /Applications "$OUT/dmg/Applications"
for n in 1 2 3 4 5; do   # sometimes macOS is still busy with the files: wait and try again
  if hdiutil create -volname "Phone Deck" -srcfolder "$OUT/dmg" -ov -format ULMO "$OUT/PhoneDeck.dmg" >/dev/null; then break; fi
  [ $n = 5 ] && { echo "Could not make the disk image"; exit 1; }; sleep 8
done
rm -rf "$OUT/tmp" "$OUT/dmg"
echo "Built $OUT/PhoneDeck.dmg"
