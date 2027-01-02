#!/bin/sh
# Downloads a release of Ciphwren Desktop (the latest one), checks its checksum, and installs it, or
# updates the installed one. Nothing is built. For Windows there's get.ps1.
#   Linux: the .tar.gz, installed by its install.sh; needs Python 3, curl and tar (systemd is optional).
#   macOS (Apple silicon): the program, "Ciphwren Desktop.app" in ~/Applications, with the server
#     started now and at every login by a launchd agent; needs curl only.
#
#   curl -fsSL https://raw.githubusercontent.com/ciphwren/ciphwren-desktop/main/desktop/get.sh | sh
#   curl -fsSL .../get.sh | VERSION=1.2.0 sh     # a given version
#   curl -fsSL .../get.sh | FORCE=1 sh           # install it again even when it's that version already
#   curl -fsSL .../get.sh | sh -s -- --uninstall # remove it, with the window's browser profile (it asks first)
#
# Options (what isn't given stays as it was installed): SERVICE (no: don't start the server at login, the
# app starts it), PORT, BROWSER, LOW_MEMORY, PROFILE, and on Linux DESKTOP_ICON; see desktop/README.md.
# RELEASES (default: the repository's releases on GitHub) is where the files are downloaded from,
# VERSION's files being in RELEASES/download/vVERSION/.
set -eu

# All in a function that's only called at the end, so that nothing runs if the download of this
# script breaks off
main() {
    [ -n "${HOME:-}" ] || fail "HOME isn't set"
    releases="${RELEASES:-https://github.com/ciphwren/ciphwren-desktop/releases}"
    case "$(uname -s)" in
        Linux) os=linux ;;
        Darwin) os=macos ;;
        *) fail "This installer is for Linux and macOS. For Windows, see https://github.com/ciphwren/ciphwren-desktop#installing-it" ;;
    esac
    if [ "$os" = linux ]; then
        base="${XDG_DATA_HOME:-$HOME/.local/share}/ciphwren-desktop"
        installed_file="$base/VERSION"
        # (where it was installed before the app was renamed, and before 0.1.11)
        for old_name in etesync-desktop etesync-aio-web; do
            [ -f "$installed_file" ] || installed_file="${XDG_DATA_HOME:-$HOME/.local/share}/$old_name/VERSION"
        done
    else
        app="$HOME/Applications/Ciphwren Desktop.app"
        exe="$app/Contents/MacOS/ciphwren-desktop"
        data_dir="$HOME/Library/Application Support/Ciphwren Desktop"
        label="com.ciphwren.ciphwren-desktop"
        plist="$HOME/Library/LaunchAgents/$label.plist"
    fi

    if [ "${1:-}" = "--uninstall" ]; then
        if [ "$os" = linux ]; then
            [ -f "$base/install.sh" ] || fail "Ciphwren Desktop isn't installed in $base"
            # (from the terminal, so that it can ask, which it can't on the pipe this script came from)
            if have_tty; then
                bash "$base/install.sh" --uninstall < /dev/tty
            else
                bash "$base/install.sh" --uninstall
            fi
        else
            mac_uninstall
        fi
        exit 0
    fi
    [ -z "${1:-}" ] || fail "Unknown option $1 (there is --uninstall)"

    if [ "$os" = linux ]; then
        needed="curl tar bash python3"
    else
        [ "$(uname -m)" = arm64 ] || fail "There's no Ciphwren Desktop program for Intel Macs yet, only for Apple silicon (M1 or later)"
        needed="curl ditto"
    fi
    for cmd in $needed; do
        command -v "$cmd" >/dev/null 2>&1 || fail "Missing $cmd, it's needed to install Ciphwren Desktop"
    done
    if command -v sha256sum >/dev/null 2>&1; then
        sha256="sha256sum"
    elif command -v shasum >/dev/null 2>&1; then
        sha256="shasum -a 256"
    else
        fail "Missing sha256sum, it's needed to check the download"
    fi

    version="${VERSION:-}"
    if [ -z "$version" ]; then
        # The latest release's page redirects to its tag (this needs no API, which has rate limits)
        latest="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$releases/latest")" ||
            fail "Couldn't find the latest release at $releases"
        version="${latest##*/tag/}"
        [ "$version" != "$latest" ] || fail "There's no release at $releases yet"
    fi
    version="${version#v}"
    case "$version" in
        *[!A-Za-z0-9._-]*|"") fail "\"$version\" isn't a version" ;;
    esac

    if [ "$os" = linux ]; then
        installed="$(cat "$installed_file" 2>/dev/null || true)"
        file="ciphwren-desktop-$version.tar.gz"
    else
        installed="$("$exe" --version 2>/dev/null || true)"
        file="ciphwren-desktop-$version-macos-arm64.zip"
    fi
    if [ "$installed" = "$version" ] && [ "${FORCE:-0}" != "1" ]; then
        echo "Ciphwren Desktop $version is installed already (FORCE=1 installs it again)"
        exit 0
    fi

    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT INT TERM
    echo "Downloading Ciphwren Desktop $version"
    curl -fsSL -o "$tmp/$file" "$releases/download/v$version/$file" ||
        fail "Couldn't download $file from $releases"
    curl -fsSL -o "$tmp/$file.sha256" "$releases/download/v$version/$file.sha256" ||
        fail "Couldn't download its checksum, $file.sha256"
    expected="$(cut -d ' ' -f 1 < "$tmp/$file.sha256")"
    actual="$(cd "$tmp" && $sha256 "$file" | cut -d ' ' -f 1)"
    [ -n "$expected" ] && [ "$expected" = "$actual" ] ||
        fail "The download doesn't match its checksum, it wasn't installed"

    mkdir "$tmp/unpacked"
    if [ "$os" = linux ]; then
        name="ciphwren-desktop-$version"
        tar -xzf "$tmp/$file" -C "$tmp/unpacked" --no-same-owner
        [ -f "$tmp/unpacked/$name/install.sh" ] || fail "The download isn't a release of Ciphwren Desktop"
        bash "$tmp/unpacked/$name/install.sh"
    else
        mac_install
    fi
}

