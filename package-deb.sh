#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
version=$(node -p "require('./package.json').version")
base=$(mktemp -d)
trap 'rm -rf "$base"' EXIT
dest=$base/opt/resonance-music
mkdir -p "$base/DEBIAN" "$base/usr/share/applications" "$dest/resources/app"
cp -a node_modules/electron/dist/. "$dest"
cp -a electron dist package.json "$dest/resources/app/"
doc="$base/usr/share/doc/resonance-music"
install -d "$doc"
install -m 644 NOTICE LICENSE THIRD_PARTY_NOTICES.md "$doc/"
cat NOTICE LICENSE THIRD_PARTY_NOTICES.md > "$doc/copyright"
mv "$dest/electron" "$dest/resonance-music"
cat > "$base/DEBIAN/control" <<CONTROL
Package: resonance-music
Version: $version
Architecture: amd64
Maintainer: Resonance <local@localhost>
Section: sound
Priority: optional
Depends: python3-gi, python3-dbus, libgtk-3-0, libnss3, libasound2, libgbm1, libxss1, libatk-bridge2.0-0, libdrm2, libxkbcommon0
Description: Resonance desktop player for local music and the NetEase web player
CONTROL
cat > "$base/usr/share/applications/resonance-music.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Resonance
Name[zh_CN]=Resonance 共鸣
Exec=/opt/resonance-music/resonance-music
Icon=/opt/resonance-music/resources/app/dist/icon.png
StartupWMClass=resonance-music
Terminal=false
Categories=AudioVideo;Audio;Player;
DESKTOP
desktop-file-validate "$base/usr/share/applications/resonance-music.desktop"
dpkg-deb --root-owner-group -Zxz -z2 --build "$base" "resonance-music_${version}_amd64.deb"
