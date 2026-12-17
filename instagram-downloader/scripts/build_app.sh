#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

APP_NAME="Instagram Downloader"
EXECUTABLE="InstagramDownloader"
VERSION="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' packaging/Info.plist)"
DIST="$ROOT/dist"
APP="$DIST/$APP_NAME.app"
DMG="$DIST/InstagramDownloader-$VERSION.dmg"

echo "==> 检查开发环境"
if ! command -v swift >/dev/null 2>&1; then
  echo "错误：未找到 Swift。请先安装 Xcode Command Line Tools：xcode-select --install" >&2
  exit 1
fi
if ! xcode-select -p >/dev/null 2>&1; then
  echo "错误：Xcode Command Line Tools 未配置。请运行：xcode-select --install" >&2
  exit 1
fi
swift --version | head -2

echo "==> 编译 Release"
swift build -c release --product "$EXECUTABLE"
BIN_DIR="$(swift build -c release --product "$EXECUTABLE" --show-bin-path)"
BINARY="$BIN_DIR/$EXECUTABLE"
if [ ! -x "$BINARY" ]; then
  echo "错误：未找到编译产物 $BINARY" >&2
  exit 1
fi

echo "==> 生成应用图标"
if [ ! -f packaging/AppIcon-1024.png ] || [ packaging/generate_icon.swift -nt packaging/AppIcon-1024.png ]; then
  swift scripts/generate_icon.swift packaging/AppIcon-1024.png
fi
ICONSET="packaging/AppIcon.iconset"
rm -rf "$ICONSET"
mkdir -p "$ICONSET"
for spec in "16 16 16x16" "32 16 16x16@2x" "32 32 32x32" "64 32 32x32@2x" "128 128 128x128" "256 128 128x128@2x" "256 256 256x256" "512 256 256x256@2x" "512 512 512x512" "1024 512 512x512@2x"; do
  set -- $spec
  sips -z "$1" "$1" packaging/AppIcon-1024.png --out "$ICONSET/icon_$3.png" >/dev/null
done
iconutil -c icns "$ICONSET" -o packaging/AppIcon.icns
rm -rf "$ICONSET"

echo "==> 组装 .app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BINARY" "$APP/Contents/MacOS/$EXECUTABLE"
chmod +x "$APP/Contents/MacOS/$EXECUTABLE"
cp packaging/Info.plist "$APP/Contents/Info.plist"
cp packaging/AppIcon.icns "$APP/Contents/Resources/AppIcon.icns"
printf 'APPL????' > "$APP/Contents/PkgInfo"

echo "==> 签名（ad-hoc）"
xattr -cr "$APP" || true
codesign --force --sign - --timestamp=none "$APP"
codesign --verify --deep --strict "$APP"

echo "==> 生成 DMG"
rm -f "$DMG"
STAGE="$DIST/.dmg-stage"
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
hdiutil create -volname "$APP_NAME" -srcfolder "$STAGE" -ov -format UDZO -fs HFS+ "$DMG" >/dev/null
rm -rf "$STAGE"

echo "==> 完成"
echo "应用：$APP"
echo "安装包：$DMG"
ls -lh "$APP" "$DMG"