mac_install() {
    ditto -x -k "$tmp/$file" "$tmp/unpacked"
    new="$tmp/unpacked/Ciphwren Desktop.app"
    [ -x "$new/Contents/MacOS/ciphwren-desktop" ] || fail "The download isn't a release of Ciphwren Desktop"
    [ "$("$new/Contents/MacOS/ciphwren-desktop" --version 2>/dev/null)" = "$version" ] ||
        fail "The downloaded program doesn't start on this computer"

    # The running server serves the old version's files, so it's stopped (and started again below);
    # before the settings, which can change its port
    mac_stop

    # The settings: the ones given, the others stay (the program keeps them in its data folder)
    set --
    [ -z "${PORT:-}" ] || set -- "$@" --port "$PORT"
    [ -z "${BROWSER:-}" ] || set -- "$@" --browser "$BROWSER"
    [ -z "${PROFILE:-}" ] || set -- "$@" --profile "$PROFILE"
    [ -z "${LOW_MEMORY:-}" ] || set -- "$@" --low-memory "$LOW_MEMORY"
    "$new/Contents/MacOS/ciphwren-desktop" --configure "$@" || fail "Those settings aren't right, see above"
    port="$("$new/Contents/MacOS/ciphwren-desktop" --print-port)"
    [ "$("$new/Contents/MacOS/ciphwren-desktop" --status)" = none ] ||
        fail "Another program uses port $port; install it on another one, e.g.: curl ... | PORT=$((port + 1)) sh"

    mkdir -p "$HOME/Applications"
    rm -rf "$app"
    mv "$new" "$app"
    echo "Installed $app"

    if [ "${SERVICE:-yes}" = "no" ]; then
        rm -f "$plist"
        echo "The server isn't started at login: opening the app starts it (it then keeps running until you log out)."
    else
        mkdir -p "$(dirname "$plist")"
        cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>$label</string>
    <key>ProgramArguments</key>
    <array>
        <string>$(xml_escape "$exe")</string>
        <string>--serve</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <dict>
        <key>SuccessfulExit</key>
        <false/>
    </dict>
    <key>ThrottleInterval</key>
    <integer>30</integer>
</dict>
</plist>
EOF
        # bootout returns before the job is gone; bootstrap fails until it is
        for _ in 1 2 3 4 5 6 7 8 9 10; do
            launchctl bootstrap "gui/$(id -u)" "$plist" 2>/dev/null && break
            sleep 1
        done
        launchctl print "gui/$(id -u)/$label" >/dev/null 2>&1 || fail "Couldn't start the launchd agent $plist"
        for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
            [ "$("$exe" --status)" = ours ] && break
            sleep 1
        done
        [ "$("$exe" --status)" = ours ] || fail "The server didn't start, see $data_dir/serve.log"
        echo "The server runs on http://localhost:$port, and starts at every login (a launchd agent)"
    fi
    echo
    echo "Open \"Ciphwren Desktop\" from the Applications folder in your home folder (or with Spotlight)."
    echo "To update it later, run this installer again. To remove it: curl ... | sh -s -- --uninstall"
}

# Stops the server: the launchd agent's, and one the app started
mac_stop() {
    launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
    [ -x "$exe" ] || return 0
    "$exe" --stop >/dev/null 2>&1 || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
        [ "$("$exe" --status 2>/dev/null)" = ours ] || return 0
        sleep 1
    done
}

mac_uninstall() {
    if [ -d "$data_dir/profile" ] || [ -d "$data_dir/profile-firefox" ]; then
        if [ "${FORCE:-}" != "1" ] && have_tty; then
            echo "This also removes the window's browser profile, with the changes that aren't synced yet." > /dev/tty
            printf "Sync in the app first (e.g. press Sync while online). Remove it? [y/N] " > /dev/tty
            read -r answer < /dev/tty
            case "$answer" in
                y|Y|yes) ;;
                *) echo "Nothing was removed"; exit 1 ;;
            esac
        fi
    fi
    mac_stop
    rm -f "$plist"
    rm -rf "$app" "$data_dir"
    echo "Removed Ciphwren Desktop, with the app window's own browser profile. A browser it was opened in with"
    echo "PROFILE=shared (or by its address) still has the login and the synced data for the app's address until"
    echo "you clear that site's data."
}

# Whether there's a terminal to ask on (this script's own input is the pipe it came from)
have_tty() {
    (exec < /dev/tty) 2>/dev/null
}

xml_escape() {
    printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

fail() {
    echo "$*" >&2
    exit 1
}

main "$@"
