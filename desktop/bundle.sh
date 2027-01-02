#!/usr/bin/env bash
# Builds Ciphwren Desktop's program for macOS or Windows (whichever this runs on) from a release made by
# build-release.sh: launcher.py and serve.py, with the release's web build, profile settings and icon,
# in one program (PyInstaller, which only builds for the system it runs on). The release workflow runs
# it on a macOS and a Windows runner. Writes to dist/, with its checksum:
#   macOS:   ciphwren-desktop-VERSION-macos-arm64.zip  ("Ciphwren Desktop.app")
#   Windows: ciphwren-desktop-VERSION-windows-x64.zip  (ciphwren-desktop/ciphwren-desktop.exe and its files)
#
#   desktop/bundle.sh dist/ciphwren-desktop-1.2.0.tar.gz
#
# Needs Python 3 with pyinstaller, pillow (for the icon) and certifi (the programs' certificate authorities).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
release="$1"
name="$(basename "$release" .tar.gz)"
version="${name#ciphwren-desktop-}"
build="$ROOT/build/bundle"
rm -rf "$build"
mkdir -p "$build" dist
tar -xzf "$release" -C "$build"
unpacked="$build/$name"

case "$(uname -s)" in
    Darwin) system=macos; arch=arm64; sep=":" ;;
    MINGW* | MSYS* | CYGWIN*) system=windows; arch=x64; sep=";" ;;
    *) echo "bundle.sh builds for macOS or Windows (Linux has the .tar.gz)" >&2; exit 1 ;;
esac
[ "$system" != macos ] || [ "$(uname -m)" = arm64 ] || { echo "Build it on an Apple silicon Mac" >&2; exit 1; }
# The paths as Python takes them (Git Bash's /d/a/… is D:/a/… for Windows programs)
native() { if [ "$system" = windows ]; then cygpath -m "$1"; else printf '%s\n' "$1"; fi; }
src="$(native "$unpacked")"
desktop="$(native "$ROOT/desktop")"

# (the web build in site/, the other files at the top of the program's files, where launcher.py looks)
data=(--add-data "$src/site${sep}site")
for file in chromium-preferences.json firefox-user.js icon.png VERSION; do
    data+=(--add-data "$src/$file${sep}.")
done

# --windowed: no console window on Windows, an app on macOS
(cd "$build" && python -m PyInstaller --noconfirm --clean --log-level WARN --windowed --onedir --name ciphwren-desktop \
    --icon "$src/icon.png" --osx-bundle-identifier com.ciphwren.desktop --paths "$desktop" \
    --hidden-import certifi "${data[@]}" "$desktop/launcher.py")

out="ciphwren-desktop-$version-$system-$arch.zip"
rm -f "dist/$out" "dist/$out.sha256"
if [ "$system" = macos ]; then
    app="$build/dist/Ciphwren Desktop.app"
    mv "$build/dist/ciphwren-desktop.app" "$app"
    plist="$app/Contents/Info.plist"
    plutil -replace CFBundleName -string "Ciphwren Desktop" "$plist"
    plutil -replace CFBundleDisplayName -string "Ciphwren Desktop" "$plist"
    plutil -replace CFBundleShortVersionString -string "$version" "$plist"
    # (no Dock icon: the program only starts the server and the browser's window, which has its own)
    plutil -replace LSUIElement -bool true "$plist"
    # (changing Info.plist breaks PyInstaller's signature; without one, Apple silicon refuses to run it)
    codesign --force --deep --sign - "$app"
    [ "$("$app/Contents/MacOS/ciphwren-desktop" --version)" = "$version" ]
    ditto -c -k --keepParent "$app" "dist/$out"
    (cd dist && shasum -a 256 "$out" > "$out.sha256")
else
    (cd "$build/dist" && python -m zipfile -c "../../../dist/$out" ciphwren-desktop)
    (cd dist && sha256sum "$out" > "$out.sha256")
fi
echo "Made dist/$out ($(du -h "dist/$out" | cut -f1))"
cat "dist/$out.sha256"
