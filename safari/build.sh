#!/usr/bin/env bash

set -euo pipefail

npm run build
xcrun safari-web-extension-converter ./build/firefox \
 --project-location ./build/safari --app-name "ChatGPTBox" \
 --bundle-identifier dev.josStorer.chatGPTBox --force --no-prompt --no-open
xcodebuild archive -project "./build/safari/ChatGPTBox/ChatGPTBox.xcodeproj" \
 -scheme "ChatGPTBox (macOS)" -configuration Release -archivePath "./build/safari/ChatGPTBox.xcarchive"
xcodebuild -exportArchive -archivePath "./build/safari/ChatGPTBox.xcarchive" \
 -exportOptionsPlist ./safari/export-options.plist -exportPath ./build

rm -f ./build/safari.dmg
work=$(mktemp -d "${TMPDIR:-/tmp}/chatgptbox-dmg.XXXXXX")
volume="$work/volume"

detach_volume() {
  # Finder or Spotlight can briefly hold the volume open (EBUSY).
  local delay=1
  until hdiutil detach "$volume"; do
    [[ $? == 16 && $delay -le 16 ]] || return 1
    sleep "$delay"
    delay=$((delay * 2))
  done
}

cleanup() {
  # An interrupted attach can leave a mounted volume. Never recurse into it.
  if [[ -d "$volume" ]] && ! rmdir "$volume" 2>/dev/null; then
    detach_volume || return 1
  fi
  rm -rf "$work"
}
trap cleanup EXIT

mkdir "$work/root" "$volume" "$work/volume.iconset"
ditto ./build/ChatGPTBox.app "$work/root/ChatGPTBox.app"
ln -s /Applications "$work/root/Applications"
# The v2.7.2 Finder layout positions ChatGPTBox.app and Applications by name.
cp ./safari/dmg-layout.DS_Store "$work/root/.DS_Store"
cp ./src/logo.png "$work/volume.iconset/icon_128x128.png"
iconutil -c icns -o "$work/root/.VolumeIcon.icns" "$work/volume.iconset"

# -srcfolder does not carry the custom icon flag over to the volume root.
hdiutil create -srcfolder "$work/root" -volname ChatGPTBox -fs HFS+ -format UDRW "$work/rw.dmg"
hdiutil attach -nobrowse -noautoopen -mountpoint "$volume" "$work/rw.dmg"
SetFile -a C "$volume"
detach_volume
hdiutil convert "$work/rw.dmg" -format UDZO -imagekey zlib-level=9 -o "$work/safari.dmg"

# Verify the compressed installer before publishing it.
mkdir -p "$volume"
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$volume" "$work/safari.dmg"
codesign --verify --deep --strict --verbose=2 "$volume/ChatGPTBox.app"
test "$(readlink "$volume/Applications")" = /Applications
test "$(diskutil info -plist "$volume" | plutil -extract VolumeName raw -)" = ChatGPTBox
cmp safari/dmg-layout.DS_Store "$volume/.DS_Store"
cmp "$work/root/.VolumeIcon.icns" "$volume/.VolumeIcon.icns"
test "$(GetFileInfo -aC "$volume")" = 1
detach_volume

mv "$work/safari.dmg" ./build/safari.dmg
